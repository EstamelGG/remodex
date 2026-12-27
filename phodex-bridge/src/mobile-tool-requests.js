// Adapt Codex's one-shot MCP approvals to the existing phone approval UI.
// App-server and Desktop allocate their own JSON-RPC ids, both starting at 0.
const { randomUUID } = require("crypto");
const { isPlainJSONObject, readString } = require("./desktop-ipc-shared");

const MCP_ELICITATION = "mcpServer/elicitation/request";
const PHONE_ID_PREFIX = "remodex-mcp:";

function isMcpToolApproval(params) {
  const schema = params?.requestedSchema;
  return params?.mode === "form"
    && params._meta?.codex_approval_kind === "mcp_tool_call"
    && Boolean(readString(params.serverName) && readString(params._meta.tool_name))
    && schema?.type === "object"
    && isPlainJSONObject(schema.properties)
    && Object.keys(schema.properties).length === 0
    && !schema.required?.length;
}

function elicitationResult(action) {
  return { action, content: action === "accept" ? {} : null, _meta: null };
}

// Do not silently discard requests that need a client capability we don't
// provide. Only answer actual server callbacks, never method-bearing replies.
function unsupportedServerRequestResponse(message) {
  if (message?.id == null || !message.method || "result" in message || "error" in message || "payload" in message) {
    return null;
  }
  const { id, method, params } = message;
  switch (method) {
    case MCP_ELICITATION:
      // A URL, verification challenge or data-entry form is not a yes/no prompt.
      return isMcpToolApproval(params) && readString(params.threadId)
        ? null : { id, result: elicitationResult("cancel") };
    case "item/tool/call":
      return {
        id,
        result: {
          success: false,
          contentItems: [{ type: "inputText", text: "This dynamic tool has no handler in Remodex." }],
        },
      };
    case "execCommandApproval":
    case "applyPatchApproval":
    case "account/chatgptAuthTokens/refresh":
    case "attestation/generate":
      return { id, error: { code: -32601, message: `Unsupported client request: ${method}` } };
    default:
      return null;
  }
}

function createMobileToolRequests({ sendToCodex, sendToDesktop, sendToPhone }) {
  const pending = new Map();

  function observe(message) {
    const method = message?.method;
    if (method !== MCP_ELICITATION && method !== "serverRequest/resolved") return false;

    const params = message.params;
    const desktop = params?.remodexDesktopIpcMirror === true;
    const resolving = method === "serverRequest/resolved";
    const id = resolving ? params?.requestId ?? params?.request_id : message.id;
    if (id == null || !params?.threadId) return false;

    for (const [phoneId, route] of pending) {
      if (route.desktop !== desktop || route.id !== id || route.prompt.params.threadId !== params.threadId) continue;
      if (resolving) {
        pending.delete(phoneId);
        sendToPhone({ method, params: { ...params, requestId: phoneId } });
      }
      return true;
    }
    if (resolving || !isMcpToolApproval(params)) return false;

    const phoneId = PHONE_ID_PREFIX + randomUUID();
    const meta = params._meta;
    const title = `Allow the ${params.serverName} MCP server to run "${meta.tool_name}"?`;
    const args = meta.tool_params ?? meta.tool_params_display;
    const prompt = {
      id: phoneId,
      method: "item/mcpToolCall/requestApproval",
      params: {
        threadId: params.threadId,
        turnId: params.turnId,
        reason: args == null ? title : `${title}\n\n${JSON.stringify(args, null, 2)}`,
        ...(desktop ? { remodexActionSource: params.remodexActionSource } : {}),
      },
    };
    pending.set(phoneId, { id, desktop, prompt, answered: false });
    sendToPhone(prompt);
    return true;
  }

  function handleResponse(message) {
    if (message?.method || typeof message?.id !== "string" || !message.id.startsWith(PHONE_ID_PREFIX)) {
      return false;
    }
    const route = pending.get(message.id);
    // A stale reply must never reach another owner or a reused numeric id.
    if (!route || route.answered) return true;
    const decision = message.error ? "cancel" : message.result?.decision;
    const action = decision === "accept" || decision === "decline" ? decision : "cancel";
    route.answered = true;
    const response = { id: route.id, result: elicitationResult(action) };
    if (route.desktop) {
      sendToDesktop(response, route.prompt.params.threadId, () => {
        // A failed IPC delivery leaves the original request open on the Mac.
        if (pending.get(message.id) !== route) return;
        route.answered = false;
        sendToPhone(route.prompt);
      });
    } else {
      sendToCodex(response);
    }
    return true;
  }

  // iOS clears its volatile approval queue on disconnect.
  function replayPending() {
    for (const route of pending.values()) {
      if (!route.answered) sendToPhone(route.prompt);
    }
  }

  return { observe, handleResponse, replayPending };
}

module.exports = { createMobileToolRequests, isMcpToolApproval, MCP_ELICITATION, unsupportedServerRequestResponse };

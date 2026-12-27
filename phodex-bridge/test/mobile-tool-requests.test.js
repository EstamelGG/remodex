// Server callbacks that require a reply even when no phone UI can serve them.
const test = require("node:test");
const assert = require("node:assert/strict");
const { createMobileToolRequests, unsupportedServerRequestResponse } = require("../src/mobile-tool-requests");
const { createThreadActivityProjector, projectDesktopThreadActivity } = require("../src/thread-activity-projector");

function approval() {
  return {
    id: 0,
    method: "mcpServer/elicitation/request",
    params: {
      threadId: "t", turnId: null, mode: "form", serverName: "demo",
      _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "write_note" },
      requestedSchema: { type: "object", properties: {} },
    },
  };
}

test("only one-shot tool approvals count as approvals in local and Desktop activity", () => {
  const request = approval();
  const form = { ...approval(), id: 1 };
  form.params.requestedSchema.properties = { text: { type: "string" } };
  const projector = createThreadActivityProjector();
  projector.observeAppServer(request);
  const local = projector.observeAppServer(form).entry;
  const desktop = projectDesktopThreadActivity("t", { requests: [request, form] }, 1);
  for (const entry of [local, desktop]) {
    assert.equal(entry.approvalRequestCount, 1);
    assert.equal(entry.userInputRequestCount, 1);
    assert.doesNotMatch(JSON.stringify(entry), /write_note/);
  }
});

test("non-approval MCP forms, URLs and verification requests cannot grant consent", () => {
  for (const mode of ["form", "url", "openai/userVerification", "openai/form"]) {
    const request = approval();
    request.params.mode = mode;
    if (mode === "form") delete request.params._meta;
    assert.deepEqual(unsupportedServerRequestResponse(request), {
      id: 0, result: { action: "cancel", content: null, _meta: null },
    });
  }
});

test("unsupported callbacks get explicit errors without intercepting replies or ordinary approvals", () => {
  for (const method of ["execCommandApproval", "applyPatchApproval", "attestation/generate", "account/chatgptAuthTokens/refresh"]) {
    assert.equal(unsupportedServerRequestResponse({ id: 0, method }).error.code, -32601);
    assert.equal(unsupportedServerRequestResponse({ id: 0, method, result: {} }), null);
    assert.equal(unsupportedServerRequestResponse({ method }), null);
  }
  for (const method of ["item/fileChange/requestApproval", "item/commandExecution/requestApproval",
    "item/permissions/requestApproval", "item/tool/requestUserInput"]) {
    assert.equal(unsupportedServerRequestResponse({ id: 0, method }), null);
  }
});

test("Desktop delivery failure restores the prompt until another client resolves it", () => {
  const prompts = [];
  let attempts = 0;
  const requests = createMobileToolRequests({
    sendToPhone: (message) => prompts.push(message),
    sendToCodex: () => assert.fail("Desktop response escaped to local app-server"),
    sendToDesktop(response, threadId, onFailure) {
      assert.equal(threadId, "t");
      assert.equal(response.id, 0);
      attempts++;
      onFailure();
    },
  });
  const request = approval();
  request.params.remodexDesktopIpcMirror = true;
  requests.observe(request);
  const reply = { id: prompts[0].id, result: { decision: "accept" } };
  requests.handleResponse(reply);
  assert.deepEqual(prompts[1], prompts[0]);
  requests.observe({
    method: "serverRequest/resolved",
    params: { threadId: "t", requestId: 0, remodexDesktopIpcMirror: true },
  });
  requests.handleResponse(reply);
  requests.replayPending();
  assert.equal(attempts, 1);
  assert.equal(prompts.length, 3);
  assert.equal(prompts[2].params.requestId, reply.id);
});

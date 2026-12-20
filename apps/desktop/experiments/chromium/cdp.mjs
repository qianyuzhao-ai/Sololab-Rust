// Minimal protocol probe for our two fixed local pages, with no automation library.
import assert from "node:assert/strict";
import { once } from "node:events";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

// Each connection is scoped to one target. Requests on that connection are serial.
async function withPage(target, work) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  let sequence = 0;
  async function call(method, params = {}) {
    const id = ++sequence;
    const signal = AbortSignal.timeout(5000);
    socket.send(JSON.stringify({ id, method, params }));
    while (true) {
      const [message] = await once(socket, "message", { signal });
      const reply = JSON.parse(message.data);
      if (reply.id !== id) continue;
      assert.ok(!reply.error, method + ": " + reply.error?.message);
      return reply.result;
    }
  }
  try {
    await once(socket, "open", { signal: AbortSignal.timeout(4000) });
    return await work(call);
  } finally {
    socket.close();
  }
}

// Used only by the test runner to observe actual renderer state after input.
export function evaluate(target, expression) {
  return withPage(target, async call => {
    const result = await call("Runtime.evaluate", { expression, returnByValue: true });
    assert.ok(!result.exceptionDetails, result.exceptionDetails?.exception?.description);
    return result.result.value;
  });
}

export function exercisePage(target, project, clicks, evidence) {
  return withPage(target, async call => {
    const { nodes } = await call("Accessibility.getFullAXTree");
    function find(role, name) {
      const matches = nodes.filter(n => !n.ignored && n.role.value === role && n.name?.value === name);
      assert.equal(matches.length, 1, "Missing or ambiguous AX node " + name);
      assert.ok(matches[0].backendDOMNodeId);
      return { backendNodeId: matches[0].backendDOMNodeId };
    }
    const field = find("textbox", "项目 " + project + " 输入框");
    const button = find("button", "计数 " + project);
    await call("DOM.focus", field);
    await call("Input.insertText", { text: "直接输入 " + project });
    const { model } = await call("DOM.getBoxModel", button);
    const [x1, y1, , , x2, y2] = model.content;
    const point = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, button: "left", clickCount: 1 };
    for (let i = 0; i < clicks; i++) {
      await call("Input.dispatchMouseEvent", { ...point, type: "mousePressed", buttons: 1 });
      await call("Input.dispatchMouseEvent", { ...point, type: "mouseReleased" });
    }
    const { data } = await call("Page.captureScreenshot", { format: "png" });
    const bytes = Buffer.from(data, "base64");
    assert.equal(bytes.readUInt32BE(), 0x89504e47);
    writeFileSync(join(evidence, "cdp-" + project.toLowerCase() + ".png"), bytes);
  });
}

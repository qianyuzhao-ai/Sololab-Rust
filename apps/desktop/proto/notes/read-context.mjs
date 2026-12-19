// Local CLI entry point for an Agent. Drafts and the rest of the library stay out of the response.
const port = Number(process.env.NOTES_PORT || 1437);
try {
  const response = await fetch(`http://127.0.0.1:${port}/api/agent/context`, {
    headers: { "x-notes-prototype": "1" }, redirect: "error",
  });
  if (!response.ok) throw Error();
  console.log(JSON.stringify(await response.json(), null, 2));
} catch {
  console.error("无法读取消息，请确认本机笔记原型正在运行。");
  process.exitCode = 1;
}

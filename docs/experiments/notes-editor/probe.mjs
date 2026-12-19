import { BlockNoteEditor } from "@blocknote/core";
import { Editor } from "@tiptap/core";
import { StarterKit } from "@tiptap/starter-kit";
import { UniqueID } from "@tiptap/extension-unique-id";
import { $getRoot, $createParagraphNode, $createTextNode, $setState, UNDO_COMMAND, HISTORY_PUSH_TAG } from "lexical";
import { BlockIdExtension, blockIdState, $getBlockById, buildEditorFromExtensions, defineExtension } from "@lexical/extension";
import { RichTextExtension } from "@lexical/rich-text";
import { HistoryExtension } from "@lexical/history";

const mount = document.getElementById("mount");
const format = i => "第" + i + "段记录关于 SoloLab 的学习计划，包含任务、标签和引用。";
const factories = {
  blocknote(rows, saved) {
    const editor = BlockNoteEditor.create({
      trailingBlock: false,
      initialContent: saved ?? rows.map(({ id, text }) => ({ id, type: "paragraph", content: text })),
    });
    editor.mount(mount);
    return {
      editor,
      json: () => editor.document,
      read: () => editor.document.map(b => [b.id, b.content.map(t => t.text).join("")]),
      write(id, content, external) {
        editor.transact(tr => {
          if (external) tr.setMeta("addToHistory", false);
          editor.updateBlock(id, { content });
        });
      },
      undo: () => editor.undo(),
      dispose: () => editor.unmount(),
    };
  },
  tiptap(rows, saved) {
    const editor = new Editor({
      element: mount,
      extensions: [StarterKit.configure({ trailingNode: false }), UniqueID.configure({ types: ["paragraph"] })],
      content: saved ?? { type: "doc", content: rows.map(({ id, text }) => ({
        type: "paragraph", attrs: { id }, content: [{ type: "text", text }],
      })) },
    });
    return {
      editor,
      json: () => editor.getJSON(),
      read: () => editor.getJSON().content.map(b => [b.attrs.id, b.content?.map(t => t.text).join("") ?? ""]),
      write(id, content, external) {
        const tr = editor.state.tr;
        let found = false;
        tr.doc.descendants((node, pos) => {
          if (!found && node.attrs.id === id) {
            found = true;
            tr.insertText(content, pos + 1, pos + node.nodeSize - 1);
          }
          return false;
        });
        if (!found) throw Error(id);
        if (external) tr.setMeta("addToHistory", false);
        editor.view.dispatch(tr);
      },
      undo: () => editor.commands.undo(),
      dispose: () => editor.destroy(),
    };
  },
  lexical(rows, saved) {
    const editor = buildEditorFromExtensions(defineExtension({
      name: "notes-probe",
      dependencies: [RichTextExtension, BlockIdExtension, HistoryExtension],
      $initialEditorState: saved ?? (() => {
        $getRoot().append(...rows.map(({ id, text }) =>
          $setState($createParagraphNode(), blockIdState, id).append($createTextNode(text))
        ));
      }),
    }));
    mount.contentEditable = "true";
    editor.setRootElement(mount);
    return {
      editor,
      json: () => editor.getEditorState().toJSON(),
      read: () => editor.getEditorState().toJSON().root.children.map(b => [b.$?.blockId, b.children.map(t => t.text).join("")]),
      write(id, text, external) {
        editor.update(() => {
          $getBlockById(id).getFirstChild().setTextContent(text);
        }, { discrete: true, tag: external ? "agent" : HISTORY_PUSH_TAG });
      },
      undo: () => editor.dispatchCommand(UNDO_COMMAND),
      dispose: () => editor.dispose(),
    };
  },
};

window.start = (name, n, saved) => {
  const rows = Array.from({ length: n }, (_, i) => ({ id: "b" + i, text: format(i) }));
  window.api?.dispose();
  mount.replaceChildren();
  mount.removeAttribute("contenteditable");
  const start = performance.now();
  window.api = factories[name](rows, saved);
  if (!mount.offsetHeight) throw Error("empty layout");
  const elapsed = performance.now() - start;
  if (n && !mount.textContent.includes(format(n - 1))) throw Error("Incomplete DOM at mount");
  return elapsed;
};

const tick = () => new Promise(resolve => {
  const channel = new MessageChannel();
  channel.port1.onmessage = () => {
    channel.port1.close();
    channel.port2.close();
    resolve();
  };
  channel.port2.postMessage(true);
});

window.bench = async (name, n) => {
  const middle = Math.floor(n / 2);
  const mountMs = window.start(name, n);
  await tick();
  const { read, write, json } = window.api;
  const before = read();
  if (before.length !== n || before.some(([id, text], i) => id !== "b" + i || text !== format(i))) throw Error("init");
  const edits = [], saves = [];
  for (let k = 0; k < 12; k++) {
    const start = performance.now();
    write("b" + middle, format(middle) + k, true);
    void mount.offsetHeight;
    const edited = performance.now();
    const data = JSON.stringify(json());
    const saved = performance.now();
    if (!data) throw Error("snapshot");
    if (k >= 2) {
      edits.push(edited - start);
      saves.push(saved - edited);
    }
    await tick();
  }
  const after = read();
  if (after.length !== n || after.some(([id, text], i) =>
    id !== "b" + i || text !== format(i) + (i === middle ? "11" : ""))) throw Error("patch");
  window.start(name, 0, JSON.parse(JSON.stringify(json())));
  await tick();
  if (JSON.stringify(window.api.read()) !== JSON.stringify(after)) throw Error("reload");
  return { name, n, mountMs, edits, saves };
};

let initialText, controller, events;
window.beginInput = name => {
  controller?.abort();
  controller = new AbortController();
  window.start(name, 3);
  initialText = window.api.read()[0][1];
  const host = mount.matches("[contenteditable=true]")
    ? mount : mount.querySelector("[contenteditable=true]");
  host.focus();
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (node.data.includes("第0段")) break;
  }
  if (!node) throw Error("Missing composition target");
  document.getSelection().collapse(node, 3);
  events = [];
  for (const type of ["compositionstart", "compositionupdate", "compositionend"]) {
    host.addEventListener(type, () => events.push(type), { signal: controller.signal });
  }
};
window.patchWhileComposing = mode => {
  if (!events.includes("compositionstart") || events.includes("compositionend")) throw Error("No active composition");
  if (mode !== "guarded") window.api.write(mode === "other" ? "b2" : "b0", "外部修改", true);
};
window.checkInput = (name, mode) => {
  if (!events.includes("compositionend")) throw Error("Composition did not finish");
  const rows = window.api.read();
  // Use text comparison only as a stand-in for an atomic revision check.
  const conflict = mode === "guarded" && rows[0][1] !== initialText;
  if (mode === "guarded" && !conflict) throw Error("Stale edit not detected");
  if (mode !== "same" && rows[0][1] !== initialText.slice(0, 3) + "拼" + initialText.slice(3)) throw Error("Lost input");
  if (mode === "other" && rows[2][1] !== "外部修改") throw Error("Lost external edit");
  return { name, mode, conflict, first: rows[0][1], third: rows[2][1] };
};

window.undoTest = async name => {
  window.start(name, 3);
  await tick();
  const api = window.api;
  api.write("b0", "手动修改", false);
  await tick();
  api.write("b1", "外部修改", true);
  await tick();
  const before = api.read();
  if (before[0][1] !== "手动修改" || before[1][1] !== "外部修改") throw Error("Missing edits");
  api.undo();
  await tick();
  const after = api.read();
  return { name, manualUndone: after[0][1] === format(0), externalKept: after[1][1] === "外部修改" };
};

window.nestedTest = async () => {
  window.start("blocknote", 0, [
    { id: "title", type: "heading", props: { level: 2 }, content: "本周学习笔记" },
    { id: "list", type: "bulletListItem", content: "学习", children: [
      { id: "task", type: "checkListItem", props: { checked: false }, content: "阅读 Rust" },
      { id: "nested", type: "paragraph", content: [{ type: "text", text: "重要", styles: { bold: true } }] },
    ] },
    { id: "table", type: "table", content: { type: "tableContent", rows: [{ cells: ["任务", "负责人"] }] } },
    { id: "code", type: "codeBlock", props: { language: "javascript" }, content: "console.log(10)" },
    { id: "other", type: "paragraph", content: "未修改" },
  ]);
  await tick();
  const editor = window.api.editor;
  const expected = JSON.parse(JSON.stringify(editor.document));
  expected[0].content[0].text = "学习进展";
  expected[1].children[0].props.checked = true;
  const changes = [];
  editor.setTextCursorPosition("other", "end");
  const off = editor.onChange((_, ctx) => {
    changes.push(ctx.getChanges().map(c => [c.type, c.block.id, c.source.type]));
  });
  editor.transact(tr => {
    tr.setMeta("addToHistory", false);
    editor.updateBlock("task", { props: { checked: true } });
    editor.updateBlock("title", { content: "学习进展" });
  });
  await tick();
  off();
  const cursor = editor.getTextCursorPosition().block.id;
  const saved = JSON.stringify(editor.document);
  if (saved !== JSON.stringify(expected) || cursor !== "other") throw Error("Unexpected nested edit");
  window.start("blocknote", 0, JSON.parse(saved));
  await tick();
  if (JSON.stringify(window.api.json()) !== saved) throw Error("Nested reload");
  return { name: "blocknote", cursor, changes };
};

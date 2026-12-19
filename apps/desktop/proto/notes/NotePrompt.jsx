import React, { useLayoutEffect, useRef, useState } from "react";
import { Button, NavigationItem } from "@sololab/ui";
import { ArrowUp } from "lucide-react";
import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { EditorView } from "@tiptap/pm/view";
import { baseKeymap, splitBlock } from "@tiptap/pm/commands";
import { history, redo, undo } from "@tiptap/pm/history";
import { keymap } from "@tiptap/pm/keymap";
import { PageIcon } from "./controls";
import { pageName } from "./library.mjs";
import { mentionQuery, noteOptions } from "./mentions.mjs";

// An inline atom can be removed or undone as a unit. Literal @text never refers to a page.
const schema = new Schema({ nodes: {
  doc: { content: "paragraph+" },
  paragraph: { content: "inline*", toDOM: () => ["p", 0], parseDOM: [{ tag: "p" }] },
  text: { group: "inline" },
  note: {
    group: "inline", inline: true, atom: true, selectable: false,
    attrs: { pageId: {}, title: {} },
    toDOM: ({ attrs }) => ["span", { class: "mention", "data-page-id": attrs.pageId }, "@" + attrs.title],
    leafText: node => "@" + node.attrs.title,
  },
} });

function emptyPrompt() {
  return EditorState.create({
    schema,
    plugins: [history(), keymap({ "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo }), keymap(baseKeymap)],
  });
}

function partsOf(doc) {
  const parts = [];
  doc.forEach((line, _, i) => {
    if (i) parts.push("\n");
    line.forEach(node => parts.push(node.isText ? node.text : { pageId: node.attrs.pageId }));
  });
  return parts;
}

function contentsAtCursor(view) {
  const { empty, $from, from } = view.state.selection;
  if (!empty || view.composing || !view.hasFocus()) return null;
  const before = $from.parent.textBetween(0, $from.parentOffset, "", "\ufffc");
  const token = mentionQuery(before);
  return token && { query: token.query, from: from - token.length, to: from };
}

export function NotePrompt({ tree, currentId, draft, send, busy }) {
  const host = useRef(null);
  const editor = useRef(null);
  const dismissed = useRef(null);
  const restoreFocus = useRef(false);
  const [token, setToken] = useState(null);
  const [active, setActive] = useState(0);
  const [empty, setEmpty] = useState(true);
  const options = token ? noteOptions(tree, currentId, token.query) : [];
  const index = Math.min(active, options.length - 1);

  useLayoutEffect(() => {
    function updateToken() {
      const next = contentsAtCursor(view);
      if (next?.from !== dismissed.current) dismissed.current = null;
      setToken(next && dismissed.current == null ? next : null);
      setActive(0);
    }
    const view = new EditorView(host.current, {
      state: draft.current ?? emptyPrompt(),
      dispatchTransaction(tr) {
        view.updateState(view.state.apply(tr));
        draft.current = view.state;
        if (tr.docChanged) {
          setEmpty(!view.state.doc.textContent.trim());
          if (tr.getMeta("silent")) setToken(null);
          else updateToken();
        } else if (tr.selectionSet) setToken(null);
      },
      handleDOMEvents: {
        blur() { setToken(null); },
        compositionstart() { setToken(null); },
        compositionend() {
          setTimeout(() => {
            if (!view.isDestroyed) updateToken();
          }, 0);
        },
      },
    });
    editor.current = view;
    setEmpty(!view.state.doc.textContent.trim());
    return () => { view.destroy(); editor.current = null; };
  }, [draft]);

  useLayoutEffect(() => {
    const view = editor.current;
    const tr = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      if (node.type !== schema.nodes.note) return;
      const page = tree.byId.get(node.attrs.pageId);
      const title = page ? pageName(page) : "笔记已删除";
      if (node.attrs.title !== title) tr.setNodeMarkup(pos, null, { ...node.attrs, title });
    });
    if (tr.docChanged) view.dispatch(tr.setMeta("addToHistory", false).setMeta("silent", true));
  }, [tree]);

  useLayoutEffect(() => {
    const view = editor.current;
    view.setProps({
      editable: () => !busy,
      attributes: {
        role: "textbox", "aria-label": "输入消息", "aria-multiline": "true", "aria-autocomplete": "list",
        "aria-placeholder": "输入消息，@ 引用笔记",
        ...(token && { "aria-controls": "note-options" }),
        ...(index >= 0 && { "aria-activedescendant": "note-option-" + index }),
      },
    });
    if (!busy && restoreFocus.current) {
      restoreFocus.current = false;
      const active = document.activeElement;
      if (active === document.body || host.current.closest("form").contains(active)) view.focus();
    }
    if (token && index >= 0) document.getElementById("note-option-" + index)?.scrollIntoView({ block: "nearest" });
  }, [token, index, busy]);

  function choose(option) {
    const view = editor.current;
    if (!view || !token || !option || view.composing) return;
    const node = schema.nodes.note.create({ pageId: option.page.id, title: option.title });
    const tr = view.state.tr.replaceWith(token.from, token.to, node);
    tr.setSelection(TextSelection.create(tr.doc, token.from + node.nodeSize));
    view.dispatch(tr.setMeta("silent", true).scrollIntoView());
    view.focus();
  }

  async function submit() {
    const view = editor.current;
    if (!view || busy || view.composing || empty) return;
    restoreFocus.current = true;
    setToken(null);
    if (await send(partsOf(view.state.doc))) {
      dismissed.current = null;
      draft.current = null;
      if (view.isDestroyed) return;
      view.updateState(emptyPrompt());
      setEmpty(true);
    }
  }

  function handleKey(event) {
    const view = editor.current;
    if (!view || event.nativeEvent.isComposing || event.keyCode === 229 || view.composing) return;
    const { key } = event;
    if (token && key === "Escape") {
      dismissed.current = token.from;
      setToken(null);
    } else if (token && options.length && (key === "ArrowUp" || key === "ArrowDown")) {
      setActive((index + (key === "ArrowUp" ? -1 : 1) + options.length) % options.length);
    } else if (token && options.length && (key === "Enter" || key === "Tab") && !event.shiftKey) {
      choose(options[index]);
    } else if (key === "Enter" && !busy) {
      if (event.shiftKey) splitBlock(view.state, view.dispatch);
      else if (!token) void submit();
      else setToken(null);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return <form className="agent-form" onSubmit={e => { e.preventDefault(); void submit(); }} onKeyDownCapture={handleKey}>
    {token && <div className="note-options" id="note-options" role="listbox" aria-label="引用笔记">
      {!options.length && <p role="option" aria-disabled="true" aria-selected="false">没有匹配的笔记</p>}
      {options.map((option, i) => <NavigationItem key={option.page.id} id={"note-option-" + i} role="option"
        aria-selected={i === index} tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={() => choose(option)}
        title={[option.path, option.title].filter(Boolean).join(" / ")}>
        <PageIcon page={option.page} />
        <span className="cut">{option.title}</span>
        <span className="option-path cut">{option.current ? "当前页" : option.path}</span>
      </NavigationItem>)}
    </div>}
    <div className="prompt-input" ref={host} data-empty={empty} />
    <Button type="submit" size="icon" aria-label="发送消息" disabled={busy || empty}><ArrowUp /></Button>
  </form>;
}

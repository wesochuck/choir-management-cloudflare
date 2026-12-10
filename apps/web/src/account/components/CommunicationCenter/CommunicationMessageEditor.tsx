import { useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { baseKeymap, setBlockType, toggleMark } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { liftListItem, splitListItem, wrapInList } from "prosemirror-schema-list";
import { EditorState, Selection, TextSelection, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import "prosemirror-view/style/prosemirror.css";
import { formatMarkdownLink, markdownLinkSelection } from "../../../shared/markdownLinks";
import { MarkdownLinkEditor } from "../MarkdownLinkEditor";
import {
  createMessageDocument,
  messageDocumentMarkdown,
  messageEditorSchema,
} from "./communicationEditorMarkdown";
import { MessagePlaceholderInsertContext } from "./messagePlaceholderInsertContext";

const { marks, nodes } = messageEditorSchema;
const bodyLengthLimit = 100_000;
const bodyLengthMessage = "Use 100,000 characters or fewer.";

function createEditorState(markdown: string) {
  return EditorState.create({
    doc: createMessageDocument(markdown),
    plugins: [
      history(),
      keymap({
        "Mod-b": toggleMark(marks.strong),
        "Mod-i": toggleMark(marks.em),
        "Mod-z": undo,
        "Mod-Shift-z": redo,
        "Mod-y": redo,
        Enter: splitListItem(nodes.list_item),
      }),
      keymap(baseKeymap),
    ],
  });
}

function currentFormatting(state: EditorState) {
  const { $from, from, to, empty } = state.selection;
  const activeMarks = state.storedMarks ?? $from.marks();
  return {
    bold: empty
      ? Boolean(marks.strong.isInSet(activeMarks))
      : state.doc.rangeHasMark(from, to, marks.strong),
    italic: empty
      ? Boolean(marks.em.isInSet(activeMarks))
      : state.doc.rangeHasMark(from, to, marks.em),
    heading: $from.parent.type === nodes.heading,
    list: $from.depth > 1 && $from.node($from.depth - 1).type === nodes.list_item,
  };
}

function visualLinkSelection(state: EditorState): ReturnType<typeof markdownLinkSelection> | null {
  const { $from, $to } = state.selection;
  const first = $from.parent.inlineContent ? $from : Selection.findFrom($from, 1, true)?.$from;
  const last = $to.parent.inlineContent ? $to : Selection.findFrom($to, -1, true)?.$to;
  if (!first || !last) return null;
  const anchor = first.sameParent(last) ? first.parent : null;
  if (anchor) {
    const base = first.start();
    let match: { start: number; end: number; url: string } | undefined;
    anchor.forEach((child, offset) => {
      const start = base + offset;
      const end = start + child.nodeSize;
      const href: unknown = marks.link.isInSet(child.marks)?.attrs.href;
      if (typeof href !== "string") return;
      if (match?.end === start && match.url === href) {
        match.end = end;
      } else if (start <= first.pos && end >= first.pos) {
        match = { start, end, url: href };
      }
    });
    if (match && match.end >= last.pos) {
      return {
        ...match,
        text: state.doc.textBetween(match.start, match.end),
        existing: true,
        newTab: false,
      };
    }
  }
  // A link is inline. Keep multi-paragraph selections intact and insert after them.
  const start = anchor ? first.pos : last.pos;
  return {
    start,
    end: last.pos,
    text: state.doc.textBetween(start, last.pos),
    url: "",
    existing: false,
    newTab: false,
  };
}

export function CommunicationMessageEditor({
  id,
  markdown,
  onChange,
  plainText,
  placeholderPicker,
}: {
  readonly id: string;
  readonly markdown: string;
  readonly onChange: (value: string) => void;
  readonly plainText: boolean;
  readonly placeholderPicker: ReactNode;
}) {
  const [showMarkdown, setShowMarkdown] = useState(false);
  const [format, setFormat] = useState({ bold: false, italic: false, heading: false, list: false });
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState<
    (ReturnType<typeof markdownLinkSelection> & { value: string }) | null
  >(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView>(null);
  const lastMarkdown = useRef(markdown);
  const useSource = plainText || showMarkdown;
  const readMarkdown = useEffectEvent(() => markdown);
  const publish = useEffectEvent((value: string) => {
    onChange(value);
  });

  useLayoutEffect(() => {
    if (useSource || !mount.current) return;
    lastMarkdown.current = readMarkdown();
    const view = new EditorView(mount.current, {
      state: createEditorState(lastMarkdown.current),
      attributes: {
        id,
        class: "communication-composer__textarea communication-composer__visual",
        role: "textbox",
        "aria-label": "Message body",
        "aria-multiline": "true",
        "aria-required": "true",
      },
      handleDOMEvents: {
        click: (_view, event) => {
          if (!(event.target instanceof Element) || !event.target.closest("a")) return false;
          event.preventDefault();
          return true;
        },
      },
      dispatchTransaction(this: EditorView, transaction) {
        const next = this.state.apply(transaction);
        if (transaction.docChanged) {
          const value = messageDocumentMarkdown(next.doc);
          if (value.length > bodyLengthLimit) {
            setError(bodyLengthMessage);
            this.updateState(this.state);
            return;
          }
          lastMarkdown.current = value;
          setError(null);
          publish(value);
        }
        this.updateState(next);
        setFormat(currentFormatting(next));
      },
    });
    editor.current = view;
    setFormat(currentFormatting(view.state));
    return () => {
      editor.current = null;
      view.destroy();
    };
  }, [id, useSource]);

  useLayoutEffect(() => {
    const view = editor.current;
    if (!view || lastMarkdown.current === markdown) return;
    lastMarkdown.current = markdown;
    const state = createEditorState(markdown);
    view.updateState(state);
    setFormat(currentFormatting(state));
  }, [markdown]);

  function run(command: Command) {
    const view = editor.current;
    if (!view) return;
    command(view.state, view.dispatch, view);
    view.focus();
  }

  function replaceSource(start: number, end: number, text: string) {
    const value = markdown.slice(0, start) + text + markdown.slice(end);
    if (value.length > bodyLengthLimit) {
      setError(bodyLengthMessage);
      return;
    }
    setError(null);
    onChange(value);
    requestAnimationFrame(() => {
      textarea.current?.focus();
      textarea.current?.setSelectionRange(start + text.length, start + text.length);
    });
  }

  function insertPlaceholder(tag: string) {
    const view = editor.current;
    if (view) {
      view.dispatch(view.state.tr.replaceSelectionWith(messageEditorSchema.text(tag), false));
      view.focus();
    } else if (textarea.current) {
      replaceSource(textarea.current.selectionStart, textarea.current.selectionEnd, tag);
    }
  }

  function openLink() {
    const view = editor.current;
    const field = textarea.current;
    const selection = view
      ? visualLinkSelection(view.state)
      : field
        ? markdownLinkSelection(markdown, field.selectionStart, field.selectionEnd)
        : null;
    if (selection) setLink({ ...selection, value: markdown });
  }

  function closeLink() {
    setLink(null);
    requestAnimationFrame(() => {
      editor.current?.focus();
      textarea.current?.focus();
    });
  }

  function applyLink(text: string, url?: string) {
    if (!link) return;
    if (markdown !== link.value) {
      setError("The message changed while the link was open. Place the cursor and try again.");
    } else if (editor.current) {
      const view = editor.current;
      const selection = TextSelection.create(view.state.doc, link.start, link.end);
      const transaction = view.state.tr.setSelection(selection);
      if (link.start < link.end && text === link.text) {
        transaction.removeMark(link.start, link.end, marks.link);
        if (url) transaction.addMark(link.start, link.end, marks.link.create({ href: url }));
        view.dispatch(transaction);
        closeLink();
        return;
      }
      const linkedText = messageEditorSchema.text(
        text.replace(/\r?\n/g, " "),
        url ? [marks.link.create({ href: url })] : [],
      );
      view.dispatch(transaction.replaceSelectionWith(linkedText, false));
    } else {
      replaceSource(link.start, link.end, url ? formatMarkdownLink(text, url) : text);
    }
    closeLink();
  }

  return (
    <div className="field">
      <label htmlFor={id}>Message</label>
      <div aria-label="Formatting tools" className="communication-composer__toolbar" role="group">
        {!useSource ? (
          <>
            <button
              aria-label="Bold"
              aria-pressed={format.bold}
              onClick={() => {
                run(toggleMark(marks.strong));
              }}
              title="Bold"
              type="button"
            >
              <strong>B</strong>
            </button>
            <button
              aria-label="Italic"
              aria-pressed={format.italic}
              onClick={() => {
                run(toggleMark(marks.em));
              }}
              title="Italic"
              type="button"
            >
              <em>I</em>
            </button>
          </>
        ) : null}
        {!plainText ? (
          <button onClick={openLink} title="Insert or edit link" type="button">
            Link
          </button>
        ) : null}
        {!useSource ? (
          <>
            <button
              aria-label="Bulleted list"
              aria-pressed={format.list}
              onClick={() => {
                run(format.list ? liftListItem(nodes.list_item) : wrapInList(nodes.bullet_list));
              }}
              title="Bulleted list"
              type="button"
            >
              List
            </button>
            <button
              aria-label="Heading"
              aria-pressed={format.heading}
              onClick={() => {
                run(
                  format.heading
                    ? setBlockType(nodes.paragraph)
                    : setBlockType(nodes.heading, { level: 2 }),
                );
              }}
              title="Heading"
              type="button"
            >
              H
            </button>
          </>
        ) : null}
        {!plainText ? (
          <button
            onClick={() => {
              setShowMarkdown(!showMarkdown);
            }}
            type="button"
          >
            {showMarkdown ? "Visual editor" : "Show Markdown"}
          </button>
        ) : null}
        <MessagePlaceholderInsertContext.Provider value={insertPlaceholder}>
          {placeholderPicker}
        </MessagePlaceholderInsertContext.Provider>
      </div>
      {useSource ? (
        <textarea
          aria-label="Message body"
          className="communication-composer__textarea"
          id={id}
          maxLength={bodyLengthLimit}
          onChange={(event) => {
            setError(null);
            onChange(event.target.value);
          }}
          placeholder="Write your message here…"
          ref={textarea}
          required
          rows={12}
          value={markdown}
        />
      ) : (
        <div ref={mount} />
      )}
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {link ? (
        <MarkdownLinkEditor
          forCommunication
          selection={link}
          onApply={applyLink}
          onClose={closeLink}
          onRemove={applyLink}
        />
      ) : null}
    </div>
  );
}

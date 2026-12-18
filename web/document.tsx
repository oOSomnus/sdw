import { ask, Tabs } from "./ui";
import { useRef, useState, useEffect } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { diffLines } from "diff";
import {
  type Row,
  type Data,
  type Save,
  type T,
  download,
  locate,
} from "./model";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import {
  Check,
  Download,
  MessageSquare,
  PenLine,
  GitCompare,
  Send,
} from "lucide-react";
import "highlight.js/styles/github.css";

export function Reader({
  body,
  refNode,
  annotations,
  onAnchor,
}: {
  body: string;
  annotations?: Row[];
  onAnchor?: (id: string) => void;
  refNode?: React.RefObject<HTMLDivElement | null>;
}) {
  const own = useRef<HTMLDivElement>(null),
    ref = refNode || own;
  const [mode, setMode] = useState(document.documentElement.dataset.theme);
  useEffect(() => {
    const observer = new MutationObserver(() =>
      setMode(document.documentElement.dataset.theme),
    );
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  const anchor = useRef(onAnchor);
  anchor.current = onAnchor;
  const ids = annotations?.map((r) => r.id + r.version).join();
  useEffect(() => {
    const el = ref.current!;
    el.innerHTML = DOMPurify.sanitize(marked.parse(body, { async: false }), {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["style", "form", "input", "button"],
      FORBID_ATTR: ["style", "srcset"],
    });
    el.querySelectorAll("img").forEach((img) => {
      if (!img.src.startsWith("data:image/")) img.removeAttribute("src");
    });
    el.querySelectorAll("a").forEach((a) => {
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    });
    const text = el.textContent || "";
    for (const item of annotations || []) {
      const start = locate(text, item.meta);
      if (start < 0) continue;
      const end = start + item.meta.quote.length;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const ranges: Range[] = [];
      let node,
        offset = 0;
      while ((node = walker.nextNode())) {
        const limit = offset + (node.textContent?.length || 0);
        if (
          start < limit &&
          end > offset &&
          !node.parentElement?.closest("pre")
        ) {
          const range = new Range();
          range.setStart(node, Math.max(0, start - offset));
          range.setEnd(node, Math.min(end, limit) - offset);
          ranges.push(range);
        }
        offset = limit;
      }
      for (const range of ranges) {
        const mark = document.createElement("mark");
        mark.onclick = () => anchor.current?.(item.id);
        range.surroundContents(mark);
      }
    }
    el.querySelectorAll("pre code").forEach(async (code) => {
      if (code.classList.contains("language-mermaid")) {
        try {
          const { default: m } = await import("mermaid");
          m.initialize({
            theme: mode === "dark" ? "dark" : "default",
            startOnLoad: false,
            securityLevel: "strict",
          });
          const { svg } = await m.render(
            "g" + crypto.randomUUID(),
            code.textContent || "",
          );
          code.parentElement!.innerHTML = DOMPurify.sanitize(svg);
        } catch {
          /* keep source */
        }
      } else {
        const { default: h } = await import("highlight.js/lib/common");
        h.highlightElement(code as HTMLElement);
      }
    });
  }, [body, ref, mode, ids]);
  return <div className="prose" ref={ref} />;
}

export function Editor({
  draft,
  initial,
  onSave,
  cancel,
  t,
}: {
  draft: string;
  initial: string;
  onSave: (v: string) => Promise<unknown>;
  cancel: () => void;
  t: T;
}) {
  const [source, setSource] = useState(true),
    [value, setValue] = useState(
      () => sessionStorage.getItem(draft) ?? initial,
    );
  const [saving, setSaving] = useState(false);
  const editor = useEditor({
    extensions: [
      StarterKit,
      Markdown,
      Image.configure({ allowBase64: true }),
      TableKit,
    ],
    content: value,
    onUpdate: ({ editor }) =>
      sessionStorage.setItem(draft, editor.getMarkdown()),
    contentType: "markdown",
  });
  return (
    <>
      {sessionStorage.getItem(draft) && (
        <small>{t("草稿仅保存在此标签页", "Draft kept in this tab")}</small>
      )}
      <div className="bar" inert={saving}>
        <button
          onClick={() => {
            if (source)
              editor?.commands.setContent(value, { contentType: "markdown" });
            else setValue(editor?.getMarkdown() || "");
            setSource(!source);
          }}
        >
          {source ? t("富文本", "Rich text") : "Markdown"}
        </button>
        {!source && (
          <>
            <button onClick={() => editor?.chain().focus().toggleBold().run()}>
              <b>B</b>
            </button>
            <button
              onClick={() =>
                editor?.chain().focus().toggleHeading({ level: 2 }).run()
              }
            >
              H2
            </button>
            <button
              onClick={() => editor?.chain().focus().toggleBulletList().run()}
            >
              • List
            </button>
          </>
        )}
        <span className="grow" />
        <button
          onClick={async () => {
            if (
              !sessionStorage.getItem(draft) ||
              (await ask(
                t("放弃当前草稿？", "Discard draft?"),
                t("放弃", "Discard"),
                t,
              )) !== null
            ) {
              sessionStorage.removeItem(draft);
              cancel();
            }
          }}
        >
          {t("取消", "Cancel")}
        </button>
        <button
          className="primary"
          disabled={saving}
          onClick={async () => {
            if (saving) return;
            const body = source ? value : editor?.getMarkdown() || "";
            setSaving(true);
            editor?.setEditable(false, false);
            try {
              await onSave(body);
              sessionStorage.removeItem(draft);
            } catch {
              editor?.setEditable(true, false);
              setSaving(false);
            }
          }}
        >
          {t("保存", "Save")}
        </button>
      </div>
      {source ? (
        <textarea
          autoFocus
          disabled={saving}
          className="source"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            sessionStorage.setItem(draft, e.target.value);
          }}
        />
      ) : (
        <EditorContent className="prose" editor={editor} />
      )}
    </>
  );
}

export function Document({
  doc,
  rows,
  events,
  t,
  save,
  focus,
}: {
  doc: Row;
  rows: Row[];
  events: Row[];
  t: T;
  save: Save;
  focus?: Row;
}) {
  const status = (s: string) =>
    t(
      (
        {
          approved: "已批准",
          open: "待处理",
          pending: "待审批",
          resolved: "已解决",
          superseded: "已替代",
          rejected: "已拒绝",
          changes: "要求修改",
        } as Data
      )[s] || s,
      s,
    );
  const [filter, change] = useState(0),
    [picked, selectThread] = useState(focus?.id),
    [popup, position] = useState<{ top: number; left: number }>(),
    [versions, showVersions] = useState(false);
  const history = events.filter((r) => r.id === doc.id);
  const [version, setVersion] = useState(focus?.revision || 0),
    [edit, setEdit] = useState<Row>(),
    [compare, setCompare] = useState(false),
    [note, setNote] = useState(""),
    [selection, setSelection] = useState<Data>({}),
    [thread, setThread] = useState(""),
    [sending, setSending] = useState(false),
    [panel, setPanel] = useState(true);
  const ref = useRef<HTMLDivElement>(null);
  const current = history.find((r) => r.version === version) || doc;
  const latest = current.version === doc.version;
  const items = rows.filter((r) => r.parent === doc.id);
  const review = items.findLast(
    (r) => r.kind === "review" && r.revision === current.version,
  );
  const request = (cmd: string, body = "") =>
    save("review " + cmd, {
      arg: doc.id,
      base: String(current.version),
      body,
      ...(cmd === "comment" ? selection : {}),
    });
  const clear = () => {
    position(undefined);
    setNote("");
    setThread("");
    setSelection({});
  };
  function select() {
    if (sending) return;
    const s = window.getSelection();
    if (
      !s?.toString() ||
      !ref.current?.contains(s.anchorNode) ||
      !ref.current.contains(s.focusNode)
    )
      return;
    const range = s.getRangeAt(0),
      r = range.cloneRange();
    r.selectNodeContents(ref.current);
    r.setEnd(range.startContainer, range.startOffset);
    const pos = r.toString().length,
      txt = ref.current.textContent || "",
      quote = range.toString();
    const rect = range.getBoundingClientRect();
    position({
      top: Math.max(8, rect.top - 40),
      left: Math.min(innerWidth - 140, rect.left),
    });
    setSelection({
      base: String(current.version),
      quote,
      before: txt.slice(Math.max(0, pos - 28), pos),
      after: txt.slice(pos + quote.length, pos + quote.length + 28),
    });
    setThread("");
    setPanel(true);
  }
  const [pendingQuote, reveal] = useState<Row>();
  function highlight(row: Row) {
    if (compare) {
      setCompare(false);
      reveal(row);
      return;
    }
    selectThread(row.id);
    const el = ref.current;
    if (!el) return;
    const pos = locate(el.textContent || "", row.meta);
    if (pos < 0) {
      setCompare(false);
      if (current.version !== row.revision) {
        reveal(row);
        setVersion(row.revision);
      }
      return;
    }
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let i = 0,
      node;
    const r = new Range(),
      end = pos + row.meta.quote.length;
    while ((node = walker.nextNode())) {
      const j = i + (node.textContent || "").length;
      if (pos >= i && pos < j) r.setStart(node, pos - i);
      if (end <= j) {
        r.setEnd(node, end - i);
        break;
      }
      i = j;
    }
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
    r.startContainer.parentElement?.scrollIntoView({ block: "center" });
  }
  useEffect(() => {
    if (pendingQuote && !compare && !edit) {
      reveal(undefined);
      highlight(pendingQuote);
    }
  }, [pendingQuote, compare, edit, current.version]);
  useEffect(() => {
    if (focus?.meta.quote) highlight(focus);
  }, [focus?.id]);
  return (
    <div className="doclayout">
      <section className="paper">
        <div className="bar">
          <strong>{doc.title}.md</strong>
          <button
            disabled={!!edit}
            aria-pressed={versions}
            onClick={() => showVersions(!versions)}
          >
            {t("历史", "History")} v{current.version}
          </button>
          <select
            hidden
            aria-label="Version"
            value={current.version}
            onChange={(e) => {
              setVersion(+e.target.value);
              clear();
              setCompare(false);
              setEdit(undefined);
            }}
          >
            {history.map((r) => (
              <option key={r.version} value={r.version}>
                v{r.version} · {r.actor}
              </option>
            ))}
          </select>
          <span className="grow" />
          {!edit && current.version > 1 && (
            <button onClick={() => setCompare(!compare)}>
              <GitCompare />
              {t("差异", "Diff")}
            </button>
          )}
          <button
            aria-label="Download"
            onClick={() =>
              download(doc.title + ".md", new Blob([current.body]))
            }
          >
            <Download />
          </button>
          {latest && !edit && (
            <button onClick={() => setEdit(current)}>
              <PenLine />
              {sessionStorage.getItem("draft:" + doc.id + ":" + current.version)
                ? t("继续编辑", "Resume draft")
                : t("编辑", "Edit")}
            </button>
          )}
          <button aria-label="Discussion" onClick={() => setPanel(!panel)}>
            <MessageSquare />
            {items.length}
          </button>
        </div>
        {versions && !edit && (
          <div className="versions">
            {history
              .slice()
              .reverse()
              .map((v) => (
                <button
                  className={v.version === current.version ? "active" : ""}
                  key={v.version}
                  onClick={() => {
                    setVersion(v.version);
                    setCompare(false);
                    clear();
                  }}
                >
                  v{v.version}　{v.actor}　{new Date(v.time).toLocaleString()}
                </button>
              ))}
          </div>
        )}
        {popup && selection.quote && (
          <button
            className="primary annotate"
            style={popup}
            onClick={() => {
              position(undefined);
              document
                .querySelector<HTMLTextAreaElement>(".compose textarea")
                ?.focus();
            }}
          >
            <MessageSquare />
            {t("批注", "Comment")}
          </button>
        )}
        <div
          className="sheet"
          onScroll={() => position(undefined)}
          onMouseUp={edit ? undefined : select}
        >
          {edit ? (
            <Editor
              draft={"draft:" + doc.id + ":" + edit.version}
              initial={edit.body}
              t={t}
              cancel={() => setEdit(undefined)}
              onSave={(body) =>
                save("doc write", {
                  delivery: doc.delivery,
                  stream: doc.stream,
                  arg: doc.title,
                  base: String(edit.version),
                  body,
                }).then(() => {
                  setVersion(0);
                  setEdit(undefined);
                  setCompare(false);
                })
              }
            />
          ) : compare ? (
            <pre className="diff">
              {diffLines(
                history[current.version - 2]?.body || "",
                current.body,
              ).map((p, i) => (
                <span
                  key={i}
                  className={p.added ? "plus" : p.removed ? "minus" : ""}
                >
                  {p.value}
                </span>
              ))}
            </pre>
          ) : (
            <Reader
              body={current.body}
              refNode={ref}
              annotations={items.filter(
                (r) => r.kind === "comment" && r.status === "open",
              )}
              onAnchor={(id) => {
                setPanel(true);
                change(0);
                selectThread(id);
                requestAnimationFrame(() =>
                  document
                    .getElementById("thread-" + id)
                    ?.scrollIntoView({ block: "nearest" }),
                );
              }}
            />
          )}
        </div>
        {!edit && (
          <footer>
            <small>
              v{current.version} ·{" "}
              {review ? status(review.status) : t("草稿", "Draft")}
            </small>
            <span className="grow" />
            {latest &&
              review &&
              ["approved", "changes", "rejected"].includes(review.status) && (
                <button
                  onClick={async () => {
                    const reason = await ask(
                      t(
                        "撤回后需重新审阅。已执行的外部操作不会回滚。",
                        "Reopen this review? External changes will remain in place.",
                      ),
                      t("撤回决定", "Withdraw decision"),
                      t,
                      true,
                    );
                    if (reason)
                      save("review withdraw", { arg: review.id, reason });
                  }}
                >
                  {t("撤回决定", "Withdraw decision")}
                </button>
              )}
            {!latest && (
              <button
                onClick={async () => {
                  const reason = await ask(
                    t(
                      "恢复为新版本，原审批不会沿用。",
                      "Restore as a new version without previous approvals?",
                    ),
                    t("恢复此版本", "Restore version"),
                    t,
                    true,
                  );
                  if (reason)
                    save("doc restore", {
                      arg: doc.id,
                      revision: String(current.version),
                      base: String(doc.version),
                      reason,
                    }).then(() => {
                      setVersion(0);
                      showVersions(false);
                      setCompare(false);
                    });
                }}
              >
                {t("恢复此版本", "Restore version")}
              </button>
            )}
            {!latest ? (
              <button onClick={() => setVersion(0)}>
                {t("返回最新版", "Latest")}
              </button>
            ) : review?.status === "pending" ? (
              <>
                {["reject", "changes", "approve"].map((cmd, i) => (
                  <button
                    key={cmd}
                    className={i === 2 ? "primary" : ""}
                    onClick={async () => {
                      const body =
                        i === 2
                          ? ""
                          : await ask(
                              t("请填写原因", "Reason"),
                              i === 0
                                ? t("拒绝", "Reject")
                                : t("要求修改", "Request changes"),
                              t,
                              true,
                            );
                      if (body !== null)
                        save("review " + cmd, { arg: review.id, body });
                    }}
                  >
                    {i === 2 && <Check />}
                    {
                      [
                        t("拒绝", "Reject"),
                        t("要求修改", "Request changes"),
                        t("批准", "Approve"),
                      ][i]
                    }
                  </button>
                ))}
              </>
            ) : (
              review?.status !== "approved" && (
                <button className="primary" onClick={() => request("request")}>
                  {t("请求审阅", "Request review")}
                </button>
              )
            )}
          </footer>
        )}
      </section>
      {panel && (
        <aside className="discussion">
          <h3>{t("讨论与审阅", "Review activity")}</h3>
          <Tabs
            items={[
              t("全部", "All"),
              t("未解决", "Open"),
              t("已解决", "Resolved"),
            ]}
            value={filter}
            select={change}
          />
          <div className="threads">
            {items
              .filter(
                (r) =>
                  !filter ||
                  (r.kind === "comment" &&
                    r.status === (filter === 1 ? "open" : "resolved")),
              )
              .slice()
              .reverse()
              .map((r) => (
                <div
                  id={"thread-" + r.id}
                  className={"thread " + (picked === r.id ? "picked" : "")}
                  key={r.id}
                >
                  <small>
                    {r.actor} · v{r.revision} · {status(r.status)}
                  </small>
                  {r.meta.quote && (
                    <button className="quote" onClick={() => highlight(r)}>
                      “{r.meta.quote}”
                      {r.revision !== current.version
                        ? t(" · 原文 v", " · Source v") + r.revision
                        : ""}
                    </button>
                  )}
                  <p>
                    {r.body ||
                      (r.kind === "review"
                        ? t("审阅请求", "Review request")
                        : "")}
                  </p>
                  {rows
                    .filter((x) => x.parent === r.id)
                    .map((x) => (
                      <p key={x.id}>
                        <small>{x.actor}</small> {x.body}
                      </p>
                    ))}
                  <button
                    onClick={() => {
                      if (sending) return;
                      setThread(r.id);
                      setSelection({});
                    }}
                  >
                    {t("回复", "Reply")}
                  </button>
                  {r.kind === "comment" && (
                    <button
                      onClick={() =>
                        save(
                          "review " +
                            (r.status === "open" ? "resolve" : "reopen"),
                          { arg: r.id },
                        ).then(() => {
                          selectThread(r.id);
                          change(0);
                        })
                      }
                    >
                      {r.status === "open"
                        ? t("解决", "Resolve")
                        : t("重新打开", "Reopen")}
                    </button>
                  )}
                </div>
              ))}
            {!items.length && (
              <p className="muted">
                {t(
                  "选中文字进行批注，或在下方添加全文评论。",
                  "Select text to annotate or add a general comment below.",
                )}
              </p>
            )}
          </div>
          <div className="compose" inert={sending}>
            {(thread || selection.quote) && (
              <button className="quote" onClick={clear}>
                {thread || selection.quote} ×
              </button>
            )}
            <textarea
              placeholder={t("添加评论…", "Add a comment…")}
              onFocus={() => position(undefined)}
              disabled={sending}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              disabled={sending || !note.trim() || (!latest && !thread)}
              onClick={async () => {
                if (sending) return;
                setSending(true);
                try {
                  if (thread)
                    await save("review reply", { arg: thread, body: note });
                  else await request("comment", note);
                  clear();
                } catch {
                  // Keep the comment for retry.
                } finally {
                  setSending(false);
                }
              }}
            >
              <Send />
              {t("发送", "Send")}
            </button>
          </div>
        </aside>
      )}
    </div>
  );
}

import { ask } from "./ui";
import { useRef, useState } from "react";
import {
  ArrowUp,
  Folder,
  FileText,
  Link2,
  Unlink,
  FolderOpen,
} from "lucide-react";
import { api, type T, type Row, type Save } from "./model";
type Directory = {
  path: string;
  parent: string | null;
  entries: { name: string; path: string; folder: boolean }[];
};
export function PathField({
  t,
  required = false,
}: {
  t: T;
  required?: boolean;
}) {
  const [path, choose] = useState(""),
    [dir, show] = useState<Directory>(),
    [message, error] = useState(""),
    [filter, search] = useState("");
  const latest = useRef(0);
  async function browse(path: string) {
    const seq = ++latest.current;
    try {
      const result = await api<Directory>("browse", { path });
      if (seq !== latest.current) return;
      show(result);
      error("");
      search("");
    } catch {
      if (seq !== latest.current) return;
      error(t("无法访问目录，请检查路径。", "Cannot access this directory."));
    }
  }
  function select(value: string) {
    latest.current++;
    choose(value);
    show(undefined);
    error("");
  }
  return (
    <section className="path-field">
      <label>
        {t("本地目录或文件", "Local folder or file")}
        {!required && <small> · {t("可选", "Optional")}</small>}
        <input
          name="path"
          required={required}
          value={path}
          onChange={(e) => select(e.target.value)}
          placeholder={t("粘贴绝对路径，或点击浏览", "Absolute path or browse")}
        />
      </label>
      <button
        type="button"
        onClick={() => (dir ? select(path) : browse(path || "~"))}
      >
        <FolderOpen />
        {dir ? t("收起", "Hide") : t("浏览", "Browse")}
      </button>
      {message && <small role="alert">{message}</small>}
      {dir && (
        <div className="picker">
          <div className="bar">
            <button
              type="button"
              disabled={!dir.parent}
              aria-label={t("上级目录", "Parent directory")}
              onClick={() => browse(dir.parent!)}
            >
              <ArrowUp />
            </button>
            <strong className="grow">{dir.path}</strong>
            <button type="button" onClick={() => select(dir.path)}>
              {t("选择此目录", "Use folder")}
            </button>
          </div>
          <input
            value={filter}
            placeholder={t("筛选文件或目录", "Filter files and folders")}
            onChange={(e) => search(e.target.value)}
          />
          <div>
            {dir.entries
              .filter((e) =>
                e.name.toLowerCase().includes(filter.toLowerCase()),
              )
              .sort(
                (a, b) =>
                  Number(b.folder) - Number(a.folder) ||
                  a.name.localeCompare(b.name),
              )
              .map((e) => (
                <button
                  key={e.path}
                  type="button"
                  onClick={() => (e.folder ? browse(e.path) : select(e.path))}
                >
                  {e.folder ? <Folder /> : <FileText />}
                  {e.name}
                </button>
              ))}
          </div>
        </div>
      )}
      <small>
        {t(
          "目录用于识别项目或 Worktree。文件只记录路径，不复制内容。",
          "Folders identify projects or worktrees. Files are linked by path only.",
        )}
      </small>
    </section>
  );
}
export function Bindings({
  t,
  r,
  save,
  projects,
}: {
  t: T;
  r: Row;
  save: Save;
  projects: Row[];
}) {
  const [editing, edit] = useState<Row>();
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const paths = Array.from(
    new Set(
      [
        r.meta.root,
        ...Object.entries(r.meta)
          .filter(([k]) => /^(file|repo|dir)-/.test(k))
          .map(([, v]) => v),
      ].filter(Boolean),
    ),
  );
  const project = projects.find((p) => p.id === r.project);
  return (
    <section className="bindings">
      <div className="bar">
        <strong>{t("项目与文件", "Project & files")}</strong>
        <span className="grow" />
        <button disabled={busy} onClick={() => edit(editing ? undefined : r)}>
          <Link2 />
          {editing ? t("取消", "Cancel") : t("绑定路径", "Bind path")}
        </button>
      </div>
      {project && (
        <p>
          {project.title}　<small>{project.meta.root}</small>
        </p>
      )}
      {paths.map((path) => (
        <div key={path} className="bar">
          {r.meta["file-" + path] ? <FileText /> : <Folder />}
          <span className="grow">
            {path}{" "}
            {path === r.meta.root && r.meta.branch && <em>{r.meta.branch}</em>}
          </span>
          <button
            disabled={busy}
            title={t("解除绑定", "Unbind")}
            onClick={async () => {
              if (
                (await ask(
                  t(
                    "仅解除关联，不删除本地文件。",
                    "Remove this link? Local files will be kept.",
                  ),
                  t("解除绑定", "Unbind"),
                  t,
                )) !== null
              )
                void save(r.kind + " unbind", {
                  arg: r.id,
                  path,
                  base: String(r.version),
                }).catch(() => {});
            }}
          >
            <Unlink />
          </button>
        </div>
      ))}
      {!editing && !paths.length && !project && (
        <small>
          {t("尚未绑定本地目录或文件", "No local folders or files linked")}
        </small>
      )}
      {editing && (
        <form
          inert={busy}
          aria-busy={busy}
          onSubmit={async (e) => {
            e.preventDefault();
            if (pending.current) return;
            const data = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Record<string, string>;
            try {
              pending.current = true;
              setBusy(true);
              await save(editing.kind + " bind", {
                arg: editing.id,
                base: String(editing.version),
                ...data,
              });
              edit(undefined);
            } catch {
              // The workspace displays the conflict and keeps this draft.
            } finally {
              pending.current = false;
              setBusy(false);
            }
          }}
        >
          {r.kind === "delivery" && (
            <label>
              {t("关联项目", "Linked project")}
              <select name="project" defaultValue={editing.project}>
                <option value="">{t("未关联项目", "No project")}</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          <PathField t={t} required={r.kind !== "delivery"} />
          {r.kind !== "project" && r.meta.root && (
            <small>
              {t(
                "选择新目录会替换当前工作目录。",
                "Choosing a folder replaces the current working directory.",
              )}
            </small>
          )}
          <button disabled={busy} className="primary">
            {t("保存绑定", "Save binding")}
          </button>
        </form>
      )}
    </section>
  );
}

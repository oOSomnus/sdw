import { ask, Toast, Themes, Palette, Tabs, useTheme, type Notice } from "./ui";
import { Delivery } from "./delivery";
import {
  Link2,
  Sun,
  Moon,
  Pin,
  Archive,
  RotateCcw,
  Mail,
  FolderOpen,
  MessageSquare,
  FileCheck2,
} from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Inbox,
  Layers,
  Bookmark,
  Folder,
  BookOpen,
  ChartNoAxesColumn,
  Settings,
  Search,
  Plus,
  ChevronRight,
  Check,
  Circle,
  Clock3,
  ArrowUpRight,
  Download,
  PanelLeft,
  FileText,
  ChevronLeft,
} from "lucide-react";
import {
  api,
  docs,
  stages,
  open,
  download,
  key,
  watchChanges,
  type T,
  type Data,
  type Row,
  type Snapshot,
} from "./model";
import { Document, Reader } from "./document";
import { Bindings, PathField } from "./paths";
import "./style.css";
const icons = [
  Inbox,
  Layers,
  Bookmark,
  Folder,
  BookOpen,
  ChartNoAxesColumn,
  Settings,
];
const pages = [
  "inbox",
  "delivery",
  "capture",
  "project",
  "knowledge",
  "report",
  "settings",
];
const create = [
  "inbox add",
  "start",
  "capture",
  "project add",
  "knowledge add",
  "report add",
];
function App() {
  const [{ rows, events, guide, actions }, set] = useState<Snapshot>({
    rows: [],
    events: [],
    guide: [],
    actions: {},
  });
  const [route, routeTo] = useState(location.hash);
  const [, section = "inbox", requested = ""] = route.split("/");
  const page = Math.max(0, pages.indexOf(section));
  const [notice, notify] = useState<Notice>(),
    [palette, paletteOpen] = useState(false),
    [themeMenu, setMenu] = useState(false),
    [sort, order] = useState("time"),
    [now, tick] = useState(Date.now()),
    [settingsTab, tab] = useState(0);
  const warn = (text: string) => notify(text ? { text } : undefined);
  const [query, search] = useState(""),
    [filter, change] = useState(""),
    [menu, toggle] = useState(localStorage.getItem("sidebar") !== "off"),
    [dialog, setDialog] = useState<{
      command: string;
      subject?: Row;
      route: string;
    }>(),
    [project, scope] = useState(""),
    [from, date] = useState("");
  const [eventKind, kindFilter] = useState(""),
    [history, showHistory] = useState<Row>();
  const latest = useRef(0);
  const config = rows.find((r) => r.kind === "config")?.meta || {};
  const cn = config.ui !== "en",
    t: T = (zh, en) => (cn ? zh : en);
  const theme =
      config.theme ||
      (rows.length ? "system" : localStorage.getItem("sdw-theme") || "system"),
    mode = useTheme(theme);
  const labels = cn
    ? ["收件箱", "交付事项", "快速记录", "项目", "知识库", "报告", "设置"]
    : [
        "Inbox",
        "Deliveries",
        "Captures",
        "Projects",
        "Knowledge",
        "Reports",
        "Settings",
      ];
  const stage = (s: string) =>
    cn
      ? ["规划", "设计", "构建", "测试", "部署", "维护"][stages.indexOf(s)]
      : s;
  const label = (s: string) =>
    cn
      ? (
          {
            partial: "部分达成",
            quick: "简化",
            standard: "标准",
            extended: "扩展",
            open: "待处理",
            pending: "待审批",
            closed: "已完成",
            approved: "已批准",
            changes: "要求修改",
            rejected: "已拒绝",
            active: "进行中",
            resolved: "已解决",
            missed: "未达成",
            met: "已达成",
            unverified: "未验证",
            review: "审阅",
            comment: "批注",
            decision: "决策",
            metric: "指标",
            evidence: "证据",
            activity: "活动",
            doc: "文档",
            stream: "工作流",
            inbox: "请求",
            knowledge: "知识",
            report: "报告",
            capture: "记录",
            delivery: "交付",
            project: "项目",
            start: "立项",
            accepted: "已确认",
          } as Data
        )[s] || s
      : s;
  const by = (id: string) => rows.find((r) => r.id === id);
  const deliveries = rows.filter((r) => r.kind === "delivery"),
    projects = rows.filter((r) => r.kind === "project");
  const inbox = rows.filter(
    (r) =>
      ["inbox", "comment", "review"].includes(r.kind) &&
      r.status !== "superseded",
  );
  const later = (r: Row) => open(r) && Date.parse(r.meta.until) > now;
  const pending = inbox.filter((r) => open(r) && !later(r));
  const waiting = (r: Row) =>
    actions[r.id]?.some((a) =>
      ["attention", "pending", "measure", "dependency"].includes(a.kind),
    );
  const list = (
    page === 0
      ? filter === "all"
        ? inbox
        : filter === "later"
          ? inbox.filter(later)
          : filter === "done"
            ? inbox.filter((r) => !open(r))
            : pending
      : rows.filter(
          (r) =>
            r.kind === pages[page] &&
            (page === 1
              ? filter === "closed"
                ? r.status === "closed"
                : r.status !== "closed" && (filter !== "waiting" || waiting(r))
              : Boolean(r.meta.archived) === (filter === "archive")),
        )
  )
    .slice()
    .reverse();
  const id = requested || (!page && innerWidth > 850 ? list[0]?.id : "") || "";
  const selected = by(id),
    doc =
      selected?.kind === "doc"
        ? selected
        : by(selected?.parent || "")?.kind === "doc"
          ? by(selected!.parent)
          : undefined;
  const d = by(selected?.delivery || "");
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  function form(command: string, subject = selected) {
    if (!submitting.current)
      setDialog(command ? { command, subject, route } : undefined);
  }
  useEffect(() => {
    setDialog((prev) => (prev?.route === route ? prev : undefined));
  }, [route]);
  const modal = dialog?.command || "";
  const related = rows.filter((r) => d && r.delivery === d.id && r.id !== d.id);
  const shown = list
    .filter(
      (r) =>
        (!query ||
          [r.id, r.title, r.body]
            .join(" ")
            .toLowerCase()
            .includes(query.toLowerCase())) &&
        (!project ||
          page !== 1 ||
          r.project === project ||
          rows.some((v) => v.delivery === r.id && v.project === project)),
    )
    .sort((a, b) =>
      sort === "time"
        ? 0
        : sort === "stage"
          ? stages.indexOf(a.stage) - stages.indexOf(b.stage)
          : a.title.localeCompare(b.title),
    );
  const inboxTab = ["", "later", "done", "all"];
  const setRoute = (n: number, target = "") => {
    location.hash = "/" + pages[n] + (target ? "/" + target : "");
    routeTo(location.hash);
  };
  const pick = (target: string) => setRoute(page, target);
  const retry = useRef<number | undefined>(undefined);
  const refresh = async () => {
    clearTimeout(retry.current);
    const n = ++latest.current;
    try {
      const snap = await api<Snapshot>("snapshot");
      if (n === latest.current) set(snap);
    } catch (e) {
      if (n !== latest.current) return;
      warn(String(e));
      retry.current = window.setTimeout(refresh, 3000);
    }
  };
  useEffect(() => {
    refresh();
    const stop = watchChanges(refresh);
    const hash = () => routeTo(location.hash);
    const interval = setInterval(() => tick(Date.now()), 30000);
    window.addEventListener("hashchange", hash);
    return () => {
      stop();
      latest.current++;
      clearTimeout(retry.current);
      clearInterval(interval);
      window.removeEventListener("hashchange", hash);
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = cn ? "zh-CN" : "en";
    localStorage.setItem("sidebar", menu ? "on" : "off");
  }, [cn, menu]);
  function nav(n: number, target = "") {
    setRoute(n, target);
    search("");
    change("");
    scope("");
    date("");
    order("time");
    setMenu(false);
  }
  async function save(cmd: string, data: Data) {
    const existing =
      cmd === "config set"
        ? rows.find((v) => v.kind === "config")
        : /^(review |record |inbox (?!add)|capture (edit|convert)|metric record|.+ (bind|unbind)$)/.test(
              cmd,
            )
          ? by(data.arg)
          : undefined;
    try {
      const r = await api<Row>(cmd, {
        ...(existing ? { base: String(existing.version) } : {}),
        ...data,
      });
      if (!dialog && !page && !requested && id && location.hash === route)
        setRoute(0, id);
      await refresh();
      const reversible =
        /^(review (resolve|reopen)|inbox (done|read-item|snooze|unsnooze|unread|reopen)|record .+|.+ unbind|config set)$/.test(
          cmd,
        );
      const names: Record<string, string> = {
        "review resolve": t("批注已解决", "Comment resolved"),
        "review reopen": t("批注已重新打开", "Comment reopened"),
        "inbox done": t("事项已完成", "Item completed"),
        "inbox snooze": t("明天提醒", "Reminder set"),
        "review withdraw": t("已撤回，等待重新审阅", "Withdrawn for review"),
        "doc restore": t("已恢复为新版本", "Restored as a new version"),
        undo: t("已撤销", "Undone"),
      };
      notify({
        text: names[cmd] || t("已保存", "Saved"),
        row: reversible ? r : undefined,
      });
      return r;
    } catch (e) {
      warn(String(e));
      throw e;
    }
  }
  const undo = () => {
    if (notice?.row)
      save("undo", {
        arg: notice.row.id,
        base: String(notice.row.version),
      }).catch(() => {});
  };
  function setTheme(theme: string) {
    setMenu(false);
    save("config set", { theme });
  }
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      const target = e.target as HTMLElement;
      const mod = e.metaKey || e.ctrlKey;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        form("");
        showHistory(undefined);
        paletteOpen(false);
        setMenu(false);
        return;
      }
      if (mod && e.key === "k") {
        e.preventDefault();
        paletteOpen(true);
        return;
      }
      if (palette) return;
      if (mod && e.key === "Enter") {
        e.preventDefault();
        const f = target.closest("form");
        if (f) f.requestSubmit();
        else
          document
            .querySelector<HTMLButtonElement>(".compose button:last-child")
            ?.click();
        return;
      }
      if (mod && e.key === "s" && document.querySelector(".sheet .primary")) {
        e.preventDefault();
        document.querySelector<HTMLButtonElement>(".sheet .primary")?.click();
        return;
      }
      if (target.closest("input,textarea,select,[contenteditable],.modal"))
        return;
      if (mod && e.key === "z" && notice?.row) {
        e.preventDefault();
        undo();
      }
      if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        const items = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            ".list:not(.tree) .row,.results .line",
          ),
        );
        if (items.length) {
          e.preventDefault();
          items[
            Math.max(
              0,
              Math.min(
                items.length - 1,
                items.indexOf(target as HTMLButtonElement) +
                  (e.key === "ArrowUp" ? -1 : 1),
              ),
            )
          ].focus();
        }
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  const newItem = (cmd: string) => form(cmd);
  const meta = (r: Row) => (
    <small>
      {r.id} · {new Date(r.time).toLocaleDateString(cn ? "zh-CN" : "en")} ·{" "}
      {r.actor}
    </small>
  );
  const row = (r: Row) => (
    <button
      className={"row " + (id === r.id ? "active" : "")}
      key={r.id}
      onClick={() => pick(r.id)}
    >
      {page === 0 &&
        (r.kind === "comment" ? (
          <MessageSquare />
        ) : r.kind === "review" ? (
          <FileCheck2 />
        ) : (
          <Mail />
        ))}
      <span className="grow">
        <small>
          {label(r.kind)}　{by(r.delivery)?.title || r.id}
        </small>
        <b>
          {r.title}
          {r.kind === "review" ? " · v" + r.revision : ""}
        </b>
        {page === 0 && (
          <small>
            {r.actor}　
            {new Date(r.time).toLocaleString(cn ? "zh-CN" : "en", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </small>
        )}
      </span>
      {open(r) && !r.meta.read && <i />}
      <ChevronRight />
    </button>
  );
  const empty = (
    <div className="empty">
      <div className="stamp">{page === 0 ? <Inbox /> : <Layers />}</div>
      <h2>
        {query
          ? t("未找到结果", "No matches")
          : page === 0
            ? t("暂无待处理事项", "All caught up")
            : t("还没有记录", "No records yet")}
      </h2>
      <p>
        {!deliveries.length
          ? t(
              "从一个想法开始，或在终端运行 sdw start。",
              "Start with an idea or run sdw start in your terminal.",
            )
          : t("在这里查看和整理你的工作。", "Your work will appear here.")}
      </p>
      {!query && (
        <button
          className="primary"
          onClick={() => form(page === 0 ? "start" : create[page])}
        >
          <Plus />
          {page === 0 ? t("新建交付", "New delivery") : t("新建", "New")}
        </button>
      )}
    </div>
  );
  const eventLabel = (r: Row) => {
    const verbs: Record<string, string> = {
      undo: t("已撤销上一次更改", "Undid last change"),
      "inbox done": t("已完成", "Completed"),
      "inbox answer": t("已回复", "Answered"),
      "inbox reopen": t("重新打开", "Reopened"),
      "inbox read-item": t("标记为已读", "Marked as read"),
      "inbox snooze": t("已设提醒", "Reminder set"),
      "inbox unsnooze": t("已取消提醒", "Reminder cancelled"),
      "inbox unread": t("标记为未读", "Marked as unread"),
      "inbox add": t("收到请求", "Request received"),
      "review resolve": t("已解决批注", "Comment resolved"),
      "review reopen": t("重新打开批注", "Comment reopened"),
      "review approve": t("已批准", "Approved"),
      "review withdraw": t("已撤回审批", "Review reopened"),
      "review request": t("提交审阅", "Review requested"),
      "doc write": t("已保存文档", "Document saved"),
      "doc restore": t("已恢复文档", "Document restored"),
      "stage advance": t("进入", "Advanced to") + " " + stage(r.stage),
      "stage back": t("回退至", "Returned to") + " " + stage(r.stage),
      start: t("创建交付", "Delivery created"),
      "metric add": t("新增指标", "Metric added"),
      "review comment": t("添加批注", "Comment added"),
      "review reply": t("回复批注", "Comment reply"),
    };
    return verbs[r.event] || r.event;
  };
  const fields: Data = {
    answer: t("答复", "Answer"),
    source: t("来源", "Source"),
    unit: t("单位", "Unit"),
    baseline: t("基线", "Baseline"),
    target: t("目标", "Target"),
    actual: t("实测", "Actual"),
    reason: t("原因", "Reason"),
    alternatives: t("备选方案", "Alternatives"),
    until: t("提醒时间", "Reminder"),
    correction: t("更正原因", "Correction"),
    filename: t("文件", "File"),
    window: t("周期", "Window"),
    category: t("分类", "Category"),
  };
  function timeline(records: Row[]) {
    return (
      <div className="timeline">
        {records
          .slice()
          .reverse()
          .map((r) => (
            <button
              key={r.id + r.time + r.version}
              onClick={() => showHistory(r)}
            >
              <small>
                {new Date(r.time).toLocaleString(cn ? "zh-CN" : "en")}
              </small>
              <b>{r.id === selected?.id ? eventLabel(r) : r.title}</b>{" "}
              {r.id !== selected?.id && eventLabel(r)}　{r.actor}　v{r.version}
              {r.meta.reason && <p>{r.meta.reason}</p>}
            </button>
          ))}
      </div>
    );
  }
  async function advance(r: Row) {
    const scope =
      r.kind === "stream"
        ? { stream: r.id, delivery: r.delivery }
        : { stream: "", delivery: r.id };
    if (r.status === "closed") {
      const reason = await ask(
        t("重新打开的原因", "Reason for reopening"),
        t("重新打开", "Reopen"),
        t,
        true,
      );
      if (reason)
        save("stage reopen", {
          ...scope,
          arg: r.stage,
          reason,
          base: String(r.version),
        });
    } else if (r.stage === "maintain") form("stage close", r);
    else save("stage advance", { ...scope, base: String(r.version) });
  }
  function overview(r: Row) {
    return (
      <Delivery
        key={r.id}
        {...{
          r,
          steps: actions[r.id] || [],
          related,
          projects,
          events,
          stage,
          label,
          t,
          save,
          advance,
          pick,
          form,
          timeline,
        }}
      />
    );
  }
  function detail(r: Row) {
    return (
      <div className="pad">
        {meta(r)}
        {r.kind === "inbox" && d && (
          <div className="bar">
            <button className="context-link" onClick={() => nav(1, d.id)}>
              <Layers />
              {d.title}
              <ChevronRight />
              {stage(d.stage)}
            </button>
          </div>
        )}
        <h1>{r.title}</h1>
        <div className="bar wrap">
          <em>
            {rows.some((x) => x.meta.supersedes === r.id)
              ? t("已被替代", "Superseded")
              : label(r.status)}
          </em>
          {r.kind === "inbox" && r.meta.type === "evidence" && open(r) && (
            <button onClick={() => form("evidence add")}>
              <Plus />
              {t("添加证据", "Add evidence")}
            </button>
          )}
          {r.kind === "inbox" && !open(r) && (
            <button onClick={() => save("inbox reopen", { arg: r.id })}>
              <RotateCcw />
              {t("重新打开", "Reopen")}
            </button>
          )}
          {["capture", "report", "knowledge"].includes(r.kind) && (
            <button
              onClick={() =>
                save(r.meta.archived ? "record restore" : "record archive", {
                  arg: r.id,
                })
              }
            >
              <Archive />
              {r.meta.archived ? t("恢复", "Restore") : t("归档", "Archive")}
            </button>
          )}
          {r.kind === "capture" && (
            <button onClick={() => form("capture edit")}>
              {t("编辑", "Edit")}
            </button>
          )}
          {r.kind === "decision" && (
            <button onClick={() => form("decision add")}>
              {t("创建替代决策", "Supersede decision")}
            </button>
          )}
          {rows
            .filter((x) => x.parent === r.id)
            .map((x) => (
              <button
                key={x.id}
                onClick={() => nav(x.kind === "knowledge" ? 4 : 1, x.id)}
              >
                {x.title}
                <ArrowUpRight />
              </button>
            ))}
        </div>
        <Reader body={r.body} />
        {r.kind === "project" && (
          <Bindings key={r.id} r={r} t={t} save={save} projects={projects} />
        )}
        {Object.entries(r.meta)
          .filter(
            ([k]) =>
              ![
                "hash",
                "read",
                "root",
                "repo",
                "branch",
                "previous_version",
                "pinned",
                "archived",
                "audience",
                "type",
                "supersedes",
              ].includes(k) && !/^(file|dir|repo)-/.test(k),
          )
          .map(([k, v]) => (
            <p key={k}>
              <small>{fields[k] || k}</small>　
              {by(v) ? (
                <button onClick={() => pick(v)}>{v} ↗</button>
              ) : k === "until" ? (
                new Date(v).toLocaleString()
              ) : (
                v
              )}
            </p>
          ))}
        {r.parent && (
          <button onClick={() => pick(r.parent)}>
            {t("来源", "Source")} · {r.parent}
          </button>
        )}
        <div className="bar wrap">
          {r.kind === "capture" && (
            <>
              {["capture convert", "knowledge add", "decision add"].map(
                (c, i) => (
                  <button
                    key={c}
                    onClick={() =>
                      i === 0
                        ? save(c, { arg: r.id }).then((x) => nav(1, x.id))
                        : form(c)
                    }
                  >
                    <ArrowUpRight />
                    {
                      [
                        t("转为交付", "Start delivery"),
                        t("存为知识", "Save knowledge"),
                        t("存为决策", "Save decision"),
                      ][i]
                    }
                  </button>
                ),
              )}
            </>
          )}
          {r.kind === "metric" && (
            <button onClick={() => form("metric record")}>
              {t("记录结果", "Record outcome")}
            </button>
          )}
          {r.kind === "inbox" && open(r) && (
            <button
              className="primary"
              onClick={async () => {
                const body = await ask(r.title, t("回复", "Answer"), t, true);
                if (body) save("inbox answer", { arg: r.id, body });
              }}
            >
              {t("回复", "Answer")}
            </button>
          )}
          {r.kind === "inbox" &&
            open(r) &&
            [
              r.meta.read ? "unread" : "read-item",
              later(r) ? "unsnooze" : "snooze",
              "done",
            ].map((op, i) => (
              <button
                key={op}
                onClick={() =>
                  save("inbox " + op, {
                    arg: r.id,
                    until: new Date(Date.now() + 86400000).toISOString(),
                  })
                }
              >
                {
                  [
                    r.meta.read
                      ? t("标为未读", "Mark unread")
                      : t("标为已读", "Mark read"),
                    later(r)
                      ? t("取消提醒", "Cancel reminder")
                      : t("明天提醒", "Tomorrow"),
                    t("完成", "Done"),
                  ][i]
                }
              </button>
            ))}
          {r.meta.hash && (
            <button
              onClick={async () => {
                try {
                  const response = await fetch("/file/" + r.meta.hash, {
                    headers: { "X-SDW": key },
                  });
                  if (!response.ok)
                    throw Error(
                      t("无法下载附件", "Attachment unavailable") +
                        " (" +
                        response.status +
                        ")",
                    );
                  download(r.meta.filename, await response.blob());
                } catch (e) {
                  warn(String(e));
                }
              }}
            >
              <Download />
              {r.meta.filename}
            </button>
          )}
          {r.body && r.kind !== "inbox" && (
            <button
              onClick={() => download(r.title + ".md", new Blob([r.body]))}
            >
              <Download /> Markdown
            </button>
          )}
        </div>
        {r.kind === "project" &&
          rows.filter((x) => x.project === r.id).map(row)}
        <h3>
          <Clock3 />
          {t("时间线", "Timeline")}
        </h3>
        {timeline(events.filter((x) => x.id === r.id || x.parent === r.id))}
      </div>
    );
  }
  function settings() {
    return (
      <div className="pad">
        <h1>{labels[6]}</h1>
        <Tabs
          items={
            cn
              ? ["外观与语言", "审批流程", "Agent 指引", "数据与备份", "关于"]
              : [
                  "Appearance & language",
                  "Workflow",
                  "Instructions",
                  "Data & backup",
                  "About",
                ]
          }
          value={settingsTab}
          select={tab}
        />
        {settingsTab === 0 && (
          <>
            <h3>{t("外观", "Appearance")}</h3>
            <Themes theme={theme} t={t} select={setTheme} />
          </>
        )}
        {settingsTab === 4 && (
          <>
            <h2>SDW 0.2</h2>
            <p>Software Delivery Workspace</p>
            {t("数据保存在本机", "Your workspace is local.")}
          </>
        )}
        <form
          id="config"
          className="prefs"
          hidden={settingsTab > 2}
          onSubmit={(e) => {
            e.preventDefault();
            const values = new FormData(e.currentTarget);
            values.set("gates", values.getAll("gates").join(" "));
            save("config set", Object.fromEntries(values) as Data);
          }}
          key={JSON.stringify(config)}
        >
          {["ui", "documents"].map((k, i) => (
            <label hidden={settingsTab !== 0} key={k}>
              {i
                ? t("文档语言", "Document language")
                : t("界面语言", "UI language")}
              <select name={k} defaultValue={config[k] || "zh-CN"}>
                <option value="zh-CN">简体中文</option>
                <option value="en">English</option>
              </select>
            </label>
          ))}
          <fieldset className="gate-grid" hidden={settingsTab !== 1}>
            <legend>{t("需要审批的阶段", "Approval stages")}</legend>
            {stages.map((k, i) => (
              <label key={k}>
                <input
                  type="checkbox"
                  name="gates"
                  value={k}
                  defaultChecked={(config.gates ?? "plan design build deploy")
                    .split(/\s+/)
                    .includes(k)}
                />
                <span>
                  {stage(k)}
                  <small style={{ display: "block" }}>
                    {
                      ["intent", "spec", "plan", "tests", "release", "outcome"][
                        i
                      ]
                    }
                    .md
                  </small>
                </span>
              </label>
            ))}
            <small>
              {t(
                "可多选。简化流程仅检查部署阶段。",
                "Choose any stages. Quick mode checks only deployment.",
              )}
            </small>
          </fieldset>
          <label hidden={settingsTab !== 2}>
            {t("Agent 补充指引", "Agent instructions")}
            <textarea name="prompt" defaultValue={config.prompt} />
          </label>
          {settingsTab === 1 && (
            <button
              type="button"
              onClick={() =>
                document
                  .querySelectorAll<HTMLInputElement>("[name=gates]")
                  .forEach(
                    (x) =>
                      (x.checked = [
                        "plan",
                        "design",
                        "build",
                        "deploy",
                      ].includes(x.value)),
                  )
              }
            >
              {t("恢复默认选择", "Reset selection")}
            </button>
          )}
          <button className="primary">{t("保存", "Save")}</button>
        </form>
        <section hidden={settingsTab !== 2}>
          <h2>Playbook</h2>
          {guide.map((v, i) => (
            <details key={i}>
              <summary>{stage(stages[i])}</summary>
              <p>{v}</p>
              <textarea
                key={config[stages[i]] ?? ""}
                form="config"
                aria-label={stages[i]}
                name={stages[i]}
                defaultValue={config[stages[i]]}
                placeholder={t("阶段补充指引", "Additional stage instructions")}
              />
            </details>
          ))}
        </section>
        <section hidden={settingsTab !== 3}>
          <h2>{t("数据与备份", "Data & backup")}</h2>
          <code>sdw backup workspace.db</code>
          <p>
            <button
              onClick={() =>
                download(
                  "sdw.json",
                  new Blob([JSON.stringify({ rows, events }, null, 2)]),
                )
              }
            >
              <Download /> JSON
            </button>
          </p>
        </section>
      </div>
    );
  }
  const [cmd, name] = modal.split(":");
  const commands = [
    "start",
    "capture",
    "project add",
    "knowledge add",
    "report add",
    "inbox add",
    "stream add",
    "decision add",
    "metric add",
    "metric record",
    "evidence add",
    "doc write",
  ];
  const titles = cn
    ? [
        "新建交付",
        "快速记录",
        "新建项目",
        "添加知识",
        "新建报告",
        "发起请求",
        "新建工作流",
        "记录决策",
        "定义指标",
        "记录结果",
        "添加证据",
        "新建文档",
      ]
    : [
        "New delivery",
        "Capture idea",
        "New project",
        "Add knowledge",
        "New report",
        "Request input",
        "New workstream",
        "Record decision",
        "Define metric",
        "Record result",
        "Add evidence",
        "New document",
      ];
  const title =
    cmd === "stage close"
      ? t("确认交付结果", "Confirm outcome")
      : cmd === "capture edit"
        ? t("编辑记录", "Edit capture")
        : cmd === "activity add"
          ? t("记录变更", "Record change")
          : titles[commands.indexOf(cmd)];
  const needsD = ![
    "stage close",
    "capture edit",
    "start",
    "capture",
    "project add",
    "knowledge add",
    "metric record",
  ].includes(cmd);
  const formFields: Record<string, string[]> = {
    "knowledge add": ["category"],
    "metric add": ["baseline", "target", "window"],
    "decision add": ["reason", "alternatives"],
    "metric record": ["actual", "reason"],
    "stream add": ["depends"],
    "evidence add": ["source"],
  };
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (submitting.current || !dialog || dialog.route !== location.hash) return;
    submitting.current = true;
    setBusy(true);
    try {
      const selected = dialog.subject;
      const id = selected?.id || "";
      const data = Object.fromEntries(new FormData(e.currentTarget)) as Data;
      if (
        selected &&
        ["metric record", "capture edit", "stage close"].includes(cmd)
      )
        data.base = String(selected.version);
      if (
        selected?.kind === "capture" &&
        ["decision add", "knowledge add"].includes(cmd)
      )
        data.parent = selected.id;
      if (
        selected?.kind === "stream" &&
        needsD &&
        data.delivery === selected.delivery
      )
        data.stream = selected.id;
      if (cmd === "capture edit") {
        data.title = data.arg;
        data.arg = id;
      }
      if (cmd === "decision add" && selected?.kind === "decision")
        data.parent = id;
      if (cmd === "metric record") {
        data.arg = id;
        if (selected?.status !== "open" && !data.reason?.trim()) {
          warn(t("请填写更正原因", "Enter a reason for the correction"));
          return;
        }
      }
      if (cmd === "stage close") {
        data.delivery = selected!.delivery;
        if (selected?.kind === "stream") data.stream = id;
      }
      if ("upload" in data) {
        const file = data.upload as unknown as File;
        delete data.upload;
        if (file.size) {
          data.filename = file.name;
          data.upload = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result).split(",")[1]);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }
      }
      const r = await save(cmd, data).catch(() => null);
      if (!r || location.hash !== dialog.route) return;
      setDialog(undefined);
      nav(
        Math.max(
          0,
          pages.indexOf(
            r.kind === "activity" ||
              r.kind === "doc" ||
              r.kind === "stream" ||
              r.kind === "metric" ||
              r.kind === "decision" ||
              r.kind === "evidence"
              ? "delivery"
              : r.kind,
          ),
        ),
        r.id,
      );
    } catch (error) {
      warn(String(error));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const choices: [string, () => void, string?][] = [
    [t("快速记录", "Capture"), () => form("capture")],
    [t("新建交付", "New delivery"), () => form("start")],
    ...["system", "light", "dark"].map((k, i): [string, () => void] => [
      t(["跟随系统", "浅色模式", "深色模式"][i], k),
      () => setTheme(k),
    ]),
    ...labels.map((k, i): [string, () => void] => [k, () => nav(i)]),
    ...rows
      .slice()
      .reverse()
      .filter((r) => r.kind !== "config")
      .map((r): [string, () => void, string] => [
        r.title + "　" + r.id + "　" + label(r.kind),
        () =>
          nav(
            pages.includes(r.kind) ? pages.indexOf(r.kind) : r.delivery ? 1 : 0,
            r.id,
          ),
        [r.body, ...Object.values(r.meta)].join(" "),
      ]),
  ];
  return (
    <main className={requested ? "has-selection" : ""}>
      <header>
        <button aria-label="Menu" onClick={() => toggle(!menu)}>
          <PanelLeft />
        </button>
        <b className="logo">
          <img src="/sdw.svg" alt="" />
          sdw
        </b>
        <span className="sep">/</span>
        {labels[page]}
        {d && (
          <>
            <ChevronRight />
            <button onClick={() => nav(1, d.id)}>{d.title}</button>
          </>
        )}
        <span className="grow" />
        <button className="search" onClick={() => paletteOpen(true)}>
          <Search />
          <span>{t("搜索与操作", "Search & actions")}</span>
          <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K</kbd>
        </button>
        <button
          aria-label={t("复制链接", "Copy link")}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                location.href.split("#")[0] + "#/" + pages[page] + "/" + id,
              );
              warn(t("链接已复制", "Link copied"));
            } catch {
              warn(t("请复制地址栏网址", "Copy the URL in the address bar"));
            }
          }}
        >
          <Link2 />
        </button>
        <button
          aria-label={t("外观", "Appearance")}
          onClick={() => setMenu(!themeMenu)}
        >
          {mode === "dark" ? <Moon /> : <Sun />}
        </button>
        {themeMenu && (
          <div className="theme-pop">
            <Themes theme={theme} t={t} select={setTheme} />
          </div>
        )}
        <button className="primary" onClick={() => newItem("capture")}>
          <Plus />
          {t("快速记录", "Capture")}
        </button>
      </header>
      <div className="workspace">
        {menu && (
          <nav>
            {pages.map((p, i) => {
              const Icon = icons[i];
              return (
                <div key={p} className={"navpart part" + i}>
                  {i === 0 && <small>{t("工作区", "Workspace")}</small>}
                  {i === 3 && <small>{t("资料库", "Library")}</small>}
                  {i === 6 && deliveries.some((v) => v.meta.pinned) && (
                    <>
                      <small>{t("已固定", "Pinned")}</small>
                      {deliveries
                        .filter((v) => v.meta.pinned)
                        .map((v) => (
                          <button
                            key={v.id}
                            onClick={() => nav(1, v.id)}
                            title={v.title}
                          >
                            <Pin />
                            {v.title}
                          </button>
                        ))}
                    </>
                  )}
                  <button
                    title={labels[i]}
                    className={page === i && !query ? "active" : ""}
                    key={p}
                    onClick={() => nav(i)}
                  >
                    <Icon />
                    {labels[i]}
                    <span className="grow" />
                    {i === 0 && pending.length > 0 && (
                      <strong>{pending.length}</strong>
                    )}
                  </button>
                </div>
              );
            })}
          </nav>
        )}
        {page !== 6 ? (
          <>
            {page === 0 && (
              <aside className="list inbox">
                <div className="bar">
                  <h3>{labels[0]}</h3>
                  <small>{list.length}</small>
                  <span className="grow" />
                  <button
                    title={t("发起请求", "Request input")}
                    onClick={() => form("inbox add")}
                  >
                    <Plus />
                  </button>
                </div>
                <Tabs
                  items={
                    cn
                      ? ["待办", "稍后", "已处理", "全部"]
                      : ["Pending", "Later", "Done", "All"]
                  }
                  value={Math.max(0, inboxTab.indexOf(filter))}
                  select={(i) => {
                    change(inboxTab[i]);
                    pick("");
                  }}
                />
                {list.map(row)}
                {!list.length && (
                  <p className="muted">
                    {t("这里暂无事项", "Nothing here yet")}
                  </p>
                )}
              </aside>
            )}
            {page === 1 && d && (
              <aside className="list tree">
                <button className="line" onClick={() => pick(d.id)}>
                  <Layers />
                  {t("概览", "Overview")}
                </button>
                {stages.map((s) => (
                  <div key={s}>
                    <h3>{stage(s)}</h3>
                    {related
                      .filter(
                        (r) =>
                          r.kind === "doc" &&
                          (docs.includes(r.title)
                            ? docs[stages.indexOf(s)] === r.title
                            : r.stage === s),
                      )
                      .map((r) => (
                        <button
                          key={r.id}
                          className={"line " + (r.id === id ? "active" : "")}
                          onClick={() => pick(r.id)}
                        >
                          <FileText />
                          {r.stream} {r.title}.md
                        </button>
                      ))}
                  </div>
                ))}
                {related.filter((x) => x.kind === "stream").map(row)}
              </aside>
            )}
            <div className="content">
              {page === 0 && requested && (
                <button className="mobile-back" onClick={() => pick("")}>
                  <ChevronLeft />
                  {labels[0]}
                </button>
              )}
              {selected ? (
                <>
                  {page !== 0 && (
                    <div className="back">
                      <button
                        onClick={() => pick(d && d.id !== id ? d.id : "")}
                      >
                        <ChevronLeft />
                        {d && d.id !== id ? d.title : labels[page]}
                      </button>
                    </div>
                  )}
                  {doc ? (
                    <Document
                      key={id}
                      doc={doc}
                      focus={selected}
                      rows={rows}
                      events={events}
                      save={save}
                      t={t}
                    />
                  ) : ["delivery", "stream"].includes(selected.kind) ? (
                    overview(selected)
                  ) : (
                    detail(selected)
                  )}
                </>
              ) : page === 0 ? (
                empty
              ) : page === 6 ? (
                settings()
              ) : page === 5 ? (
                <div className="pad">
                  <h1>{labels[page]}</h1>
                  <div className="bar">
                    <button
                      className="primary"
                      onClick={() => form("report add")}
                    >
                      <Plus />
                      {t("新建报告", "New report")}
                    </button>
                    <button onClick={() => change(filter ? "" : "archive")}>
                      {filter ? t("返回", "Back") : t("已归档", "Archived")}
                    </button>
                  </div>
                  {list.map(row)}
                  <details>
                    <summary>{t("活动汇总", "Activity summary")}</summary>
                    <div className="bar">
                      <input
                        type="date"
                        value={from}
                        onChange={(e) => date(e.target.value)}
                      />
                      <select
                        value={project}
                        onChange={(e) => scope(e.target.value)}
                      >
                        <option value="">
                          {t("全部项目", "All projects")}
                        </option>
                        {[...projects, ...deliveries].map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title}
                          </option>
                        ))}
                      </select>
                      <select
                        value={eventKind}
                        onChange={(e) => kindFilter(e.target.value)}
                      >
                        <option value="">
                          {t("全部活动", "All activity")}
                        </option>
                        {Array.from(new Set(events.map((x) => x.kind))).map(
                          (k) => (
                            <option key={k} value={k}>
                              {label(k)}
                            </option>
                          ),
                        )}
                      </select>
                    </div>
                    {timeline(
                      events.filter(
                        (r) =>
                          (!eventKind || r.kind === eventKind) &&
                          (!project ||
                            [r.delivery, r.project].includes(project)) &&
                          r.time >= from,
                      ),
                    )}
                  </details>
                </div>
              ) : rows.some((r) => r.kind === pages[page]) ? (
                <div className="pad results">
                  <div className="bar">
                    <h1>{labels[page]}</h1>
                    <span className="grow" />
                    <button
                      className="primary"
                      onClick={() => form(create[page])}
                    >
                      <Plus />
                      {t("新建", "New")}
                    </button>
                  </div>
                  {page === 1 ? (
                    <Tabs
                      items={
                        cn
                          ? ["进行中", "等待处理", "已完成"]
                          : ["Active", "Waiting", "Completed"]
                      }
                      value={Math.max(
                        0,
                        ["", "waiting", "closed"].indexOf(filter),
                      )}
                      select={(i) => change(["", "waiting", "closed"][i])}
                    />
                  ) : (
                    <Tabs
                      items={cn ? ["全部", "已归档"] : ["Current", "Archived"]}
                      value={filter === "archive" ? 1 : 0}
                      select={(i) => change(i ? "archive" : "")}
                    />
                  )}
                  <div className="bar wrap">
                    <input
                      className="grow"
                      placeholder={t("筛选名称或内容", "Filter records")}
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    {page === 1 && (
                      <select
                        value={project}
                        onChange={(e) => scope(e.target.value)}
                      >
                        <option value="">
                          {t("全部项目", "All projects")}
                        </option>
                        {projects.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.title}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={sort}
                      onChange={(e) => order(e.target.value)}
                    >
                      <option value="time">{t("最近更新", "Updated")}</option>
                      <option value="name">{t("名称", "Name")}</option>
                      {page === 1 && (
                        <option value="stage">{t("阶段", "Stage")}</option>
                      )}
                    </select>
                  </div>
                  {!shown.length && (
                    <p>{t("没有匹配的记录", "No matching records")}</p>
                  )}
                  {shown.map((r) => (
                    <button
                      className="line"
                      key={r.id}
                      onClick={() => pick(r.id)}
                    >
                      {r.meta.pinned && <Pin />}
                      <strong className="grow">{r.title}</strong>
                      {r.meta.category && <small>{r.meta.category}</small>}
                      {page === 1 && <span>{stage(r.stage)}</span>} {meta(r)}
                      <em>
                        {page === 1 && waiting(r)
                          ? t("等待处理", "Waiting")
                          : label(r.status)}
                      </em>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              ) : (
                empty
              )}
            </div>
          </>
        ) : (
          <div className="content">{settings()}</div>
        )}
      </div>
      {history && (
        <div className="shade">
          <section className="modal">
            <div className="bar">
              {meta(history)}
              <span className="grow" />
              <button onClick={() => showHistory(undefined)}>×</button>
            </div>
            <h2>
              {history.title} · v{history.version}
            </h2>
            <small>
              {history.event} · {history.status}
            </small>
            <Reader body={history.body} />
            {Object.entries(history.meta).map(([k, v]) => (
              <p key={k}>
                {k}　{v}
              </p>
            ))}
            <button
              className="primary"
              onClick={() => {
                pick(history.id);
                showHistory(undefined);
              }}
            >
              {t("查看当前记录", "Open current record")}
            </button>
          </section>
        </div>
      )}
      {modal && dialog && (
        <div className="shade">
          <form
            className="modal"
            inert={busy}
            aria-busy={busy}
            onSubmit={submit}
          >
            <div className="bar">
              <h2>{title}</h2>
              <span className="grow" />
              <button type="button" onClick={() => form("")}>
                ×
              </button>
            </div>
            {!["stage close", "metric record"].includes(cmd) && (
              <input
                autoFocus
                name="arg"
                required
                defaultValue={
                  name ||
                  (dialog.subject?.kind === "capture"
                    ? dialog.subject.title
                    : "")
                }
                placeholder={
                  cmd === "doc write"
                    ? t("文档名称", "Document name")
                    : t("标题", "Title")
                }
              />
            )}
            {needsD && (
              <select
                name="delivery"
                required
                defaultValue={dialog.subject?.delivery}
              >
                <option value="">{t("选择交付事项", "Select delivery")}</option>
                {deliveries.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
            )}
            {cmd === "start" && (
              <select name="mode" defaultValue="standard">
                {["quick", "standard", "extended"].map((s) => (
                  <option key={s} value={s}>
                    {label(s)}
                  </option>
                ))}
              </select>
            )}
            {["stream add", "start"].includes(cmd) && (
              <select name="project" required={cmd === "stream add"}>
                <option value="">{t("选择项目", "Select project")}</option>
                {projects.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}
                  </option>
                ))}
              </select>
            )}
            {["project add", "start", "stream add"].includes(cmd) && (
              <PathField t={t} />
            )}
            {cmd === "metric record" && (
              <>
                <select name="source">
                  <option value="">{t("选择证据", "Select evidence")}</option>
                  {related
                    .filter((x) => x.kind === "evidence")
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.title}
                      </option>
                    ))}
                </select>
                <select name="result">
                  {["met", "missed", "unverified"].map((k) => (
                    <option key={k} value={k}>
                      {label(k)}
                    </option>
                  ))}
                </select>
              </>
            )}
            {(formFields[cmd] || []).map((k) => (
              <input
                name={k}
                key={k}
                placeholder={
                  cn
                    ? (
                        {
                          category: "分类",
                          baseline: "基线",
                          target: "目标",
                          window: "测量周期",
                          reason: "原因",
                          actual: "实际值",
                          source: "来源",
                          alternatives: "备选方案",
                          depends: "前置工作流 ID，以逗号分隔",
                        } as Data
                      )[k]
                    : k
                }
              />
            ))}
            {cmd === "stage close" && (
              <>
                <select name="arg">
                  {["met", "partial", "missed", "unverified"].map((s) => (
                    <option key={s} value={s}>
                      {label(s)}
                    </option>
                  ))}
                </select>
                <input name="reason" placeholder={t("结论依据", "Reason")} />
              </>
            )}
            {!["stage close", "metric record"].includes(cmd) && (
              <textarea
                name="body"
                placeholder={t("正文 · 支持 Markdown", "Details · Markdown")}
                defaultValue={
                  dialog.subject?.kind === "capture" ? dialog.subject.body : ""
                }
              />
            )}
            {cmd === "evidence add" && (
              <label>
                {t("上传证据文件（保存副本）", "Upload evidence (save a copy)")}
                <input type="file" name="upload" />
              </label>
            )}
            {cmd === "doc write" && (
              <label>
                {t("导入 Markdown 或文本文件", "Import Markdown or text")}
                <input
                  type="file"
                  accept=".md,.txt,.markdown"
                  onChange={async (e) => {
                    const f = e.target.files?.[0],
                      parent = e.target.form;
                    if (!f || !parent) return;
                    const body = parent.elements.namedItem(
                        "body",
                      ) as HTMLTextAreaElement,
                      title = parent.elements.namedItem(
                        "arg",
                      ) as HTMLInputElement;
                    if (
                      body.value &&
                      (await ask(
                        t("替换当前正文？", "Replace current text?"),
                        t("替换", "Replace"),
                        t,
                      )) === null
                    )
                      return;
                    body.value = await f.text();
                    if (!title.value)
                      title.value = f.name
                        .replace(/\.[^.]+$/, "")
                        .replace(/[^\p{L}\p{N}_-]/gu, "-");
                  }}
                />
              </label>
            )}
            <button disabled={busy} className="primary">
              {t("保存", "Save")}
            </button>
          </form>
        </div>
      )}
      {palette && (
        <Palette choices={choices} close={() => paletteOpen(false)} t={t} />
      )}
      {notice && (
        <Toast
          notice={notice}
          undo={undo}
          close={() => notify(undefined)}
          t={t}
        />
      )}
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  key ? (
    <App />
  ) : (
    <p>
      Open the private link printed by <code>sdw ui</code>. 请打开{" "}
      <code>sdw ui</code> 显示的完整私密链接。
    </p>
  ),
);

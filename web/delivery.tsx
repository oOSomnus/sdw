import { useState } from "react";
import {
  ChevronRight,
  Check,
  Plus,
  Pin,
  Undo2,
  ArrowRight,
  FileText,
} from "lucide-react";
import { type T, type Row, type Step, type Save, docs, stages } from "./model";
import { Tabs, StageRail, ask } from "./ui";
import { Bindings } from "./paths";

type Props = {
  r: Row;
  steps: Step[];
  related: Row[];
  projects: Row[];
  events: Row[];
  stage: (k: string) => string;
  label: (k: string) => string;
  t: T;
  save: Save;
  advance: (r: Row) => void;
  pick: (id: string) => void;
  form: (cmd: string) => void;
  timeline: (rows: Row[]) => React.ReactNode;
};
export function Delivery({
  r,
  steps,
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
}: Props) {
  const [tab, change] = useState(0);
  const stream = r.kind === "stream",
    closed = r.status === "closed",
    idx = stages.indexOf(r.stage);
  const records = related.filter((x) => !stream || x.stream === r.id),
    activity = events.filter(
      (x) => x.delivery === r.delivery && (!stream || x.stream === r.id),
    );
  const tabs = [
    "overview",
    "doc",
    "decision",
    "evidence",
    "activity",
    ...(stream ? [] : ["stream"]),
  ];
  const kind = tabs[tab];
  const pin = r.meta.pinned === "yes";
  const target = (id: string) => related.find((x) => x.id === id);
  function documentAt(n: number) {
    const existing = records.find(
      (x) =>
        x.kind === "doc" &&
        x.title === docs[n] &&
        x.stream === (stream ? r.id : ""),
    );
    if (existing) pick(existing.id);
    else if (!closed) form("doc write:" + docs[n]);
  }
  const actions: Record<string, string> = {
    write: t("撰写阶段文档", "Write stage document"),
    review: t("提交最新版本审阅", "Request a review"),
    pending: t("等待审批", "Review this version"),
    attention: t("处理反馈或请求", "Respond to feedback"),
    metric: t("设定成功指标", "Define success"),
    measure: t("记录实测结果", "Record measurement"),
    stream: t("推进工作流", "Continue workstream"),
    dependency: t("检查前置工作流", "Check dependency"),
    parent: t("完成共享设计", "Finish shared design"),
    activity: t("记录实际变更", "Record changes"),
  };
  function action(step: Step) {
    if (step.kind === "write") documentAt(idx);
    else if (step.kind === "metric" || step.kind === "activity")
      form(step.kind + " add");
    else pick(step.target);
  }
  function section(k: string) {
    const set = records.filter((x) => x.kind === k);
    return (
      <section className="block" key={k}>
        <div className="bar">
          <h3>
            {k === "metric" ? t("成功指标", "Success criteria") : label(k)}
          </h3>
          <span className="grow" />
          {!closed && (
            <button
              onClick={() => form(k === "doc" ? "doc write" : k + " add")}
            >
              <Plus />
              {t("添加", "Add")}
            </button>
          )}
        </div>
        {set.map((x) => (
          <button className="line" key={x.id} onClick={() => pick(x.id)}>
            {k === "doc" && <FileText />}
            <strong>{x.title}</strong>
            <span className="grow" />
            {k === "metric" ? (
              <span>
                {x.meta.baseline} → {x.meta.target} {x.meta.unit}　
                {t("实际", "Actual")} {x.meta.actual || "—"}
              </span>
            ) : k === "stream" ? (
              stage(x.stage)
            ) : (
              x.stream || x.id
            )}
            <em>{k === "doc" ? "v" + x.version : label(x.status)}</em>
            <ChevronRight />
          </button>
        ))}
        {!set.length && <small>{t("暂无记录", "No records yet")}</small>}
      </section>
    );
  }
  const previous = activity
    .filter((x) => x.id === r.id && x.stage !== r.stage)
    .at(-1);
  const next = steps[0];
  return (
    <div className="pad delivery">
      <div className="bar">
        <small>
          {r.id}　{label(r.meta.mode || r.kind)}
        </small>
        <em>{label(r.status)}</em>
        <span className="grow" />
        {!stream && (
          <button
            aria-pressed={pin}
            onClick={() =>
              save(pin ? "record unpin" : "record pin", { arg: r.id })
            }
          >
            <Pin />
            {pin ? t("取消固定", "Unpin") : t("固定", "Pin")}
          </button>
        )}
        {!closed && idx > 0 && (
          <button
            onClick={async () => {
              const dest =
                previous && stages.indexOf(previous.stage) < idx
                  ? previous.stage
                  : stages[idx - 1];
              const reason = await ask(
                t("回退至", "Return to") + " " + stage(dest),
                t("确认回退", "Return"),
                t,
                true,
              );
              if (reason)
                save("stage back", {
                  arg: dest,
                  reason,
                  base: String(r.version),
                  delivery: r.delivery,
                  stream: stream ? r.id : "",
                });
            }}
          >
            <Undo2 />
            {t("回退阶段", "Go back a stage")}
          </button>
        )}
        {closed && (
          <button onClick={() => advance(r)}>{t("重新打开", "Reopen")}</button>
        )}
      </div>
      <h1>{r.title}</h1>
      <Tabs
        items={[
          t("概览", "Overview"),
          t("文档", "Documents"),
          t("决策", "Decisions"),
          t("证据", "Evidence"),
          t("动态", "Activity"),
          ...(stream ? [] : [t("工作流", "Workstreams")]),
        ]}
        value={tab}
        select={change}
      />
      {kind === "overview" ? (
        <>
          <StageRail
            titles={stages.map(stage)}
            index={idx}
            closed={closed}
            select={documentAt}
          />
          <section className="next">
            <div className="bar">
              <strong>
                {closed ? t("交付结果", "Outcome") : t("下一步", "Next action")}
              </strong>
              <span className="grow" />
              <small>{stage(r.stage)}</small>
            </div>
            {steps.map((step, i) => (
              <button className="line" key={i} onClick={() => action(step)}>
                <span>{actions[step.kind]}</span>
                <b className="grow">
                  {target(step.target)?.title || step.target}
                </b>
                <ArrowRight />
              </button>
            ))}
            {!next &&
              (closed ? (
                <p>
                  <Check />
                  {label(r.meta.outcome)}
                </p>
              ) : (
                <button className="primary" onClick={() => advance(r)}>
                  {idx === 5
                    ? t("确认结果", "Close delivery")
                    : t("进入", "Continue to") + " " + stage(stages[idx + 1])}
                  <ArrowRight />
                </button>
              ))}
          </section>
          {r.body && <p>{r.body}</p>}
          {section("metric")}
          <div className="bar wrap">
            <button onClick={() => form("inbox add")}>
              <Plus />
              {t("发起请求", "Request input")}
            </button>
            <button onClick={() => form("evidence add")}>
              <Plus />
              {t("添加证据", "Add evidence")}
            </button>
          </div>
          <Bindings r={r} save={save} projects={projects} t={t} />
          <div className="bar">
            <h3>{t("最近动态", "Recent activity")}</h3>
            <span className="grow" />
            <button onClick={() => change(4)}>
              {t("全部", "All")}
              <ChevronRight />
            </button>
          </div>
          {timeline(activity.slice(-4))}
        </>
      ) : kind === "activity" ? (
        <>
          <div className="bar">
            <h3>{t("时间线", "Timeline")}</h3>
            <button onClick={() => form("activity add")}>
              <Plus />
              {t("记录", "Record")}
            </button>
          </div>
          {timeline(activity)}
        </>
      ) : (
        section(kind)
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Moon, Sun, Monitor, Undo2, X, Search, Check } from "lucide-react";
import type { Row, T } from "./model";

export function ask(
  title: string,
  action: string,
  t: T,
  reason = false,
  initial = "",
) {
  return new Promise<string | null>((resolve) => {
    const box = document.createElement("dialog"),
      form = document.createElement("form"),
      h = document.createElement("h3"),
      text = document.createElement("textarea"),
      bar = document.createElement("div"),
      ok = document.createElement("button"),
      cancel = document.createElement("button");
    box.className = "question";
    form.method = "dialog";
    h.textContent = title;
    form.append(h);
    if (reason) {
      text.required = true;
      text.autofocus = true;
      text.value = initial;
      text.placeholder = t("请输入说明", "Enter details");
      form.append(text);
    }
    bar.className = "bar";
    ok.className = "primary";
    ok.textContent = action;
    ok.value = "ok";
    cancel.textContent = t("取消", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => box.close();
    bar.append(cancel, ok);
    form.append(bar);
    box.append(form);
    document.body.append(box);
    box.onclose = () => {
      resolve(box.returnValue === "ok" ? text.value : null);
      box.remove();
    };
    box.showModal();
  });
}
export function useTheme(theme: string) {
  const [dark, update] = useState(
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)"),
      listen = () => update(mq.matches);
    mq.addEventListener("change", listen);
    return () => mq.removeEventListener("change", listen);
  }, []);
  const mode = theme === "system" ? (dark ? "dark" : "light") : theme;
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("sdw-theme", theme);
  }, [mode, theme]);
  return mode;
}
export function Themes({
  theme,
  t,
  select,
}: {
  theme: string;
  t: T;
  select: (key: string) => void;
}) {
  return (
    <div className="themes">
      {[Monitor, Sun, Moon].map((Icon, i) => {
        const key = ["system", "light", "dark"][i];
        return (
          <button
            key={key}
            aria-pressed={theme === key}
            type="button"
            onClick={() => select(key)}
          >
            <Icon />
            {
              [t("跟随系统", "System"), t("浅色", "Light"), t("深色", "Dark")][
                i
              ]
            }
          </button>
        );
      })}
    </div>
  );
}
export type Notice = { text: string; row?: Row };
export function Toast({
  notice,
  close,
  undo,
  t,
}: {
  notice: Notice;
  close: () => void;
  undo: () => void;
  t: T;
}) {
  const [hovered, hover] = useState(false),
    [focused, focus] = useState(false);
  const paused = hovered || focused;
  const dismiss = useRef(close);
  dismiss.current = close;
  useEffect(() => {
    if (paused) return;
    const h = setTimeout(() => dismiss.current(), 8000);
    return () => clearTimeout(h);
  }, [paused, notice]);
  return (
    <div
      className="toast"
      role="status"
      onMouseEnter={() => hover(true)}
      onMouseLeave={() => hover(false)}
      onFocus={() => focus(true)}
      onBlur={(e) => focus(e.currentTarget.contains(e.relatedTarget))}
    >
      {notice.text}
      {notice.row && (
        <button onClick={undo}>
          <Undo2 />
          {t("撤销", "Undo")}
        </button>
      )}
      <button aria-label={t("关闭", "Dismiss")} onClick={close}>
        <X />
      </button>
    </div>
  );
}
export function Palette({
  choices,
  close,
  t,
}: {
  choices: [string, () => void, string?][];
  close: () => void;
  t: T;
}) {
  const [q, change] = useState(""),
    [index, setIndex] = useState(0);
  const items = choices
    .filter(([name, , extra]) =>
      (name + " " + (extra || ""))
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    )
    .slice(0, 40);
  function run(i: number) {
    if (items[i]) {
      close();
      items[i][1]();
    }
  }
  return (
    <div className="shade" onClick={close}>
      <section
        className="modal palette"
        role="dialog"
        onClick={(e) => e.stopPropagation()}
      >
        <label className="bar">
          <Search />
          <input
            className="grow"
            autoFocus
            placeholder={t("搜索记录或执行操作", "Find records or actions")}
            value={q}
            onChange={(e) => {
              change(e.target.value);
              setIndex(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") run(index);
              if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                const n = Math.max(
                  0,
                  Math.min(
                    items.length - 1,
                    index + (e.key === "ArrowUp" ? -1 : 1),
                  ),
                );
                setIndex(n);
                document
                  .getElementById("option" + n)
                  ?.scrollIntoView({ block: "nearest" });
              }
            }}
          />
        </label>
        <div>
          {items.map(([name], i) => (
            <button
              key={i}
              id={"option" + i}
              className={i === index ? "active" : ""}
              onClick={() => run(i)}
            >
              {name}
            </button>
          ))}
          {!items.length && t("没有匹配的记录", "No matches")}
        </div>
      </section>
    </div>
  );
}
export function Tabs({
  items,
  value,
  select,
}: {
  items: string[];
  value: number;
  select: (i: number) => void;
}) {
  return (
    <div className="tabs">
      {items.map((title, i) => (
        <button
          key={title}
          aria-pressed={value === i}
          onClick={() => select(i)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
export function StageRail({
  titles,
  index,
  closed,
  select,
}: {
  titles: string[];
  index: number;
  closed: boolean;
  select: (n: number) => void;
}) {
  return (
    <div className="rail">
      {titles.map((name, i) => (
        <button
          key={name}
          onClick={() => select(i)}
          className={closed || i < index ? "past" : i === index ? "now" : ""}
        >
          <span>{closed || i < index ? <Check /> : i + 1}</span>
          {name}
        </button>
      ))}
    </div>
  );
}

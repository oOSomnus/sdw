export type Data = Record<string, string>;
import type { Row } from "./row";
export type { Row } from "./row";
export type Step = { kind: string; target: string; message: string };
export type Snapshot = {
  actions: Record<string, Step[]>;
  rows: Row[];
  events: Row[];
  guide: string[];
};
export const stages = ["plan", "design", "build", "test", "deploy", "maintain"];
export const docs = ["intent", "spec", "plan", "tests", "release", "outcome"];
export const open = (r: Row) =>
  ["open", "pending", "changes", "rejected"].includes(r.status);
export const key = documentKey();
function documentKey() {
  if (typeof document === "undefined") return "";
  if (location.hash.startsWith("#key=")) {
    sessionStorage.setItem("sdw-key", location.hash.slice(5));
    history.replaceState(null, "", location.pathname);
  }
  return sessionStorage.getItem("sdw-key") || "";
}
export function watchChanges(refresh: () => void) {
  const controller = new AbortController();
  let retry: number | undefined;
  async function listen() {
    try {
      const response = await fetch("/events", {
        headers: { "X-SDW": key },
        signal: controller.signal,
      });
      if (response.status === 403) return;
      if (!response.ok || !response.body)
        throw Error("Event stream unavailable");
      const reader = response.body.getReader();
      while (!(await reader.read()).done) refresh();
    } catch {
      // Reconnect after a temporary local service interruption.
    }
    if (!controller.signal.aborted) retry = window.setTimeout(listen, 2000);
  }
  void listen();
  return () => {
    controller.abort();
    clearTimeout(retry);
  };
}
export async function api<T>(cmd: string, data: Data = {}): Promise<T> {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-SDW": key },
    body: JSON.stringify({ ...data, cmd }),
  });
  if (!res.ok) throw Error(await res.text());
  return res.json();
}
export function download(name: string, blob: Blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
export function locate(text: string, meta: Data) {
  const q = meta.quote;
  if (!q) return -1;
  const full = (meta.before || "") + q + (meta.after || "");
  const match = text.indexOf(full);
  return match < 0 || text.indexOf(full, match + 1) >= 0
    ? -1
    : match + (meta.before || "").length;
}
export type T = (cn: string, en: string) => string;
export type Save = (cmd: string, data: Data) => Promise<Row>;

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
  return typeof document === "undefined"
    ? ""
    : document.querySelector("meta[name=sdw]")?.getAttribute("content") || "";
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
  const pos = text.indexOf(q);
  if (pos < 0 || text.indexOf(q, pos + 1) < 0) return pos;
  const full = (meta.before || "") + q + (meta.after || "");
  const match = text.indexOf(full);
  return match < 0 || text.indexOf(full, match + 1) >= 0
    ? -1
    : match + (meta.before || "").length;
}
export type T = (cn: string, en: string) => string;
export type Save = (cmd: string, data: Data) => Promise<Row>;

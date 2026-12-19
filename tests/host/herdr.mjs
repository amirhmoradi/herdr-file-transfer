// The `herdr` module for Node: real files and programs on this computer (exec, readTextFile),
// and the rest as plain state a test sets (`host`).
import { execFile } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";

export const host = {
  cwd: process.cwd(), shared: new Map(), props: null, notes: [], runs: [], overlays: [], storage: new Map(),
  platform: "linux", commands: [],
};
// As Herdr: one storage for each set of props (views with the same props share it).
const slot = k => `${JSON.stringify(host.props ?? null)}\n${k}`;
globalThis.localStorage = {
  getItem: k => host.storage.get(slot(k)) ?? null,
  setItem: (k, v) => host.storage.set(slot(k), String(v)),
  removeItem: k => host.storage.delete(slot(k)),
};
export const exec = (cmd, args = [], o = {}) => new Promise((resolve) => {
  execFile(cmd, args, { cwd: o.cwd, timeout: o.timeout, maxBuffer: 64 << 20, encoding: "utf8" }, (err, stdout, stderr) => {
    if (err && typeof err.code === "string") return resolve({ code: 127, stdout: "", stderr: String(err.message) });
    resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr });
  });
});
export const hc = (args) => exec("false", args);
export async function readTextFile(path) { try { return await readFile(path, "utf8"); } catch { return null; } }
// As Herdr: only if the file is still `expected`; null: there must be no file yet.
export async function writeTextFile(path, text, expected) {
  if (expected !== undefined) {
    const now = await readTextFile(path);
    if (now !== expected) throw new Error(expected === null ? "The file exists (stale snapshot)" : "The file changed on disk (stale snapshot)");
  }
  await writeFile(path, text);
}
export const watchFolder = () => { const p = new Promise(() => {}); p.cancel = () => {}; return p; };
export const shared = k => host.shared.get(k) ?? null;
export const setShared = (k, v) => host.shared.set(k, v);
export const props = () => host.props;
export const theme = () => new Proxy({}, { get: (_t, p) => `#${String(p)}` });
export const settings = () => ({ font_family: "mono", font_size: 13, zoom: 1, dark: true });
export const window = () => ({ platform: host.platform, active: true });
export const spaces = () => [{ id: "s1", active: true, folder: host.cwd, machine: null, tabs: [{ id: "t1" }] }];
export const panes = () => [{ pane: "p1", tab: "t1", terminal: "1", cwd: host.cwd, mod: null }];
export const focused = () => ({ pane: "p1", tab: "t1", terminal: "1", cwd: host.cwd });
export const agents = () => [];
export const layout = () => ({});
export const keys = () => [];
export const checking = () => false;
export const nextCommand = () => new Promise(() => {});
export const notify = n => host.notes.push(n);
export const run = (...a) => host.runs.push(a);
export const openOverlay = o => host.overlays.push(o);
export const closeOverlay = () => {};
export const appHome = () => host.appHome;
export const home = () => process.env.HOME;
export const pickFiles = async () => null;
export const pickFolder = async () => null;
// A terminal's rows, set by a test: host.rows = [{ text, wrapped }], padded to host.cols.
export function terminalRows(_terminal, from, count) {
  const rows = host.rows ?? [];
  // As wide as the widest row: a test's hard-wrapped rows fit their terminal.
  const cols = Math.max(host.cols ?? 40, ...rows.map(r => [...r.text].length));
  return {
    total: rows.length,
    rows: rows.slice(from, from + count).map(r => ({
      cells: [...r.text.padEnd(cols, " ")].slice(0, cols).map(ch => ({ text: ch === " " ? "" : ch, wide: false })),
      wrapped: Boolean(r.wrapped),
    })),
  };
}

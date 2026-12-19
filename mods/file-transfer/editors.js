// Desktop editors for a row's menu: VS Code, Cursor and Zed, for a file or a folder here, and
// over SSH for one on another machine (VS Code and Cursor through Remote - SSH, Zed through its
// ssh:// paths). More come from the setting `editors` (prefs.js):
//   [{ "name": "Sublime Text", "command": "subl", "args": ["{path}"], "remote": null }]
// where `remote`, when given, is the arguments for a path on a machine ({host}, {path}).
// Only the editors installed on this computer are offered.
//
// The idea is Filer Pro's (https://github.com/Srv-02/herdr-filerpro, lib/editors.js, MIT).
import { exec } from "herdr";
import { prefs } from "./prefs.js";

const BUILT_IN = [
  { id: "code", name: "VS Code", command: "code", args: ["{path}"], remote: ["--remote", "ssh-remote+{host}", "{path}"] },
  { id: "cursor", name: "Cursor", command: "cursor", args: ["{path}"], remote: ["--remote", "ssh-remote+{host}", "{path}"] },
  { id: "zed", name: "Zed", command: "zed", args: ["{path}"], remote: ["ssh://{host}{path}"] },
];

// Every editor known: the built-in ones, then the setting's (named by their command).
export function editors() {
  const own = (prefs().editors ?? []).filter(e => e && typeof e.command === "string" && Array.isArray(e.args))
    .map(e => ({ id: `own:${e.command}`, name: String(e.name ?? e.command), command: e.command, args: e.args, remote: Array.isArray(e.remote) ? e.remote : null }));
  return [...BUILT_IN, ...own];
}

// The ids of the editors installed here (their command is on the PATH).
export async function installed() {
  const all = editors();
  const r = await exec("sh", ["-c", 'for c; do command -v "$c" >/dev/null 2>&1 && printf "%s\\n" "$c"; done', "editors", ...all.map(e => e.command)]).catch(() => null);
  const found = new Set((r?.stdout ?? "").split("\n").filter(Boolean));
  return all.filter(e => found.has(e.command)).map(e => e.id);
}

// Opens `path` in the editor `id`: here, or with `host` (an ssh target) on a machine.
export async function openIn(id, path, host = null) {
  const e = editors().find(x => x.id === id);
  if (!e) throw new Error("That editor is no longer set up");
  const args = host ? e.remote : e.args;
  if (!args) throw new Error(`${e.name} can't open files on another machine`);
  const r = await exec(e.command, args.map(a => a.replaceAll("{host}", host ?? "").replaceAll("{path}", path)), { timeout: 30000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${e.name} exited with code ${r.code}`);
}

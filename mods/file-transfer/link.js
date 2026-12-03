// File Transfer's terminal link handler: what a Ctrl-click (Cmd-click on
// macOS) on a path or a URL in a terminal does. A file opens in the File
// Transfer panel, wherever it is on the terminal's machine; a URL opens in
// this computer's browser. Anything else is passed on to Herdr.
import { exec, run, panes, layout, setShared } from "herdr";

// The folder this mod is installed as: mods/<MOD>/. Keep it the same as in main.js.
const MOD = "file-transfer";
// The shared value main.js watches.
const OPEN = "file-transfer.open";

// Tries each candidate ($2...) against the terminal's folder ($1) and prints
// "d" or "f" and the absolute path of the first one that exists.
const RESOLVE = `cwd=$1; shift
for p; do
  case $p in "~") p=$HOME ;; "~/"*) p=$HOME/\${p#"~/"} ;; esac
  case $p in /*) ;; *) p=$cwd/$p ;; esac
  if [ -d "$p" ]; then cd "$p" 2>/dev/null && { echo d; pwd -P; exit 0; }
  elif [ -e "$p" ]; then
    d=$(cd "$(dirname -- "$p")" 2>/dev/null && pwd -P) || continue
    echo f; printf '%s/%s\\n' "\${d%/}" "$(basename -- "$p")"; exit 0
  fi
done
exit 3`;

// The ways the clicked text may name a file: as it is, without a :line:column
// or #L12 suffix, and decoded if it is a file: URI.
function candidates(link) {
  const out = [];
  const add = path => { if (path && !out.includes(path)) out.push(path); };
  add(link.path);
  const raw = String(link.raw ?? "").trim();
  if (/^file:\/\//i.test(raw)) {
    try { add(decodeURIComponent(raw.replace(/^file:\/\/[^/]*/i, "").replace(/#.*$/, ""))); } catch {}
  } else {
    add(raw);
    add(raw.replace(/(:\d+(-\d+)?(:\d+)?:?|#L\d+(-L?\d+)?)$/, ""));
  }
  return out.filter(path => !path.includes("\0"));
}

// Brings the panel into view: selects it in its stack and shows its hidden
// parents. Where no layout block holds the mod, it opens as a pane.
function reveal(source) {
  const trail = (node, above) => {
    if (!node || typeof node !== "object") return null;
    if (node.content?.mod === MOD) return [...above, node];
    for (const child of node.children ?? []) {
      const found = trail(child, [...above, node]);
      if (found) return found;
    }
    return null;
  };
  let found = null;
  try { found = trail(layout(), []); } catch {}
  if (found) {
    for (let i = 0; i < found.length; i++) {
      const node = found[i], child = found[i + 1];
      if (node.type === "stack" && child?.id && node.id) run("layout.select", { stack: node.id, child: child.id });
      if (node.hidden && node.id) run("layout.show", { id: node.id });
    }
  } else if (!panes().some(pane => pane.mod === MOD)) {
    run("pane.split", { direction: "right", mod: MOD, ...(source.pane ? { pane: source.pane } : {}) });
  }
}

async function openUrl(url) {
  for (const [command, args] of [["xdg-open", [url]], ["open", [url]], ["cmd", ["/c", "start", "", url]]]) {
    try {
      const r = await exec(command, args, { timeout: 15000 });
      if (r.code === 0) return "handled";
    } catch {}
  }
  return "pass";
}

export async function handleLink({ link, source }) {
  if (link.kind === "url") return /^https?:\/\//i.test(link.url) ? openUrl(link.url) : "pass";
  const on = source.machine ?? null, paths = candidates(link);
  if (!paths.length) return "pass";
  let kind, path;
  try {
    const r = await exec("sh", ["-c", RESOLVE, "file-transfer", source.cwd || "/", ...paths], { on, timeout: 15000 });
    if (r.code !== 0) return "pass";
    [kind, path] = r.stdout.split("\n");
  } catch { return "pass"; }
  if (!path) return "pass";
  const dir = kind === "d";
  // A folder is shown only as part of the tree; elsewhere Herdr's opener has it.
  if (dir && !(source.cwd && path.startsWith(source.cwd.replace(/\/+$/, "") + "/"))) return "pass";
  setShared(OPEN, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, at: Date.now(), path, on, dir, line: link.line ?? null });
  reveal(source);
  return "handled";
}

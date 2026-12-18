// File Transfer's terminal link handler: what a Ctrl-click (Cmd-click on
// macOS) on a path or a URL in a terminal does. A file opens in the File
// Transfer panel, wherever it is on the terminal's machine; a URL opens in
// this computer's browser. Anything else is passed on to Herdr.
import { exec, run, panes, layout, setShared, terminalRows } from "herdr";

// The folder this mod is installed as: mods/<MOD>/. Keep it the same as in main.js.
const MOD = "file-transfer";
// The shared value main.js watches.
const OPEN = "file-transfer.open";

// Tries each candidate ($2...) against the terminal's folder ($1) and prints
// "d" or "f", the absolute path of the first one that exists, and its number.
const RESOLVE = `cwd=$1; shift; n=0
for p; do
  n=$((n+1))
  case $p in "~") p=$HOME ;; "~/"*) p=$HOME/\${p#"~/"} ;; esac
  case $p in /*) ;; *) p=$cwd/$p ;; esac
  if [ -d "$p" ]; then cd "$p" 2>/dev/null && { echo d; pwd -P; echo $n; exit 0; }
  elif [ -e "$p" ]; then
    d=$(cd "$(dirname -- "$p")" 2>/dev/null && pwd -P) || continue
    echo f; printf '%s/%s\\n' "\${d%/}" "$(basename -- "$p")"; echo $n; exit 0
  fi
done
exit 3`;

// The ways the clicked text may name a file, each with the text it came from (for its line):
// the whole path when the terminal shows it wrapped over several rows (`longer`, from
// wrappedPaths()), then as clicked; each as it is and without a :line:column or #L12 suffix,
// and decoded if it is a file: URI.
function candidates(link, longer = []) {
  const out = [];
  const add = (path, from) => { if (path && !path.includes("\0") && !out.some(c => c.path === path)) out.push({ path, from }); };
  for (const text of longer) { add(text, text); add(text.replace(SUFFIX, ""), text); }
  add(link.path, null);
  const raw = String(link.raw ?? "").trim();
  if (/^file:\/\//i.test(raw)) {
    try { add(decodeURIComponent(raw.replace(/^file:\/\/[^/]*/i, "").replace(/#.*$/, "")), null); } catch {}
  } else {
    add(raw, null);
    add(raw.replace(SUFFIX, ""), null);
  }
  return out;
}

// A suffix naming a line: `:12`, `:12:3`, `:12-20`, `#L12`.
const SUFFIX = /(:\d+(-\d+)?(:\d+)?:?|#L\d+(-L?\d+)?)$/;
// What a path is made of, in terminal text: anything but blanks, quotes and brackets.
const PATH_CHAR = /[^\s"'`<>()[\]{}|,;]/;
// How many rows back the text clicked is looked for, and how many rows one path may span.
const LOOK_BACK = 512, MOST_ROWS = 4;

// The terminal's last rows as text, oldest first: { text, wrapped } (wrapped: the row goes on
// in the next one, a soft wrap). null without a view.
function readRows(terminal) {
  let first;
  try { first = terminalRows(terminal, 0, 1); } catch { return null; }
  if (!first) return null;
  const out = [], start = Math.max(0, first.total - LOOK_BACK);
  for (let from = start; from < first.total; from += 128) {
    const got = terminalRows(terminal, from, Math.min(128, first.total - from));
    if (!got) return null;
    for (const row of got.rows) out.push({ text: row.cells.map(c => c.text || " ").join(""), wrapped: Boolean(row.wrapped) });
  }
  return out;
}

// Herdr finds a link on one row: a path the terminal wrapped onto the next row reaches the
// handler cut short, as the part on the row clicked. The paths it may be part of, longest
// first: the text around each place the part is shown, followed through soft wraps (where
// the terminal says the row goes on), and through hard ones too (a program, such as an
// agent's conversation, that breaks long lines itself, often with an indent), where the path
// reaches the end of one row's text and goes on at the start of the next. The handler keeps
// the first that exists.
export function wrappedPaths(raw, rows) {
  const part = String(raw ?? "").trim();
  if (!part || !rows?.length || /\s/.test(part)) return [];
  const found = new Map();
  const add = (text) => { if (text.length > part.length && !found.has(text)) found.set(text, true); };
  for (let i = rows.length - 1; i >= 0 && found.size < 12; i--) {
    const text = rows[i].text;
    for (let at = text.indexOf(part); at >= 0; at = text.indexOf(part, at + 1)) {
      let s = at, e = at + part.length;
      while (s > 0 && PATH_CHAR.test(text[s - 1])) s--;
      while (e < text.length && PATH_CHAR.test(text[e])) e++;
      // The pieces before and after it, nearest first: [text, soft] (soft: the terminal says
      // the rows are one line).
      const left = [], right = [];
      for (let j = i, start = s; left.length < MOST_ROWS - 1 && j > 0; j--) {
        const prev = rows[j - 1], soft = prev.wrapped;
        // Only from the start of this row's text, and from the end of the one above.
        if (rows[j].text.slice(0, start).trim() !== "") break;
        if (soft && start !== 0) break;
        const k = prev.text.trimEnd().length;
        if (soft && k < prev.text.length) break;
        let b = k;
        while (b > 0 && PATH_CHAR.test(prev.text[b - 1])) b--;
        if (b === k) break;
        left.push([prev.text.slice(b, k), soft]);
        start = b;
      }
      for (let j = i, end = e; right.length < MOST_ROWS - 1 && j < rows.length - 1; j++) {
        const row = rows[j], next = rows[j + 1], soft = row.wrapped;
        // Only from the end of this row's text, and from the start of the next one's.
        if (row.text.slice(end).trim() !== "") break;
        if (soft && end < row.text.length) break;
        const a0 = soft ? 0 : next.text.length - next.text.trimStart().length;
        let z = a0;
        while (z < next.text.length && PATH_CHAR.test(next.text[z])) z++;
        if (z === a0) break;
        right.push([next.text.slice(a0, z), soft]);
        end = z;
      }
      // Soft pieces next to it are always taken; hard ones as far as each goes.
      const must = list => { let n = 0; while (n < list.length && list[n][1]) n++; return n; };
      const middle = text.slice(s, e);
      for (let k = must(left); k <= left.length; k++) {
        for (let m = must(right); m <= right.length; m++) {
          const joined = left.slice(0, k).reverse().map(([t]) => t).join("") + middle + right.slice(0, m).map(([t]) => t).join("");
          add(joined);
        }
      }
    }
  }
  return [...found.keys()].sort((x, y) => y.length - x.length);
}

// The 1-based line a path's suffix names, if any.
function lineOf(text) {
  const m = /(?::(\d+)(?:-\d+)?(?::\d+)?:?|#L(\d+)(?:-L?\d+)?)$/.exec(text);
  const n = Number(m?.[1] ?? m?.[2]);
  return n > 0 ? n : null;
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
  const on = source.machine ?? null;
  let longer = [];
  try { longer = wrappedPaths(link.raw, readRows(source.terminal)); } catch {}
  const paths = candidates(link, longer);
  if (!paths.length) return "pass";
  let kind, path, which;
  try {
    const r = await exec("sh", ["-c", RESOLVE, "file-transfer", source.cwd || "/", ...paths.map(c => c.path)], { on, timeout: 15000 });
    if (r.code !== 0) return "pass";
    [kind, path, which] = r.stdout.split("\n");
  } catch { return "pass"; }
  if (!path) return "pass";
  // The line: from the whole path when it was put together here, else as Herdr read it.
  const from = paths[Number(which) - 1]?.from;
  const line = from ? lineOf(from) : link.line ?? null;
  const dir = kind === "d";
  // A folder is shown only as part of the tree; elsewhere Herdr's opener has it.
  if (dir && !(source.cwd && path.startsWith(source.cwd.replace(/\/+$/, "") + "/"))) return "pass";
  setShared(OPEN, { id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, at: Date.now(), path, on, dir, line });
  reveal(source);
  return "handled";
}

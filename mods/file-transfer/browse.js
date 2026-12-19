// Browsing helpers: the folder shown when it is not the terminal's own (Up, Go to /, Show as Root),
// hidden files, and sizes.
//
// Adapted from Filer Pro (https://github.com/Srv-02/herdr-filerpro, lib/navigate.js, lib/hidden.js
// and lib/sizes.js), Copyright (c) 2026 Michael Mayer, MIT License: see NOTICE.

// ---- the folder shown -----------------------------------------------------
//
// The tree shows the focused terminal's folder unless that terminal has an override: `nav` is a
// Map<terminal key, { on, root }>. While it exists the tree stays on that root, also when the
// terminal changes folder (cd), until the person goes back to the terminal's folder. A change of
// machine ends it.

export function shownRoot(nav, pane, loc) {
  const o = pane ? nav.get(pane) : null;
  if (!o) return loc.cwd;
  if (o.on === (loc.on ?? null)) return o.root;
  nav.delete(pane);
  return loc.cwd;
}

export function setRoot(nav, pane, loc, root) {
  if (!pane || !loc?.cwd || !root) return false;
  if (root === loc.cwd) nav.delete(pane);
  else nav.set(pane, { on: loc.on ?? null, root });
  return true;
}

const DRIVE = /^[A-Za-z]:[\\/]?$/;

// The parent of an absolute root, or null at the top (/, a Windows drive root) and without a root.
export function upOf(root) {
  if (typeof root !== "string" || root === "" || DRIVE.test(root)) return null;
  const p = root.replace(/[\\/]+$/, "");
  if (p === "") return null;
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  if (i < 0) return null;
  if (i === 0) return "/";
  const parent = p.slice(0, i);
  return /^[A-Za-z]:$/.test(parent) ? `${parent}${p[i]}` : parent;
}

// Without trailing separators; / and a drive root (C:\) stay as they are.
const trim = (p) => (p.length > 1 && !DRIVE.test(p) ? p.replace(/[\\/]+$/, "") : p);
const SEP = /[\\/]$/;

// Where `inner` lies below `outer`: "" for the same folder, "a/b" below it, null when not inside.
function below(outer, inner) {
  const o = trim(outer), i = trim(inner);
  if (o === i) return "";
  const base = SEP.test(o) ? o : `${o}${o.includes("\\") && !o.includes("/") ? "\\" : "/"}`;
  return i.startsWith(base) ? i.slice(base.length).replace(/\\/g, "/") : null;
}

// The open folders (paths under `from`) as paths under `to`. Going up keeps everything below the
// old root and opens the old root with its parents, so the same rows stay in sight; going down
// keeps what lies inside the new root; an unrelated folder keeps nothing.
export function carryFolders(folders, from, to) {
  const up = below(to, from), down = up === null ? below(from, to) : null;
  let map;
  if (up !== null) map = (p) => (up && p ? `${up}/${p}` : up || p);
  else if (down !== null) map = (p) => (p.startsWith(`${down}/`) ? p.slice(down.length + 1) : null);
  else map = () => null;
  const parts = up ? up.split("/") : [];
  return new Set([...parts.map((_, n) => parts.slice(0, n + 1).join("/")), ...[...(folders ?? [])].map(map).filter(Boolean)]);
}

// The navigated root for the header: below the home folder as ~/…
export function headerPath(root, home) {
  if (!home || typeof root !== "string") return root;
  return root === home || root.startsWith(`${home}/`) || root.startsWith(`${home}\\`) ? `~${root.slice(home.length)}` : root;
}

// The text in at most max characters, cut at the front with … (from a folder boundary when the kept tail has one).
export function frontTruncate(text, max) {
  if (text.length <= max) return text;
  if (max < 2) return "…";
  const tail = text.slice(text.length - (max - 1)), slash = tail.indexOf("/");
  return `…${slash > 0 && slash < tail.length - 1 ? tail.slice(slash) : tail}`;
}

// ---- hidden files ---------------------------------------------------------

export const SYSTEM_FILES = Object.freeze({
  exact: Object.freeze([".DS_Store", ".Spotlight-V100", ".Trashes", ".fseventsd", ".TemporaryItems", ".DocumentRevisions-V100", ".apdisk", "Icon\r"]),
  prefixes: Object.freeze(["._"]),
  anyCase: Object.freeze(["Thumbs.db", "desktop.ini"]),
});

const EXACT = new Set(SYSTEM_FILES.exact), ANY_CASE = new Set(SYSTEM_FILES.anyCase.map((n) => n.toLowerCase()));

export function isSystemFile(name) {
  return EXACT.has(name) || SYSTEM_FILES.prefixes.some((p) => name.startsWith(p)) || ANY_CASE.has(name.toLowerCase());
}

// Hidden while hide_dotfiles is on: names that start with a dot, and the system's own files.
export const isHidden = (name, hide) => Boolean(hide) && (name.startsWith(".") || isSystemFile(name));

// ---- sizes ----------------------------------------------------------------
//
// Prints one line, exit code always 0: the summed size of all regular files under <path> (a file counts as itself),
// never following symlinks. `-1`: the path does not exist. `<bytes>`: a complete sum. `<bytes> partial`: find ended
// with an error (unreadable folder, a file that vanished), the sum is a lower bound. `<bytes> timeout`: a watchdog
// killed find (by its PID) after <seconds> (default 120), the number is not used. The watchdog is its own process, so
// find ends on the machine at the limit even when the caller is gone. find's status travels through fd 3, like cnt()
// in lib/archives.js, because the exit code of a pipeline is awk's. Every newline is written \\n for the template.
export const SIZE_SCRIPT = `p=$1 n=$2
case $p in -*) p=./$p ;; esac
case $n in ""|*[!0-9]*) n=120 ;; esac
if [ ! -e "$p" ] && [ ! -L "$p" ]; then echo -1; exit 0; fi
if stat -c%s / >/dev/null 2>&1; then f=-c%s; else f=-f%z; fi
r=$( { {
  find -H "$p" -type f -exec stat -L "$f" {} + 2>/dev/null &
  fp=$!
  ( trap 'kill "$sp" 2>/dev/null; exit 0' TERM
    sleep "$n" & sp=$!
    wait "$sp" && kill "$fp" 2>/dev/null ) >/dev/null 2>&1 3>&- &
  wp=$!
  wait "$fp"; rc=$?
  kill "$wp" 2>/dev/null
  echo "rc=$rc" >&3
} 2>/dev/null | awk '{ s += $1 } END { printf "n=%.0f\\n", s }'; } 3>&1 )
s=$(printf '%s\\n' "$r" | sed -n 's/^n=//p')
c=$(printf '%s\\n' "$r" | sed -n 's/^rc=//p')
case $s in ""|*[!0-9]*) s=0 ;; esac
case $c in ""|*[!0-9]*) c=1 ;; esac
if [ "$c" -eq 0 ]; then echo "$s"; elif [ "$c" -gt 128 ]; then echo "$s timeout"; else echo "$s partial"; fi`;

// stdout -> { bytes, incomplete, timedOut }, or null (missing path, anything unexpected)
export function parseSizeOutput(stdout) {
  const m = /^\s*(\d+)(?: (partial|timeout))?\s*$/.exec(String(stdout ?? ""));
  if (!m) return null;
  return { bytes: Number(m[1]), incomplete: m[2] === "partial", timedOut: m[2] === "timeout" };
}

const UNITS = ["B", "kB", "MB", "GB", "TB", "PB"];

export function formatBytes(n) {
  let v = Number.isFinite(n) && n > 0 ? n : 0;
  let i = 0;
  while (v >= 1000 && i < UNITS.length - 1) {
    v /= 1000;
    i++;
  }
  let r = i > 0 && v < 10 ? Math.round(v * 10) / 10 : Math.round(v);
  if (r >= 1000 && i < UNITS.length - 1) {
    // rounding carried into the next unit, e.g. 999.6 kB
    r = Math.round((r / 1000) * 10) / 10;
    i++;
  } else if (i > 0 && r >= 10 && r !== Math.round(r)) {
    r = Math.round(r);
  }
  const text = i > 0 && r < 10 ? r.toFixed(1) : String(r);
  return `${text} ${UNITS[i]}`;
}

// File Transfer: Herdr's Files panel with an editor inside it, and uploads and downloads.
//
// The tree is a lazy file browser for the focused pane's folder, here or on another machine.
// Each entry has its file type's icon; what its repository ignores is faded, and a folder with
// changes inside has a dot. Right-click an entry (menu.js) to add it to the agent's chat, upload
// into it, download it, open it in an app, rename it, duplicate it, delete it or make a new file
// or folder by it. Right-click the header or the room under the list for the folder shown.
// Drag an entry onto a folder to move it, or onto a terminal to paste its path there.
// Cmd-click (Ctrl-click off macOS) and Shift-click select several rows (selection.js), and so do
// Shift+↑/↓: a drag, the menu and the delete key then take all of them. Files dropped from the
// desktop are uploaded into the folder they land on.
//
// A click on a file opens it in the editor (editor.js), which takes the tree's place in the
// panel: tabs, unsaved drafts kept across restarts, find and replace, Markdown tools, previews of
// Markdown, images, PDF, Office files, CSV, SVG and HTML, and two sides. The header's arrow goes
// back to the tree, and the open files stay open.
//
// Files move between this computer and the folder's machine through transfer.sh, which sits next
// to this file: rsync over ssh, tar over ssh, or herdr-core itself. link.js sends Ctrl-clicked
// terminal paths here to be opened.
//
// The key commands (keys.js, which binds their default keys) go to the tree or the editor,
// whichever is shown: file-transfer.undo takes back the last move, rename or Trash;
// copy-path, copy-relative-path and delete act on the selected rows; the rest are the editor's.
//
// Derived from the `files` mod shipped with Herdr, and the `file-explorer` and `file-editor`
// mods of Herdr Power Tools. Apache-2.0: see NOTICE.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, agents, run, exec, hc, watchFolder, theme, settings, window, home, appHome, pickFiles, pickFolder, notify, props, shared, setShared, checking, nextCommand, openOverlay } from "herdr";
import Menu, { any } from "./menu.js";
import Naming from "./naming.js";
import Confirm, { askToDelete } from "./confirm.js";
import { toggle, range, ordered, prune, outermost, landing, plan, steps, undoOf, names } from "./selection.js";
import { fileIcon, folderIcon } from "./icons.js";
import * as ops from "./ops.js";
import * as keys from "./keys.js";
import { formatShortcut } from "./shortcut.js";
import { sh } from "./sh.js";
import { FileEditor, TabMenu } from "./editor.js";
import Permissions, { askPermissions, CHMOD, inside } from "./perms.js";
import Settings, { openSettings } from "./settings.js";
import { EXTRACT, archiveOf } from "./archives.js";
import { openIn } from "./editors.js";
import { prefs, setPrefs } from "./prefs.js";
import { shownRoot, setRoot, upOf, carryFolders, headerPath, frontTruncate, isHidden, SIZE_SCRIPT, parseSizeOutput, formatBytes } from "./browse.js";

// The folder this mod is installed as: mods/<MOD>/. Change it in keys.js if you rename the folder.
const MOD = keys.MOD;
const script = () => `${appHome()}/mods/${MOD}/transfer.sh`;
const icon = name => `mods/${MOD}/${name}.svg`;
// Transfers outlive a reload of this file and are shared by every copy of the mod.
const store = () => globalThis[Symbol.for("herdr-file-transfer.v1")] ??= { jobs: [], methods: new Map(), seq: 0 };
const base = path => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
// How many transfers the panel lists at once.
const SHOWN = 4;
// How long a finished transfer stays listed, in ms.
const LINGER = 8000;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// The shared value link.js writes when a path is Ctrl-clicked in a terminal.
const OPEN = "file-transfer.open";
const EXISTS = 'd=$1; shift; for n; do if [ -e "$d/$n" ] || [ -L "$d/$n" ]; then printf "%s\\n" "$n"; fi; done';
const CLEAR = "#00000000";
// How far the pointer goes from where it was pressed before the press is a drag, in window
// pixels: where Herdr's own drag begins too.
const DRAG_FROM = 2;
// The header's height with its border: under it, the pointer is over the list.
const HEAD = 43;
// How long the last change can be taken back.
const UNDO_FOR = 5 * 60000;
const NONE = new Set();

// Copies or moves (`$1`: copy or move) items into a folder (`$2`) on one machine. `$3` 1: what is
// there under the same name is replaced; 0: such items are skipped. Exit 4: a folder into itself.
const PLACE = `mode=$1 dest=$2 repl=$3; shift 3
for p; do
  case "$dest/" in "$p"/*) echo "A folder can't go into itself" >&2; exit 4 ;; esac
  t=$dest/\${p##*/}
  [ "$p" = "$t" ] && continue
  if [ -e "$t" ] || [ -L "$t" ]; then [ "$repl" = 1 ] || continue; rm -rf -- "$t" || exit 1; fi
  if [ "$mode" = move ]; then mv -- "$p" "$t" || exit 1; else cp -Rp -- "$p" "$t" || exit 1; fi
done`;
// Removes what was cut, once its copy is in place.
const REMOVE = 'rm -rf -- "$@"';
// The panel's own clipboard (Copy, Cut): { op: "copy" | "cut", on, paths (absolute), at }. In
// shared state, so the menu sees it too.
const CLIP = "file-transfer.clip";

// The names already taken in a folder, here (on: null) or on a machine.
async function existing(dir, names, on) {
  const r = await exec("sh", ["-c", EXISTS, "exists", dir, ...names], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot look into the destination folder");
  return r.stdout.split("\n").filter(Boolean);
}

// What a folder shows for the changes inside it: the one kind they all are, a conflict if there
// is one, else "M".
const mix = (a, b) => (!a || a === b ? b : a === "U" || b === "U" ? "U" : "M");
const markColor = (t, mark) => (mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked);

// What went wrong, as a toast's title.
function failed(r) {
  if (r.op === "clip") return "Couldn't copy it to the clipboard";
  if (r.op === "trash") return `Couldn't move it to the ${ops.trashName()}`;
  if (r.op === "copy") return "Couldn't duplicate it";
  if (r.op === "make") return `Couldn't create the ${r.dir ? "folder" : "file"}`;
  if (r.op === "restore") return "Couldn't put it back";
  if (r.op === "delete") return r.paths?.length > 1 ? "Couldn't delete them" : "Couldn't delete it";
  const what = ops.parent(r.from) === ops.parent(r.to) ? "rename" : "move";
  return r.undo ? `Couldn't undo the ${what}` : `Couldn't ${what} it`;
}

// The same for `k` of the `n` items of a batch (selection.js `steps()`), `r` one of those missed.
function failedMany(r, k, n) {
  const of = `${k} of ${n} items`;
  if (r.op === "trash") return `Couldn't move ${of} to the ${ops.trashName()}`;
  if (r.op === "restore") return `Couldn't put ${of} back`;
  return r.undo ? `Couldn't move ${of} back` : `Couldn't move ${of}`;
}

// The secondary modifier of a click: Cmd on macOS, Ctrl elsewhere (as GPUI's `secondary`).
const secondary = (m) => Boolean(window()?.platform === "macos" ? m?.platform : m?.control);

// The request that takes `r` back, once it has been done (`done`: what ops.perform said), or null.
function reverse(r, done) {
  if (r.undo) return null;
  if (r.op === "move") return { op: "move", root: r.root, on: r.on, from: r.to, to: r.from, undo: true };
  if (r.op === "trash" && done.trashed) return { op: "restore", root: r.root, on: r.on, trashed: done.trashed, to: r.from, undo: true };
  return null;
}

// The key of the undo command, as Herdr's own labels write it: said after a drop.
function undoKey() {
  const k = keys.keyOf("undo");
  return k ? formatShortcut(k, window()?.platform === "macos") : null;
}

// A mod pane (this one opened as a pane) is in no folder: while one has the focus, the panel goes
// on showing the folder of the terminal that had it before, in that tab. With nothing held (a
// reload of the mod empties `held`) it is the tab's first terminal's, else the space's first
// terminal's. The space's `folder` is the last resort: it is where the space was made.
const held = new Map();
function terminalFolder(space, tab) {
  const all = panes().filter(p => p.terminal && p.cwd), tabs = new Set((space?.tabs ?? []).map(t => t.id));
  return (all.find(p => p.tab === tab) ?? all.find(p => tabs.has(p.tab)))?.cwd ?? null;
}
function terminalLocation() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  if (pane?.mod && held.has(pane.tab)) return held.get(pane.tab);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  // `terminal`: whose folder it is, the key of a folder shown instead (Up, Show as Root).
  const terminal = pane && !pane.mod ? pane.pane : f?.terminal ? `terminal:${f.terminal}` : null;
  const at = { cwd: pane?.cwd || f?.cwd || terminalFolder(space, pane?.tab ?? f?.tab) || space?.folder, on, space: space?.id, terminal };
  if (pane && !pane.mod) held.set(pane.tab, at);
  return at;
}
// Folders shown instead of a terminal's own (Up, Go to /, Show as Root), by terminal: they outlive
// a reload of this file. browse.js says how.
const nav = globalThis[Symbol.for("file-transfer.nav.v1")] ??= new Map();
// Where the tree is: the terminal's folder (`home`), or the one shown instead of it (`cwd`).
function location() {
  const at = terminalLocation();
  const cwd = at.cwd ? shownRoot(nav, at.terminal, at) : at.cwd;
  return { ...at, cwd, home: at.cwd };
}
const PER_FOLDER = 500, TOTAL = 5000;

// A folder's entries: { name, dir, gitMarker, size } (size: bytes of a file, with `sizes`).
async function directory(path, on, sizes = false) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const script = `[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
      & { param($p)
        @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object {
          $dir = $_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))
          @{ name=$_.Name; dir=$dir; gitMarker=($dir -and (Test-Path -LiteralPath (Join-Path $_.FullName '.git'))); size=$(if ($dir) { $null } else { $_.Length }) }
        }) | ConvertTo-Json -Compress
      } '${path.replace(/['‘’‚‛]/g, "$&$&")}'`;
    const r = await exec("powershell", ["-NoProfile", "-Command", script], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  const script = `n=0
    if [ "$2" = 1 ]; then if stat -c%s / >/dev/null 2>&1; then sf=-c%s; else sf=-f%z; fi; fi
    for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do
      [ -e "$p" ] || [ -L "$p" ] || continue
      name=\${p##*/}
      [ "$name" = .git ] && continue
      kind=f
      if [ -d "$p" ]; then
        kind=d
        if [ -d "$p/.git" ] || [ -f "$p/.git" ]; then kind=g; fi
      fi
      s=
      if [ "$kind" = f ] && [ -n "$sf" ]; then s=$(stat -L "$sf" -- "$p" 2>/dev/null); fi
      printf "%s\\0%s\\0%s\\0" "$kind" "$name" "$s"
      n=$((n+1)); [ "$n" -gt 500 ] && break
    done
    test -d "$1"`;
  let r;
  try { r = await sh(["-c", script, "files", path, sizes ? "1" : "0"], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 2 < fields.length; i += 3) out.push({ name: fields[i + 1], dir: fields[i] !== "f", gitMarker: fields[i] === "g", size: fields[i + 2] === "" ? null : Number(fields[i + 2]) });
  return out;
}

async function gitRoot(cwd, on, atRoot = false) {
  const args = ["rev-parse", "--show-toplevel"];
  if (atRoot) args.push("--show-prefix");
  const r = await exec("git", args, { cwd, on }).catch(() => null);
  if (r?.code !== 0) return null;
  // Check for an empty prefix: a directory with a stray .git can resolve to its parent repo.
  const end = atRoot ? /\r?\n\r?\n$/ : /\r?\n$/;
  return end.test(r.stdout) ? r.stdout.replace(end, "") : null;
}

// One git scan of a repository at a time, shared by every copy of this panel. A scan that took
// long is reused for longer: a folder watch waits until `watchAt`, a poll until `pollAt`. While
// the window isn't active none starts, unless `allowInactive`. It lists what git ignores too
// (`--ignored=matching`), which Herdr's own scan (`herdr.repoStatus.v2`) doesn't.
const scans = globalThis[Symbol.for("file-transfer.repoStatus.v1")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would see it.
          // An ignored folder is listed alone ("!! node_modules/"), not file by file.
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all", "--ignored=matching"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function gitMarks(status, root, checkout = root) {
  const marks = {}, changed = {}, ignored = new Set();
  let marked = 0, rootMark;
  if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean)) {
    const xy = entry.slice(0, 2), relative = entry.slice(3), path = ops.under(root, relative);
    if (xy === "!!") { if (ignored.size < TOTAL) ignored.add(path.replace(/\/$/, "")); }
    else if (marked++ < TOTAL) {
      const mark = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
      marks[path] = { mark, path: relative, group: xy[1] === " " ? "staged" : "unstaged" };
      rootMark = mix(rootMark, mark);
      for (let dir = ops.parent(path); dir.length > root.length; dir = ops.parent(dir)) changed[dir] = mix(changed[dir], mark);
    }
  }
  return { root, checkout, marks, changed, ignored, rootMark };
}

const EMPTY_GIT = gitMarks(null);

export default class FileTransfer extends View {
  init(_props, cx) {
    // Opened by itself as a popup or a dialog: the menu, the name prompt, the delete question,
    // a tab's menu.
    const p = props();
    const Other = p?.menu ? Menu : p?.naming ? Naming : p?.confirm ? Confirm : p?.tabMenu ? TabMenu : p?.perms ? Permissions : p?.settings ? Settings : null;
    if (Other) {
      this.other = new Other();
      this.other.init(cx);
      return;
    }
    if (p?.viewer) return this.initViewer(cx, p.viewer);
    this.initTree(cx);
    this.ask = null; // the question above the transfers: replace what is there?
    this.width = 368;
    // The editor, drawn in the tree's place while `editing`.
    this.editing = false;
    this.editor = new FileEditor();
    this.editor.init(this, cx);
    this.adoptDrafts(cx);
    this.refresh(cx);
    // Background work: not in a check, which would leave the timers and the loop stranded.
    if (checking()) return;
    keys.bind(cx);
    cx.timer.every(500, cx => { this.refreshIfDue(cx); this.lower?.refreshIfDue(cx); });
    cx.timer.every(1000, cx => this.poll(cx));
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        this.command(command, cx);
        cx.notify();
      }
    });
  }

  // A file in a Herdr tab of its own (Full Tab): only the editor, as large as the window, opened
  // with props { viewer: { path, on, preview } }. Its last file closed, the tab goes.
  initViewer(cx, v) {
    this.viewer = v;
    this.tab = focused()?.tab ?? null;
    this.handle = cx.focus_handle();
    this.editing = true;
    this.width = 900;
    this.ask = null;
    this.editor = new FileEditor();
    this.editor.init(this, cx);
    if (!this.editor.docs.some(d => d.path === v.path && (d.on ?? null) === (v.on ?? null)))
      this.editor.open({ path: v.path, on: v.on ?? null, preview: v.preview === true }, cx);
    if (checking()) return;
    keys.bind(cx);
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        this.editor.command(command, cx);
        cx.notify();
      }
    });
  }

  // Opens a file in a tab of its own (the viewer above), `preview`: rendered.
  fullTab(path, on, preview) {
    run("tab.new", { name: ops.base(path), mod: MOD, props: { viewer: { path, on: on ?? null, preview } } });
  }

  // The tree's own state. The panel's tree follows the terminal; the one of this computer under
  // it (`lower`, the same class) is fixed to a folder here: `local` { root, start }, and `host`,
  // the panel, whose editor, transfers and questions it uses.
  initTree(cx, host = null, local = null) {
    this.host = host;
    this.local = local;
    if (host) {
      this.editor = host.editor;
      Object.defineProperty(this, "ask", { get: () => host.ask, set: v => { host.ask = v; } });
      Object.defineProperty(this, "width", { get: () => host.width });
    }
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.tree = [];
    this.cursor = null;
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set();
    this.git = EMPTY_GIT;
    this.nestedGit = new Map(); // status for expanded checkouts, by their tree path
    this.inIgnored = false; // the folder shown is itself inside an ignored one
    this.top = null; // the repo's top folder, null outside a repo
    // The entry pressed: { path, name, dir, x, y } (where, in the window). Once the pointer has
    // left that spot it is `moving`; `out`: the pointer is outside the panel now (follow()).
    this.drag = null;
    this.over = null; // where it would land: { dir } (a folder's path, "" for the top), null: nowhere
    this.last = null; // the request that takes back the last move, rename or Trash, or null
    this.lastAt = 0; // when it was done
    this.turn = 0; // counts the changes begun, so that one ending late doesn't speak for the last
    // The rows selected with Cmd/Ctrl-click, Shift-click or Shift+↑/↓ (paths, as `this.tree`),
    // and where a range begins. Empty: the keyboard's row (`cursor`) is the one acted on.
    this.selection = new Set();
    this.anchor = null;
    this.selecting = false; // Select Files: a checkbox on every row, and a click selects
    this.sizes = new Map(); // Calculate Size: `${on}\n${path}` -> { state, bytes?, incomplete? }
  }

  // Where this tree is: { cwd (the folder shown), on, home (the folder Back goes to), terminal }.
  loc() {
    if (!this.local) return location();
    return { cwd: this.local.root, on: null, home: this.local.start, space: null, terminal: null };
  }
  locKey() { return JSON.stringify(this.loc()); }

  // The panel (for the lower tree, its host).
  get panel() { return this.host ?? this; }

  // Versions before the editor kept unsaved text in memory only (`store().drafts`, JSON
  // [machine, path] -> { text, original }). What is still there opens in the editor, unsaved,
  // where it is kept from now on.
  adoptDrafts(cx) {
    const drafts = store().drafts;
    if (!(drafts instanceof Map) || !drafts.size) return;
    for (const [key, draft] of drafts) {
      try {
        const [on, path] = JSON.parse(key);
        if (typeof path === "string" && typeof draft?.text === "string" && !this.editor.unsaved(path, on))
          this.editor.load({ path, on: on ?? null, draft: draft.text, base: draft.original ?? null, pinned: false }, cx, false);
      } catch {}
    }
    drafts.clear();
    this.editor.store();
  }

  // The panel is going (or the app): the editor keeps what was typed for the next time.
  async close() {
    if (this.editor) await this.editor.close();
  }

  // A key command (keys.js, or keys.json's section mod:file-transfer).
  command(name, cx) {
    // The tree's commands go to the tree with the keyboard.
    const tree = this.lower?.handle.is_focused() ? this.lower : this;
    if (name === "undo") return tree.undo(cx);
    if (name === "files") return this.showTree(cx);
    if (name === "settings") return openSettings();
    if (name === "copy-path" || name === "copy-relative-path") {
      if (!this.editing) return tree.copySelected(cx, name === "copy-relative-path");
    }
    if (name === "delete") return this.editing ? undefined : tree.removeSelected(cx);
    if (name === "focus") return this.editing ? this.editor.focus() : this.handle.focus();
    if (!this.editing) {
      // From the tree, the editor's commands that make sense without a file shown go to it.
      if (name === "reveal") return;
      if (!this.editor.docs.length) return;
      if (!["close", "close-all", "save"].includes(name)) return;
    }
    this.editor.command(name, cx);
  }

  // ---- what the editor asks of the panel (editor.js `host`) ----------------

  editorShown() { this.editing = true; }

  editorClosed() {
    if (this.viewer) { if (this.tab) run("tab.close", { id: this.tab, confirmed: true }); return; }
    this.editing = false;
    this.handle?.focus();
  }

  // Back to the tree; the files stay open.
  showTree(cx) {
    this.editing = false;
    this.handle.focus();
    cx?.notify();
  }

  // Back to the editor, at the file it showed.
  showEditor(cx) {
    if (!this.editor.docs.length) return;
    this.editing = true;
    this.editor.focus();
    cx?.notify();
  }

  // A path as the agents beside the tree read it: under the folder shown, or null.
  relative(path, on) {
    const root = this.root?.replace(/\/+$/, "");
    if (!root || (on ?? null) !== (this.on ?? null) || !path.startsWith(root + "/")) return null;
    return path.slice(root.length + 1);
  }

  // A tab's menu asked for one of the panel's own actions on its file.
  fileAction(name, path, on, cx) {
    if (name === "add-to-chat") this.addToChat([path], on, cx);
    else if (name === "download") this.download([path], on, cx);
    else if (name === "reveal") this.reveal(path, on, cx);
  }

  // ---- transfers ----------------------------------------------------------

  // How files reach a machine: { method, remote, gzip } for transfer.sh. The
  // probe also says whether both sides have gzip, so it runs for a forced
  // method too; its answer is kept for ten minutes either way.
  async method(on) {
    if (!on) return { method: "local", remote: "-", gzip: false };
    const s = store(), forced = props()?.method;
    if (forced === "hc") return { method: "hc", remote: on, gzip: false };
    let found = s.methods.get(on);
    if (!found || Date.now() - found.at >= 600000 || found.gzip === undefined) {
      let target = null;
      try {
        const r = await hc(["machine", "ls", "--json"]);
        const machine = JSON.parse(r.stdout).machines?.find(m => m.name === on);
        if (machine && !machine.via && typeof machine.target === "string") target = machine.target;
      } catch {}
      let method = "hc", gzip = false;
      if (target) {
        const r = await exec("sh", [script(), "probe", target], { timeout: 45000 });
        const [m, gz] = r.stdout.trim().split(/\s+/);
        if (["rsync", "ssh"].includes(m)) { method = m; gzip = gz === "gz"; }
      }
      found = { method, target, gzip, at: Date.now() };
      s.methods.set(on, found);
    }
    let method = found.method;
    if (["rsync", "ssh", "hc"].includes(forced)) method = forced;
    if (!found.target) method = "hc";
    return { method, remote: method === "hc" ? on : found.target, gzip: found.gzip };
  }

  // HFT_STREAMS for transfer.sh: the `streams` prop, 1 to 16, default 4.
  streams() {
    const n = Math.floor(Number(props()?.streams));
    return Number.isFinite(n) && n >= 1 ? Math.min(16, n) : 4;
  }

  problem(job, error, cx) {
    const s = store();
    s.jobs.unshift({ id: `${Date.now()}-${++s.seq}`, ...job, state: "failed", percent: null, message: String(error?.message ?? error).slice(0, 300) });
    cx.notify();
  }

  // Local paths into a folder of the shown tree ("" is its root).
  upload(paths, folder, cx) {
    const context = this.context;
    if (!this.canTransfer() || !context?.cwd || !paths?.length) return;
    const dest = folder ? ops.under(context.cwd, folder) : context.cwd, on = context.on;
    const names = paths.map(base), where = folder || base(context.cwd) || "/";
    const label = names.length === 1 ? names[0] : `${names.length} items`;
    const job = { dir: "up", on, dest, srcs: paths, label, where };
    this.ask = null;
    cx.spawn(async cx => {
      try {
        if (new Set(names).size !== names.length) throw new Error("Two of the picked items have the same name");
        const taken = await existing(dest, names, on);
        if (taken.length) this.ask = { kind: "replace", job, text: `${taken.length === 1 ? `"${taken[0]}" is` : `${taken.length} items are`} already in ${where}. Replace?` };
        else this.start(job, cx);
      } catch (e) { this.problem(job, e, cx); }
      finally { cx.notify(); }
    });
  }

  // Absolute paths on `on` into a folder picked here.
  download(srcs, on, cx) {
    if (!this.canTransfer() || !srcs?.length) return;
    const names = srcs.map(p => base(p) || "/");
    const label = names.length === 1 ? names[0] : `${names.length} items`;
    this.ask = null;
    cx.spawn(async cx => {
      let job = { dir: "down", on: on ?? null, srcs, label, where: "" };
      try {
        if (new Set(names).size !== names.length) throw new Error("Two of the chosen items have the same name");
        const dest = await pickFolder({ prompt: "Download here" });
        if (!dest) return;
        job = { ...job, dest, where: dest };
        const taken = await existing(dest, names, null);
        if (taken.length) this.ask = { kind: "replace", job, text: `${taken.length === 1 ? `"${taken[0]}" is` : `${taken.length} items are`} already in ${base(dest) || dest}. Replace?` };
        else this.start(job, cx);
      } catch (e) { this.problem(job, e, cx); }
      finally { cx.notify(); }
    });
  }

  // Asks the system's picker for files or a folder to upload into `folder` of the tree. A request
  // is taken while the panel draws: the picker opens once that is over.
  pick(kind, folder, cx) {
    this.ask = null;
    cx.spawn(async cx => {
      await cx.sleep(0);
      try {
        const picked = kind === "folder" ? await pickFolder({ prompt: "Upload" }) : await pickFiles({ prompt: "Upload", multiple: true });
        const paths = typeof picked === "string" ? [picked] : picked;
        if (paths?.length) this.upload(paths, folder, cx);
      } catch (e) { this.problem({ dir: "up", label: "Upload", where: "" }, e, cx); }
    });
    cx.notify();
  }

  start(spec, cx) {
    const s = store(), id = `${Date.now()}-${++s.seq}`;
    const job = { id, ...spec, state: "starting", percent: null, message: "", dirOf: `${home()}/.cache/herdr-file-transfer/jobs/${id}` };
    s.jobs.unshift(job);
    while (s.jobs.length > 20) {
      const old = s.jobs.findLastIndex(j => j.state !== "starting" && j.state !== "running");
      if (old < 0) break;
      s.jobs.splice(old, 1);
    }
    cx.spawn(async cx => {
      try {
        const { method, remote, gzip } = await this.method(spec.on);
        job.method = method;
        const env = [`HFT_STREAMS=${this.streams()}`, `HFT_GZIP=${gzip ? 1 : 0}`];
        const r = await exec("env", [...env, "sh", script(), "start", job.dirOf, method, spec.dir, remote, spec.dest, ...spec.srcs]);
        if (r.code !== 0) throw new Error(r.stderr || "Cannot start the transfer");
        job.state = "running";
      } catch (e) { job.state = "failed"; job.message = String(e?.message ?? e).slice(0, 300); }
      finally { cx.notify(); }
    });
    cx.notify();
  }

  poll(cx) {
    const jobs = store().jobs, now = Date.now();
    // Finished and cancelled transfers leave by themselves; failed ones stay until dismissed.
    const stale = jobs.filter(j => (j.state === "done" || j.state === "cancelled") && now - j.endedAt > LINGER);
    for (const job of stale) jobs.splice(jobs.indexOf(job), 1);
    if (stale.length) cx.notify();
    const active = jobs.filter(j => j.state === "running" && !j.busy);
    if (!active.length) return;
    for (const job of active) job.busy = true;
    cx.spawn(async cx => {
      for (const job of active) {
        try {
          const r = await exec("sh", [script(), "status", job.dirOf]);
          const lines = r.stdout.split("\n").filter(Boolean), rc = (lines.shift() ?? "").slice(3);
          const percent = [...lines.join("\n").matchAll(/(\d{1,3})%/g)].pop();
          if (percent) job.percent = Math.min(100, Number(percent[1]));
          if (rc && rc !== "running") this.finish(job, rc, lines, cx);
        } catch {} finally { job.busy = false; }
      }
      cx.notify();
    });
  }

  finish(job, rc, lines, cx) {
    const up = job.dir === "up";
    job.endedAt = Date.now();
    if (rc === "0") {
      job.state = "done"; job.percent = 100;
      notify({ title: `${up ? "Uploaded" : "Downloaded"} ${job.label}`, body: `to ${job.where}`, level: "success", timeout: 5000 });
    } else if (job.cancelled) {
      job.state = "cancelled";
    } else {
      const errors = lines.filter(l => !/\d%/.test(l)).map(l => l.trim());
      job.state = "failed";
      job.message = (errors.slice(0, 2).join(" · ") || (rc === "dead" ? "The transfer stopped unexpectedly" : `The transfer failed (exit code ${rc})`)).slice(0, 300);
      notify({ title: `${up ? "Upload" : "Download"} failed: ${job.label}`, body: job.message, level: "error" });
    }
    if (job.state !== "failed") exec("sh", [script(), "clean", job.dirOf]).catch(() => {});
    // An upload changed the tree; a machine's folder has no watch to say so.
    if (this.context) this.refreshAll(cx);
    // What was to follow (the second half of a copy between two machines, removing what was cut).
    if (rc === "0" && typeof job.then === "function") job.then(cx);
    else if (rc !== "0" && typeof job.failed === "function") job.failed(cx);
  }

  cancel(job, cx) {
    job.cancelled = true;
    exec("sh", [script(), "cancel", job.dirOf]).catch(() => {});
    cx.notify();
  }

  dismiss(job, cx) {
    const jobs = store().jobs, at = jobs.indexOf(job);
    if (at >= 0) jobs.splice(at, 1);
    if (job.dirOf) exec("sh", [script(), "clean", job.dirOf]).catch(() => {});
    cx.notify();
  }

  // transfer.sh needs sh, tar and friends on this computer.
  canTransfer() { return window()?.platform !== "windows"; }

  // ---- copy and move between folders, trees and machines -------------------

  // Copies (or with `cut`, moves) `srcs` (absolute, on `srcOn`) into the folder `dest` (absolute,
  // on `destOn`): on one machine with cp or mv; between this computer and a machine as an upload
  // or a download; between two machines through this computer (a download into a folder of its
  // own, then an upload from there). What is cut goes only once the copy is in place. Names
  // already at the destination are asked about first: Replace or Skip Those.
  transfer(srcs, srcOn, dest, destOn, cx, { cut = false } = {}) {
    srcOn = srcOn ?? null; destOn = destOn ?? null;
    if (!srcs?.length || !dest) return;
    if (srcOn !== destOn && !this.canTransfer()) return notify({ title: "Transfers need macOS or Linux here", level: "warning" });
    const names = srcs.map(p => ops.base(p)), where = ops.base(dest) || dest;
    if (new Set(names).size !== names.length) return notify({ title: "Two of the items have the same name", body: "Copy them in two goes", level: "error" });
    // Copied into the folder it is in: a duplicate, named as Finder names it.
    if (!cut && srcOn === destOn && srcs.every(p => ops.parent(p) === dest.replace(/\/+$/, ""))) {
      cx.spawn(async cx => {
        for (const name of names) {
          const r = await ops.perform({ op: "copy", root: dest, on: destOn, from: name, dir: false });
          if (r.error) notify({ title: `Couldn't duplicate “${name}”`, body: r.error, level: "error" });
        }
        this.refreshAll(cx);
        cx.notify();
      });
      return;
    }
    const go = (mode, cx) => {
      const keep = mode === "skip" ? srcs.filter((_, i) => !this.taken?.has(names[i])) : srcs;
      if (!keep.length) return;
      const label = keep.length === 1 ? ops.base(keep[0]) : `${keep.length} items`;
      const removeCut = cx => cut && exec("sh", ["-c", REMOVE, "file-transfer", ...keep], { on: srcOn, timeout: 600000 })
        .then(r => { if (r.code !== 0) notify({ title: `Couldn't remove what was cut`, body: r.stderr.trim(), level: "error" }); this.refreshAll(cx); cx.notify(); });
      if (srcOn === destOn) {
        cx.spawn(async cx => {
          const r = await exec("sh", ["-c", PLACE, "file-transfer", cut ? "move" : "copy", dest, mode === "replace" ? "1" : "0", ...keep], { on: destOn, timeout: 600000 }).catch(e => ({ code: 1, stderr: String(e) }));
          if (r.code !== 0) notify({ title: cut ? "Couldn't move it" : "Couldn't copy it", body: r.stderr.trim() || `Exit code ${r.code}`, level: "error" });
          else notify({ title: `${cut ? "Moved" : "Copied"} ${label}`, body: `to ${where}` });
          if (r.code === 0 && cut) this.editor.moved(keep.map(p => ({ from: p, to: `${dest.replace(/\/+$/, "")}/${ops.base(p)}` })), srcOn, cx);
          this.refreshAll(cx);
          cx.notify();
        });
      } else if (srcOn === null) {
        this.start({ dir: "up", on: destOn, dest, srcs: keep, label, where, then: removeCut }, cx);
      } else if (destOn === null) {
        this.start({ dir: "down", on: srcOn, dest, srcs: keep, label, where, then: removeCut }, cx);
      } else {
        // Machine to machine: through a folder of this computer's, removed after.
        const relay = `${home()}/.cache/herdr-file-transfer/relay/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        const drop = () => exec("rm", ["-rf", "--", relay]).catch(() => {});
        cx.spawn(async cx => {
          await exec("mkdir", ["-p", relay]);
          this.start({
            dir: "down", on: srcOn, dest: relay, srcs: keep, label, where: `${where} (through this computer)`, failed: drop,
            then: cx => this.start({ dir: "up", on: destOn, dest, srcs: keep.map(p => `${relay}/${ops.base(p)}`), label, where, failed: drop, then: cx => { drop(); removeCut(cx); } }, cx),
          }, cx);
        });
      }
    };
    cx.spawn(async cx => {
      try {
        const taken = await existing(dest, names, destOn);
        this.taken = new Set(taken);
        if (!taken.length) return go("replace", cx);
        this.ask = { kind: "conflict", choose: go,
          text: `${taken.length === 1 ? `“${taken[0]}” is` : `${taken.length} of the items are`} already in ${where}. Replace, or skip ${taken.length === 1 ? "it" : "those"}?` };
      } catch (e) { notify({ title: "Couldn't look into the destination", body: String(e?.message ?? e), level: "error" }); }
      cx.notify();
    });
  }

  // Copy and Cut: onto the panel's own clipboard, for Paste in any folder of either tree.
  setClip(op, on, paths) {
    setShared(CLIP, { op, on: on ?? null, paths, at: Date.now() });
    notify({ title: `${op === "cut" ? "Cut" : "Copied"} ${paths.length === 1 ? `“${ops.base(paths[0])}”` : `${paths.length} items`}`, body: "Paste them in a folder of either tree" });
  }

  // Paste: what Copy or Cut took, into the folder `dest` (absolute) on `on`.
  pasteClip(dest, on, cx) {
    const c = shared(CLIP);
    if (!c?.paths?.length) return notify({ title: "Nothing to paste", body: "Copy or Cut something first" });
    this.transfer(c.paths, c.on, dest, on, cx, { cut: c.op === "cut" });
    if (c.op === "cut") setShared(CLIP, null);
  }

  // ---- the agent's chat ----------------------------------------------------

  // Types "@path " for each path (absolute, on `on`) into the chat of the current tab: the agent
  // focused last there, else the focused terminal. A path under the folder shown is written from
  // there, as the agents beside the tree read it. Herdr has no way to type text into a terminal,
  // so it goes through the clipboard, which is put back after.
  addToChat(paths, on, cx) {
    const f = focused(), here = agents().filter(a => a.tab === f?.tab);
    const agent = here.find(a => a.address === f?.terminal) ?? here.find(a => a.focused) ?? [...here].sort((a, b) => b.seq - a.seq)[0];
    const terminal = agent?.address ?? f?.terminal;
    if (!terminal) { notify({ title: "No chat to add to", body: "Open an agent or a terminal in this tab first.", level: "warning" }); return; }
    const text = paths.map(path => {
      const rel = this.relative(path, on) ?? (path === this.root?.replace(/\/+$/, "") && (on ?? null) === (this.on ?? null) ? "." : path);
      return `@${/\s/.test(rel) ? `"${rel}"` : rel} `;
    }).join("");
    const before = cx.read_from_clipboard();
    try {
      run("pane.focus", { terminal });
      cx.write_to_clipboard(text);
      run("terminal.paste");
    } catch (e) {
      notify({ title: "Could not add to the chat", body: String(e?.message ?? e).slice(0, 300), level: "error" });
    }
    cx.timer.after(500, cx => { if (before !== undefined && cx.read_from_clipboard() === text) cx.write_to_clipboard(before); });
  }

  // ---- the tree -----------------------------------------------------------

  // Refreshes when it is time to: the window came back to the front after something changed,
  // the folder changed and the last scan's wait is over, or the poll is due. Never while the
  // window isn't active, or while a load runs.
  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    // A machine's folder is not looked at again on a timer unless the setting says so: nothing
    // runs there while the person only looks. Refresh, the panel's own changes and coming back to
    // the window read it again.
    const poll = now >= context.pollAt && (!context.on || prefs().poll_machines);
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || poll) this.refresh(cx);
  }

  // Watches the folder shown (here only), for as long as it is shown.
  watchRoot(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    // Not / or a folder above the home folder (Up can get there): a watch of it would wake for
    // every change on the disk. Such a folder is polled.
    const h = home()?.replace(/\/+$/, ""), r = root.replace(/\/+$/, "");
    if (!r || (h && (h === r || h.startsWith(r + "/")) && r !== h)) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          // A cancelled watch answers with nothing.
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && this.locKey() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const cwd = path ? ops.under(root, path) : root;
    const sizes = prefs().show_sizes;
    const entries = await directory(cwd, on, sizes);
    if (!path) this.listedSizes = sizes;
    for (const entry of entries) {
      if (!entry.gitMarker) continue;
      if (!this.current(context) || (path && !this.folders.has(path))) return;
      entry.repo = await gitRoot(ops.under(cwd, entry.name), on, true);
    }
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  entry(path) {
    const name = ops.base(path);
    return this.entries.get(ops.parent(path))?.find(entry => entry.name === name);
  }

  // `force`: this panel just changed a file. The scan is then made after the change, also while
  // the window isn't active.
  refresh(cx, force = false) {
    const { cwd, on } = this.loc(), next = this.locKey();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders });
        // At most 64 folders can have a watch waiting: the one no longer shown lets go.
        this.context.watch?.pending?.cancel();
      }
      this.cursor = this.scrollTo = null;
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.git = EMPTY_GIT; this.nestedGit = new Map(); this.error = null; this.limited = false;
      this.inIgnored = false; this.top = null; this.drag = null; this.over = null;
      // What undo takes back, and what was selected, are of the folder that was shown.
      this.last = null;
      this.selection = new Set(); this.anchor = null;
      this.loading = false; this.again = false;
      this.sizes = new Map();
      if (this.ask?.kind !== "replace") this.ask = null;
      // A Ctrl-click also moves the focus: the folder it asked for is revealed once shown.
      if (this.want && Date.now() < this.want.until) this.applyWant(cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    // A change that lands while a load runs is read by one more load, forced if any of the asks was.
    if (this.loading) { this.again = this.again === "force" || force ? "force" : true; return; }
    if (force || (context.catchUp && !context.dirtyAt)) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: force || visiting || context.catchUp,
      allowInactive: force || visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    // The scan, the watch and the git calls run for real: not in a check.
    if (checking()) return;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watchRoot(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          // Moved or deleted since the load began: there is nothing to list.
          if (path && !this.folders.has(path)) continue;
          await this.loadFolder(path, context).catch(e => { if (!path) throw e; this.folders.delete(path); });
        }
        const root = await gitRoot(cwd, on);
        if (!this.current(context)) return;
        const repos = new Map();
        if (root) repos.set("", root);
        for (const path of this.folders) {
          const repo = this.entry(path)?.repo;
          if (repo) repos.set(path, repo);
        }
        const nestedGit = new Map();
        let git = EMPTY_GIT, watchAt = Infinity, pollAt = Infinity, deferredWatchAt = Infinity;
        let covered = dirtyAtListing;
        for (const [path, repo] of repos) {
          const scan = await repoStatus(repo, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started } = scan;
          context.lastStatus = started;
          pollAt = Math.min(pollAt, scan.pollAt);
          watchAt = Math.min(watchAt, scan.watchAt);
          covered = Math.min(covered, started);
          if (dirtyAtListing > started) deferredWatchAt = Math.min(deferredWatchAt, scan.watchAt);
          // The scan reused began before what had to be seen: one more, at the next tick.
          if (request.urgent && request.after > started) context.catchUp = true;
          if (path) nestedGit.set(path, gitMarks(status, ops.under(cwd, path), repo));
          else git = gitMarks(status, root);
        }
        // Retry a watch that reused an older scan when that repository's cooldown ends.
        context.watchAt = Number.isFinite(deferredWatchAt) ? deferredWatchAt : Number.isFinite(watchAt) ? watchAt : Date.now();
        context.pollAt = Number.isFinite(pollAt) ? pollAt : Date.now() + 10000;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.git = git; this.nestedGit = nestedGit; this.top = root; this.error = null;
        this.inIgnored = [...git.ignored].some(path => ops.within(cwd, path));
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) {
          this.loading = false;
          if (this.again) { const forced = this.again === "force"; this.again = false; this.refresh(cx, forced); }
        }
        cx.notify();
      }
    });
  }

  // The other tree shown in the panel, as the menu names it: { label, local }, or null.
  otherTree() {
    const other = this.local ? this.host : this.lower;
    if (!other?.root) return null;
    if (this.local) return { label: other.on ? `Upload to ${other.on}` : `Copy to ${ops.base(other.root) || "/"}`, local: false };
    return { label: this.on ? "Download to This Computer" : `Copy to ${ops.base(other.root) || "/"}`, local: true };
  }

  // The menu is this mod again, as a popup (menu.js). No entry means the folder shown.
  menu(entry) {
    if (!this.root) return;
    const project = this.top ?? this.root;
    const m = {
      root: this.root, on: this.on, path: entry?.path ?? null, dir: Boolean(entry?.dir),
      project, repo: this.top, tab: focused()?.tab ?? null, diff: entry?.diff ?? null, history: entry?.history ?? null,
      transfer: this.canTransfer(),
      // The other tree, for Download to This Computer and Upload to <machine>.
      other: this.otherTree(),
      selecting: this.selecting,
      // Several selected: all of them (Copy Path), and the outermost (the Trash, Copy).
      ...(entry?.paths ? { paths: entry.paths, selection: entry.selection } : {}),
    };
    // A popup is as tall as its items; height is only the most.
    if (any(m)) openOverlay({ mod: MOD, kind: "popup", width: 236, height: 620, props: { menu: m } });
  }

  // Runs what the menu, a dialog, a drop or a key asked for (ops.js), then shows what became of
  // it. A request for several items is run one item at a time (selection.js `steps()`), and undo
  // takes all of it back at once.
  act(r, cx) {
    // The panel's own: transfers, and the chat. Only for the folder shown, which they name.
    if (r.op === "upload" || r.op === "download" || r.op === "chat" || r.op === "add" || r.op === "pick") {
      if (r.root !== this.root || (r.on ?? null) !== (this.on ?? null)) return notify({ title: "The folder shown has changed", body: "Try again from the tree", level: "warning" });
      if (r.op === "upload") return this.pick(r.kind === "folder" ? "folder" : "files", r.to ?? "", cx);
      if (r.op === "pick") return this.pick("files", r.to ?? "", cx);
      if (r.op === "add") return this.upload(r.sources ?? [], r.to ?? "", cx);
      const abs = (r.paths ?? []).map(p => p ? ops.under(r.root, p) : r.root.replace(/\/+$/, "") || "/");
      if (r.op === "download") return this.download(abs, r.on, cx);
      return this.addToChat(abs, r.on, cx);
    }
    // Between the trees, and the panel's own clipboard.
    const abs = p => p ? ops.under(r.root, p) : r.root.replace(/\/+$/, "") || "/";
    if (r.op === "send") {
      const other = this.local ? this.host : this.lower;
      if (other?.root) this.panel.transfer((r.paths ?? []).map(abs), r.on, other.root, other.on, cx);
      return;
    }
    if (r.op === "copy-clip" || r.op === "cut-clip") return this.panel.setClip(r.op === "cut-clip" ? "cut" : "copy", r.on, (r.paths ?? []).map(abs));
    if (r.op === "paste-clip") return this.panel.pasteClip(abs(r.to ?? ""), r.on, cx);
    if (r.op === "select") { this.selecting = !this.selecting; if (!this.selecting) this.selection = new Set(); return cx.notify(); }
    if (r.op === "extract") return this.extract(abs(r.path), r.on ?? null, r.into, cx);
    if (r.op === "chmod") return this.chmod(abs(r.path), r.on ?? null, r.mode, r.recursive, cx);
    if (r.op === "perms") return askPermissions(r.root, r.on ?? null, r.path, r.dir);
    if (r.op === "editor") return this.panel.openInEditor(r.id, abs(r.path), r.on ?? null, cx);
    if (r.op === "terminal-edit") return this.panel.editInTerminal(abs(r.path), r.on ?? null);
    if (r.op === "root") return this.goTo(r.path ? ops.under(r.root, r.path) : r.root, cx);
    if (r.op === "size") return this.calcSize(r.path ? ops.under(r.root, r.path) : r.root, r.on ?? null, cx);
    if (r.op === "paste") return this.bring(r, cx);
    // These change no file: the tree, and what undo takes back, stay as they are.
    const quiet = r.op === "open" || r.op === "clip";
    // One change at a time: one begun while another runs could act on a name the first is
    // about to change, and the editor would hear of the two out of order.
    if (!quiet && this.changing) return notify({ title: "Still busy", body: "Wait for the last change in Files to finish" });
    // While a change runs there is nothing to take back: not the one before it either, which
    // is no longer the last. If it fails, and nothing else began meanwhile, that one is again.
    const before = this.last, turn = quiet ? this.turn : ++this.turn;
    if (!quiet) { this.last = null; this.changing = true; }
    const list = steps(r);
    cx.spawn(async cx => {
      try { await this.runSteps(r, list, quiet, before, turn, cx); }
      finally { if (!quiet) this.changing = false; }
    });
  }

  // act()'s work, one step after another.
  async runSteps(r, list, quiet, before, turn, cx) {
    const done = [], missed = [];
    for (const step of list) {
      const result = await ops.perform(step);
      if (result.error) { missed.push({ step, result }); continue; }
      done.push({ step, result });
      if (quiet) continue;
      if (step.root === this.root && (step.on ?? null) === (this.on ?? null)) {
        if (step.op === "move") this.moved(step.from, step.to); else if (step.op === "trash") this.gone(step.from);
        else if (step.op === "delete") for (const path of step.paths) this.gone(path);
        else if (step.op === "make") this.made(step.to, Boolean(step.dir));
      }
      if (list.length > 1) cx.notify();
    }
    // The editor goes on with a file it has open under its new name; one gone closes.
    this.tellEditor(done.map(d => d.step), cx);
    if (missed.length) {
      const { step, result } = missed[0];
      if (list.length === 1) notify({ title: result.title ?? failed(step), body: result.error, level: "error" });
      else notify({ title: failedMany(step, missed.length, list.length), body: `“${ops.base(step.from ?? step.to ?? "")}”: ${result.error}`, level: "error" });
    }
    if (quiet) {
      if (done.length && r.op === "clip") notify(r.paths?.length > 1
        ? { title: `Copied ${r.paths.length} items`, body: `Paste them in ${ops.filesApp()}, or in a folder here` }
        : { title: `Copied “${ops.base(r.from ?? r.paths?.[0] ?? "")}”`, body: `Paste it in ${ops.filesApp()}, or in a folder here` });
      return cx.notify();
    }
    // Only the last thing done can be taken back: after a duplicate, nothing can.
    if (turn === this.turn) {
      if (done.length) { this.last = undoOf(done, reverse); this.lastAt = Date.now(); }
      // A permanent delete that failed may still have deleted some of its paths: the files
      // changed since the record before it, so that record is not brought back.
      else if (!r.undo && r.op !== "delete") this.last = before;
    }
    if (done.length) {
      const first = done[0].step;
      // A new file is made to be written: it opens in the editor.
      if (first.op === "make" && !first.dir && first.root === this.root && (first.on ?? null) === (this.on ?? null)) this.open(first.to, false, cx);
      this.report(done.map(d => d.step), turn === this.turn && Boolean(this.last));
    }
    this.panel.refreshAll(cx);
    cx.notify();
  }

  // Both trees read their folders again: after a change, which either may show.
  refreshAll(cx) {
    this.refresh(cx, true);
    this.lower?.refresh(cx, true);
  }

  // Says what a change did (`done`: the steps that worked, all of one kind). A drop and the Trash
  // are easy to do by accident: they say what went where, and the undo key when there is
  // something to take back (`undoable`). An undo says what it did.
  report(done, undoable) {
    const r = done[0], n = done.length, key = undoable ? undoKey() : null;
    const body = (...parts) => [...parts, key && `${key} to undo`].filter(Boolean).join(" · ");
    const where = ops.parent(r.to ?? "") || ops.base(r.root), name = ops.base(r.to ?? "");
    if (r.op === "trash") {
      const trash = ops.trashName();
      if (n === 1) notify({ title: `Moved “${ops.base(r.from)}” to the ${trash}`, body: body() });
      else notify({ title: `Moved ${n} items to the ${trash}`, body: body(names(done.map(d => d.from))) });
    }
    else if (r.op === "delete") notify(r.paths.length === 1
      ? { title: `Deleted “${ops.base(r.paths[0])}”`, body: "For good: there is no Trash here" }
      : { title: `Deleted ${r.paths.length} items`, body: `${names(r.paths)}, for good: there is no Trash here` });
    else if (r.dropped) notify(n === 1 ? { title: `Moved “${name}”`, body: body(`to ${where}`) } : { title: `Moved ${n} items`, body: body(`to ${where}`) });
    else if (r.op === "restore") notify(n === 1 ? { title: `Put “${name}” back`, body: `in ${where}` } : { title: `Put ${n} items back`, body: names(done.map(d => d.to)) });
    else if (r.undo && n > 1) notify({ title: `Moved ${n} items back`, body: names(done.map(d => d.to)) });
    else if (r.undo && ops.parent(r.from) === ops.parent(r.to)) notify({ title: `Renamed “${ops.base(r.from)}” back`, body: `to “${name}”` });
    else if (r.undo) notify({ title: `Moved “${name}” back`, body: `to ${where}` });
  }

  // The editor goes on with a file it has open under its new name, and closes one that is gone
  // (unless it has unsaved text). All the steps of one request are on one machine.
  tellEditor(done, cx) {
    const moved = done.filter(s => s.op === "move" || s.op === "restore");
    if (moved.length) this.editor.moved(moved.map(r => ({ from: r.op === "restore" ? r.trashed : ops.under(r.root, r.from), to: ops.under(r.root, r.to) })), moved[0].on ?? null, cx);
    const gone = done.filter(s => s.op === "trash" || s.op === "delete");
    if (gone.length) this.editor.gone(gone.flatMap(r => r.op === "trash" ? [ops.under(r.root, r.from)] : r.paths.map(p => ops.under(r.root, p))), gone[0].on ?? null, cx);
  }

  // Copies the files on the clipboard (macOS and Windows) into the folder `r.to`. Each keeps its
  // name, and is refused if taken.
  bring(r, cx) {
    cx.spawn(async cx => {
      const got = await ops.clipboardFiles();
      if (got.error) return notify({ title: "Couldn't paste", body: got.error, level: "error" });
      if (!got.paths.length) return notify({ title: "Nothing to paste", body: `The clipboard holds no files: copy some in ${ops.filesApp()} first` });
      const made = [], missed = [];
      // As in act(): nothing to take back while this runs, nor after it unless it all failed.
      const before = this.last, turn = ++this.turn;
      this.last = null;
      for (const source of got.paths) {
        const done = await ops.perform({ op: "add", root: r.root, on: r.on, to: r.to, source });
        // A file from File Explorer has `\` between its parts: `base` looks for `/`.
        if (done.error) missed.push({ name: ops.base(ops.slashes(source)), error: done.error }); else made.push(done.name);
      }
      if (made.length) {
        // The folder that took them opens, so they are seen.
        if (r.to && r.root === this.root && (r.on ?? null) === (this.on ?? null)) this.folders.add(r.to);
        notify({ title: made.length === 1 ? `Copied “${made[0]}”` : `Copied ${made.length} items`, body: `to ${r.to || ops.base(r.root)}` });
      }
      else if (turn === this.turn) this.last = before;
      if (missed.length) notify({ title: missed.length === 1 ? `Couldn't copy “${missed[0].name}”` : `Couldn't copy ${missed.length} items`, body: missed[0].error, level: "error" });
      this.refresh(cx, true);
      cx.notify();
    });
  }

  // Files dragged in from outside the app were let go over the folder `to`: uploaded there.
  dropped(paths, to, cx) {
    this.drag = null;
    this.over = null;
    this.upload(paths, to, cx);
  }

  // The rows a key acts on: the ones selected, in the order drawn, else the keyboard's row.
  // `outer`: a folder selected with something inside it stands for both (what moves or goes).
  chosen(outer) {
    const picked = this.selection?.size ? ordered(this.tree, this.selection) : [];
    if (picked.length) return outer ? outermost(picked) : picked;
    return this.cursor && this.tree.includes(this.cursor) ? [this.cursor] : [];
  }

  // The keys copy-path and copy-relative-path: the paths of the rows selected (one a line), else
  // of the keyboard's row. Only while the tree has the keyboard.
  copySelected(cx, relative) {
    if (!this.root || !this.handle.is_focused()) return;
    const paths = this.chosen(false);
    if (paths.length) ops.copyPaths(cx, this.root, paths, relative);
  }

  // The key `delete`: the rows selected, else the keyboard's row, go to the Trash at once, as in
  // Finder (undo brings them back); where there is none (Linux, another machine) they are
  // deleted for good, after a question. Only while the tree has the keyboard.
  removeSelected(cx) {
    if (!this.root || !this.handle.is_focused()) return;
    const paths = this.chosen(true);
    if (!paths.length) return;
    if (ops.canTrash(this.on)) this.act(paths.length === 1
      ? { op: "trash", root: this.root, on: this.on, from: paths[0] }
      : { op: "trash", root: this.root, on: this.on, paths }, cx);
    else askToDelete(this.root, this.on, paths.map(path => ({ path, dir: Boolean(this.entry(path)?.dir) })));
  }

  // Takes back the last move, rename or Trash, once.
  undo(cx) {
    if (this.changing) return notify({ title: "Still busy", body: "Wait for the last change in Files to finish" });
    const r = this.last;
    this.last = null;
    if (r && Date.now() - this.lastAt < UNDO_FOR) this.act(r, cx);
  }

  // No drag is under way, whatever was pressed before.
  still(cx) {
    if (!this.drag && !this.over) return;
    this.drag = null;
    this.over = null;
    cx.notify();
  }

  // An entry has a new path: what was open in it stays open, and it shows in its new place
  // at once (the reload that follows only confirms it).
  moved(from, to) {
    const swap = path => path === from ? to : path.startsWith(from + "/") ? to + path.slice(from.length) : path;
    if (this.cursor) this.cursor = swap(this.cursor);
    if (this.anchor) this.anchor = swap(this.anchor);
    if (this.selection?.size) this.selection = new Set([...this.selection].map(swap));
    const entry = this.take(from);
    this.folders = new Set([...this.folders].map(swap));
    this.entries = new Map([...this.entries].map(([path, list]) => [swap(path), list]));
    const list = this.entries.get(ops.parent(to));
    if (entry && list) {
      list.push({ ...entry, name: ops.base(to) });
      list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    }
  }

  // A new entry: the folder it is in opens, so it is seen, and it shows there at once.
  made(path, dir) {
    const into = ops.parent(path), list = this.entries.get(into);
    if (into) this.folders.add(into);
    if (list && !list.some(e => e.name === ops.base(path))) {
      list.push({ name: ops.base(path), dir });
      list.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
    }
  }

  gone(path) {
    if (this.cursor && ops.within(this.cursor, path)) this.cursor = ops.parent(path);
    if (this.selection?.size) this.selection = new Set([...this.selection].filter(p => !ops.within(p, path)));
    this.take(path);
    for (const folder of [...this.folders]) if (ops.within(folder, path)) { this.folders.delete(folder); this.entries.delete(folder); }
  }

  // Takes an entry out of its folder's list, and returns it.
  take(path) {
    const list = this.entries.get(ops.parent(path)), at = list?.findIndex(e => e.name === ops.base(path)) ?? -1;
    return at < 0 ? null : list.splice(at, 1)[0];
  }

  // What a press on the row `path` drags: the rows selected when it is one of several, a folder's
  // own contents left out (it takes them with it), else that row alone.
  grab(path, entry) {
    const sel = this.selection ?? NONE;
    const items = sel.size > 1 && sel.has(path)
      ? outermost(ordered(this.tree, sel)).map(p => ({ path: p, name: ops.base(p), dir: Boolean(this.entry(p)?.dir) }))
      : [{ path, name: entry.name, dir: Boolean(entry.dir) }];
    return { path, name: entry.name, dir: entry.dir, items };
  }

  // A left press on a row. Cmd (Ctrl off macOS) adds it to the selection or takes it out, Shift
  // selects the rows from the anchor to it: they only select, the release opens and folds
  // nothing (`select`). A plain press on a row outside the selection selects it alone; on one of
  // several selected it keeps them, for a drag of all of them. Either way the press begins a
  // drag (see `release()`).
  press(e, path, entry, cx) {
    // In Select Files a plain click selects too.
    const m = e.modifiers ?? {}, flip = secondary(m) || (this.selecting && !m.shift), extend = Boolean(m.shift) && !flip;
    const sel = this.selection ?? NONE;
    this.scrollTo = null;
    this.handle.focus();
    this.over = null;
    const at = { x: e.position.x, y: e.position.y };
    if (flip || extend) {
      // A range begins at the anchor while something is selected, else at the keyboard's row.
      const from = sel.size && this.tree.includes(this.anchor) ? this.anchor : this.tree.includes(this.cursor) ? this.cursor : null;
      if (extend) { this.selection = range(this.tree, from, path); this.anchor = from ?? path; }
      // In Select Files only what is clicked is selected; a Cmd-click also takes the keyboard's row.
      else { this.selection = toggle(sel, path, this.selecting ? null : from); this.anchor = path; }
      this.cursor = path;
      this.drag = this.selection.has(path) ? { ...this.grab(path, entry), ...at, select: true } : null;
    } else {
      if (!(sel.size > 1 && sel.has(path))) this.selection = new Set();
      this.cursor = this.anchor = path;
      this.drag = { ...this.grab(path, entry), ...at };
    }
    cx.notify();
  }

  // Every left press bubbles here, including on the header and tree padding. A row already
  // started its own drag on this press. A drag from an earlier press is stale.
  panelPress(e, cx) {
    const d = this.drag;
    if (d && (d.x !== e.position.x || d.y !== e.position.y)) this.still(cx);
  }

  // A drag is over `dir`. It can land there unless it is where every entry dragged already is,
  // or inside one of them.
  aim(dir, cx) {
    const d = this.drag;
    const next = d && landing(d.items ?? [{ path: d.path, name: d.name, dir: d.dir }], dir) ? dir : null;
    if (next === (this.over?.dir ?? null)) return;
    this.over = next === null ? null : { dir: next };
    cx.notify();
  }

  // The button went up: a drop where the drag was aimed, else a click on what was pressed. A
  // click with Cmd or Shift (`select`) has selected and does nothing more; a plain one leaves the
  // row alone selected and opens or folds it. One click on a file previews it in the editor (a
  // tab the next one replaces); a double click keeps it open. Alt-click opens it on the editor's
  // other side.
  release(cx, path, clickCount, alt = false) {
    const d = this.drag, o = this.over;
    this.drag = null;
    this.over = null;
    if (d && o) this.drop(d, o.dir, cx);
    else if (d && !d.moving && d.path === path && !d.select) {
      this.selection = new Set();
      // A double click on a folder shows it as the root.
      if (d.dir) clickCount >= 2 ? this.goTo(ops.under(this.root, path), cx) : this.toggle(path, cx);
      else this.open(path, clickCount === 1, cx, alt);
    }
    cx.notify();
  }

  // What was dragged lands in `dir`, every entry through MOVE, one at a time. Checked first, all
  // of them (selection.js `plan()`): a name taken, two of one name, a folder into itself refuse
  // the whole drop, so it never stops halfway for a reason seen before it began.
  drop(d, dir, cx) {
    const items = d.items ?? [{ path: d.path, name: d.name, dir: d.dir }];
    const folds = !this.on && ["macos", "windows"].includes(window()?.platform);
    const { root, on, context } = this;
    const go = (listing, cx) => {
      const p = plan(items, dir, listing, folds);
      if (p.error) return notify({ title: items.length === 1 ? "Couldn't move it" : `Couldn't move ${items.length} items`, body: p.error, level: "error" });
      if (p.moves.length === 1) this.act({ op: "move", root, on, from: p.moves[0].from, to: p.moves[0].to, dropped: true }, cx);
      else if (p.moves.length) this.act({ op: "move", root, on, moves: p.moves, dropped: true }, cx);
    };
    if (items.length === 1) return go(this.entries.get(dir), cx);
    cx.spawn(async cx => {
      let listing;
      try { listing = await directory(dir ? ops.under(root, dir) : root, on); }
      catch (e) { return notify({ title: `Couldn't move ${items.length} items`, body: `${dir || "The top folder"} could not be read: ${e}`, level: "error" }); }
      // The panel went on to another folder meanwhile: the drop was for the one it showed.
      if (this.context !== context) return;
      go(listing, cx);
      cx.notify();
    });
  }

  // Shows `root` (absolute, on the machine shown) in place of the terminal's folder: Up, Go to /,
  // Show as Root. The terminal's own folder ends that. Open folders that are still in sight stay
  // open, and the old root opens under the new one.
  goTo(root, cx) {
    if (!root || this.root === root) return;
    const folders = carryFolders(this.folders, this.root, root);
    if (this.local) this.local.root = root;
    else {
      const at = terminalLocation();
      if (!at.cwd) return;
      if (!setRoot(nav, at.terminal, at, root)) return notify({ title: "Can't show another folder here", body: "Focus a terminal first", level: "warning" });
    }
    this.saved.set(this.locKey(), { folders });
    this.panel.editing = false;
    this.handle.focus();
    this.refresh(cx);
    cx.notify();
  }

  // Extract Here (`into` false) or Extract to "name/" (archives.js), where the archive is.
  extract(path, on, into, cx) {
    const a = archiveOf(ops.base(path));
    if (!a) return;
    const name = a.stem;
    notify({ title: `Extracting “${ops.base(path)}”…` });
    cx.spawn(async cx => {
      const r = await exec("sh", ["-c", EXTRACT, "extract", path, a.kind, into ? "into" : "here", name], { on, timeout: 600000 }).catch(e => ({ code: 1, stdout: "", stderr: String(e?.message ?? e) }));
      const placed = r.stdout.split("\n").filter(Boolean), warning = r.stderr.split("\n").find(l => l.startsWith("Warning:"));
      if (r.code !== 0) notify({ title: `Couldn't extract “${ops.base(path)}”`, body: r.stderr.split("\n").filter(l => l && !l.startsWith("Warning:")).slice(0, 2).join(" ") || `Exit code ${r.code}`, level: "error" });
      else notify({ title: `Extracted “${ops.base(path)}”`, body: [placed.length === 1 ? `to ${placed[0]}` : `${placed.length} items`, warning].filter(Boolean).join(" · "), level: warning ? "warning" : "success" });
      // What came out shows: Extract to's folder opens.
      if (r.code === 0 && into && placed[0] && this.root && (on ?? null) === (this.on ?? null)) {
        const rel = this.relative(`${ops.parent(path)}/${placed[0]}`, on);
        if (rel) this.folders.add(rel);
      }
      this.panel.refreshAll(cx);
      cx.notify();
    });
  }

  // Permissions…' Apply: the mode on the path, and with `recursive` on what is inside it.
  chmod(path, on, mode, recursive, cx) {
    cx.spawn(async cx => {
      const r = await exec("sh", ["-c", CHMOD, "chmod", mode, path, recursive ? inside(mode) : ""], { on, timeout: 600000 }).catch(e => ({ code: 1, stderr: String(e?.message ?? e) }));
      if (r.code !== 0) notify({ title: `Couldn't change the permissions of “${ops.base(path)}”`, body: r.stderr.trim().split("\n")[0] || `Exit code ${r.code}`, level: "error" });
      else notify({ title: `Changed the permissions of “${ops.base(path)}”`, body: `to ${mode.padStart(3, "0")}${recursive ? ", and of everything inside" : ""}`, level: "success" });
      cx.notify();
    });
  }

  // Open in VS Code (Cursor, Zed…): here, or over SSH for a file on a machine (its ssh target is
  // the one transfers use; a machine reached only through herdr-core has none).
  openInEditor(id, path, on, cx) {
    cx.spawn(async cx => {
      try {
        let host = null;
        if (on) {
          const m = await this.method(on);
          if (m.method === "hc") throw new Error(`${on} has no ssh address here (it is reached through herdr-core)`);
          host = m.remote;
        }
        await openIn(id, path, host);
      } catch (e) { notify({ title: "Couldn't open it in the editor", body: String(e?.message ?? e).slice(0, 300), level: "error" }); }
    });
  }

  // Edit in Terminal: the file in the terminal editor (the setting, else $VISUAL, $EDITOR, vi),
  // in a terminal split under the one whose folder the tree shows, on its machine.
  editInTerminal(path, on) {
    const at = terminalLocation();
    if ((at.on ?? null) !== (on ?? null)) return notify({ title: "Edit in Terminal works on the terminal's machine", body: "Open a terminal on the machine the file is on first", level: "warning" });
    const ed = prefs().terminal_editor;
    const argv = ed ? ["sh", "-c", `exec ${ed} "$1"`, "edit", path] : ["sh", "-c", 'exec "${VISUAL:-${EDITOR:-vi}}" "$1"', "edit", path];
    const pane = at.terminal && !at.terminal.startsWith("terminal:") ? at.terminal : undefined;
    try { run("pane.split", { direction: "down", ...(pane ? { pane } : {}), argv }); }
    catch (e) { notify({ title: "Couldn't open a terminal", body: String(e?.message ?? e), level: "error" }); }
  }

  // Calculate Size: the size of everything in a folder (absolute, on `on`), shown on its row with
  // a ~ (it changes as files do). Kept until the folder shown changes or Refresh.
  calcSize(path, on, cx) {
    const k = `${on ?? ""}\n${path}`;
    if (this.sizes.get(k)?.state === "running") return;
    this.sizes.set(k, { state: "running" });
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await exec("sh", ["-c", SIZE_SCRIPT, "size", path, "120"], { on, timeout: 130000 });
        const v = parseSizeOutput(r.stdout);
        if (!v) throw new Error(r.stderr.trim() || "It is no longer there");
        if (v.timedOut) { this.sizes.set(k, { state: "toolarge" }); notify({ title: `“${ops.base(path)}” is too large to measure`, body: "Measuring stopped after two minutes" }); }
        else this.sizes.set(k, { state: "done", bytes: v.bytes, incomplete: v.incomplete });
      } catch (e) {
        this.sizes.delete(k);
        notify({ title: `Couldn't measure “${ops.base(path)}”`, body: String(e?.message ?? e).slice(0, 300), level: "error" });
      }
      cx.notify();
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else this.expand(path, cx);
    cx.notify();
  }

  // Opens a folder of the tree and loads what is in it.
  expand(path, cx) {
    this.folders.add(path);
    if (this.entry(path)?.repo) return this.refresh(cx);
    if (this.entries.has(path) || this.pending.has(path)) return;
    const context = this.context;
    this.pending.add(path);
    cx.spawn(async cx => {
      try { await this.loadFolder(path, context); }
      catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
    });
  }

  // Opens a file of the tree in the editor. `temporary`: a preview tab, which the next one
  // replaces. `aside`: on the editor's other side.
  open(path, temporary, cx, aside = false) {
    if (!this.root) return;
    this.editor.open({ path: ops.under(this.root, path), on: this.on ?? null, temporary, aside }, cx);
  }

  // The row that stands for the file the editor shows: the file's own, or the closed folder it
  // is in, the topmost one. A path under the folder shown, or null.
  activeFile() {
    const s = this.editor.current();
    return s ? this.relative(s.path, s.on) : null;
  }

  shown(path) {
    if (!path) return null;
    for (let at = path.indexOf("/"); at >= 0; at = path.indexOf("/", at + 1)) {
      if (!this.folders.has(path.slice(0, at))) return path.slice(0, at);
    }
    return path;
  }

  // Shows the tree with the file or folder at `path` (absolute, on `on`) in sight, its folders
  // open, and the keyboard on its row.
  reveal(path, on, cx) {
    const rel = this.relative(path, on);
    if (rel === null) return notify({ title: "Cannot reveal this file", body: "It must be inside the folder shown in Files." });
    for (let i = rel.indexOf("/"); i >= 0; i = rel.indexOf("/", i + 1)) this.folders.add(rel.slice(0, i));
    this.editing = false;
    this.handle.focus();
    this.cursor = this.scrollTo = rel;
    this.refresh(cx, true);
    cx.notify();
  }

  treeKey(e, cx) {
    if (!this.handle.is_focused()) return;
    const m = e.modifiers ?? {};
    const at = this.tree.indexOf(this.cursor), path = this.tree[at];
    // Shift+↑/↓: the selection grows or shrinks from the anchor to the row the keyboard moves to.
    if (m.shift && !m.control && !m.alt && !m.platform && (e.key === "up" || e.key === "down")) {
      if (!this.tree.length) return;
      const next = this.tree[Math.max(0, Math.min(this.tree.length - 1, at + (e.key === "down" ? 1 : -1)))];
      const from = this.selection?.size && this.tree.includes(this.anchor) ? this.anchor : path ?? next;
      this.anchor = from;
      this.selection = range(this.tree, from, next);
      this.cursor = next;
      this.scroll.scroll_to_item(this.tree.indexOf(next));
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (Object.values(m).some(Boolean)) return;
    let next = path;
    if (e.key === "escape") {
      if (!this.selection.size) return;
    } else if (!this.tree.length) return;
    else if (e.key === "down" || e.key === "up") {
      next = this.tree[Math.max(0, Math.min(this.tree.length - 1, at + (e.key === "down" ? 1 : -1)))];
    } else if (e.key === "left") {
      if (this.folders.has(path)) this.toggle(path, cx);
      else if (path) next = ops.parent(path) || path;
    } else if (e.key === "right" || e.key === "enter") {
      if (this.entry(path ?? "")?.dir) {
        if (e.key === "enter" || !this.folders.has(path)) this.toggle(path, cx);
        else if (ops.parent(this.tree[at + 1] ?? "") === path) next = this.tree[at + 1];
      } else if (path && e.key === "enter") this.open(path, false, cx);
    } else if (e.key === "space") {
      // Space previews the file under the keyboard, and the keyboard stays in the tree.
      if (path && !this.entry(path)?.dir) { this.open(path, true, cx); this.editing = false; this.handle.focus(); }
    } else return;
    if (next) { this.cursor = next; this.scroll.scroll_to_item(this.tree.indexOf(next)); }
    // A plain arrow leaves the keyboard's row alone selected (none drawn as selected), as a click.
    if (e.key !== "enter") { this.selection = new Set(); this.anchor = this.cursor; }
    cx.stop_propagation();
    cx.notify();
  }

  // `s`: what every row needs. { dark, parent: the folder's name, ignored: it is inside an
  // ignored folder, git: marks from the enclosing repo, highlight: the row to highlight }
  rows(prefix, depth, out, t, s) {
    if (out.length >= TOTAL || depth > 40) return out;
    const d = this.drag, aim = this.over?.dir ?? null, sel = this.selection ?? NONE;
    // Faded while dragged: the entry pressed, or all those a drag of several takes.
    const dragged = d?.moving && !d.out ? new Set((d.items ?? [d]).map(i => i.path)) : NONE;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      if (s.hide && isHidden(entry.name, true)) continue;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path);
      const absolute = ops.under(this.root, path);
      // The size beside the name: a file's, or a folder's once measured (Calculate Size).
      const measured = entry.dir ? this.sizes.get(`${this.on ?? ""}\n${absolute}`) : null;
      const size = measured?.state === "done" ? `~${formatBytes(measured.bytes)}${measured.incomplete ? "+" : ""}`
        : measured?.state === "toolarge" ? "too large" : !entry.dir && s.sizes && entry.size != null ? formatBytes(entry.size) : null;
      const git = s.git, nested = entry.repo && open ? this.nestedGit.get(path) : null;
      const change = git.marks[absolute];
      // A folder's own mark (a submodule) counts as a change inside it.
      let mark = (entry.dir ? git.changed[absolute] : null) ?? change?.mark;
      if (nested?.rootMark) mark = mix(mark, nested.rootMark);
      const ignored = s.ignored || git.ignored.has(absolute);
      const fileIconPath = entry.dir ? folderIcon(entry.name, s.parent, open, s.dark) : fileIcon(entry.name, s.parent, s.dark);
      // A drop goes into the folder the pointer is on, or the one the file under it is in.
      const into = entry.dir ? path : prefix;
      const target = aim !== null && aim !== "" && ops.within(path, aim);
      // Selected with Cmd, Ctrl or Shift: its own color, apart from the editor's file and the hover.
      const picked = sel.has(path);
      const draft = !entry.dir && this.editor.unsaved(absolute, this.on);
      const hovered = this.hover === path && this.canTransfer() && !this.drag;
      this.tree.push(path);
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(hovered ? 4 : 8).gap(7).items_center().rounded(7).cursor_pointer()
        .when(target, el => el.bg(path === aim ? t.selected : t.hover))
        .when(!target && picked, el => el.bg(t.selection))
        .when(!target && !picked && path === s.highlight, el => el.bg(t.selected))
        .when(!target && !picked && path !== s.highlight, el => el.hover(st => st.bg(t.hover)))
        .when(dragged.has(path), el => el.opacity(0.5))
        // Herdr's file drag: the name follows the pointer, and a terminal takes it as a path:
        // all those selected, from one of them. The move within the list is this panel's own,
        // on the same press.
        .drag_paths(picked && s.dragAll ? s.dragAll : [absolute], { on: this.on ?? null })
        .on_hover((over, cx) => { if (over) this.hover = path; else if (this.hover === path) this.hover = null; cx.notify(); })
        .on_mouse_down("left", (e, cx) => this.press(e, path, entry, cx))
        .on_mouse_move((e, cx) => { if (this.drag) { this.stir(e, cx); this.aim(into, cx); } })
        // The drop is on this row, wherever the last move was seen. A drop from the desktop never
        // gets here: on_drop runs first, and stops the release.
        .on_mouse_up("left", (e, cx) => { this.aim(into, cx); this.release(cx, path, e.click_count, Boolean(e.modifiers?.alt)); })
        .on_mouse_down("right", (_e, cx) => {
          // One of several selected: the menu is for all of them.
          if (sel.size > 1 && sel.has(path)) {
            const paths = ordered(this.tree, sel);
            const selection = outermost(paths).map(p => ({ path: p, dir: Boolean(this.entry(p)?.dir) }));
            return this.menu({ paths, selection });
          }
          // Any other row is selected alone, and has its own menu.
          if (this.selection?.size) this.selection = new Set();
          this.cursor = this.anchor = path;
          cx?.notify();
          const diff = !entry.dir && change ? { root: git.checkout, path: change.path, group: change.group } : null;
          // A file git has: not one it ignores, and not a new one (mark A), which no commit changed.
          const tracked = !entry.dir && git.root && !ignored && change?.mark !== "A" && absolute.startsWith(`${git.root}/`);
          const history = tracked ? { root: git.checkout, path: absolute.slice(git.root.length + 1) } : null;
          this.menu({ path, dir: entry.dir, diff, history });
        })
        .on_drop((e, cx) => { cx.stop_propagation(); this.dropped(e.paths, into, cx); })
        .when(this.selecting, el => el.child(h_flex().size(14).flex_none().items_center().justify_center().rounded(3).border_1()
          .border_color(picked ? t.accent : t.input).bg(picked ? t.accent : t.background)
          .when(picked, el => el.child(svg(icon("check")).size(11).text_color(t.background)))))
        .child(entry.dir ? svg(icon(`chevron-${open ? "down" : "right"}`)).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(image(fileIconPath).size(16).flex_none().when(ignored, el => el.opacity(0.45)))
        .child(div().flex_1().min_w(0).truncate().text_color(ignored ? t.dim : t.foreground).child(entry.name))
        .when(Boolean(entry.repo) && ignored, el => el.child(div().id(`repo-${path}`).size(14).flex_none()
          .tooltip("Nested Git repository · ignored by the enclosing repository")
          .child(image(`mods/${MOD}/icons/git.svg`).size(14))))
        .when(Boolean(size), el => el.child(div().id(`size-${path}`).flex_none().text_size(11).text_color(t.dim)
          .when(Boolean(measured?.incomplete), el => el.tooltip("Some folders could not be read: at least this much")).child(size)))
        .when(measured?.state === "running", el => el.child(div().flex_none().w(12).text_size(11).text_color(t.dim).frames(SPIN, 90)))
        .when(draft, el => el.child(div().id(`draft-${path}`).text_size(10).text_color(t.accent).tooltip("Unsaved changes").child("●")))
        // A file says what happened to it; a folder only that something inside changed.
        .when(Boolean(mark), el => el.child(entry.dir ? div().size(7).mx(1).flex_none().rounded(4).bg(markColor(t, mark)) : div().text_size(11).text_color(markColor(t, mark)).child(mark)))
        .when(hovered && entry.dir, el => el.child(this.button(`up-${path}`, "upload", `Upload into ${entry.name}`, t, cx => this.pick("files", path, cx))))
        .when(hovered, el => el.child(this.button(`down-${path}`, "download", `Download ${entry.name}`, t, cx => this.download([absolute], this.on, cx)))
          .child(this.button(`more-${path}`, "more", "Add to chat, rename, delete…", t, () => this.menu({ path, dir: entry.dir })))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t, { ...s, parent: entry.name, ignored: !entry.repo && ignored, git: entry.repo ? nested ?? EMPTY_GIT : git });
    }
    return out;
  }

  // The room under the list: a drop there goes to the top folder. Right-click: the folder shown.
  tail() {
    return div().id("files-tail").flex_1().min_h(24)
      // A press here drags nothing: it also ends a drag whose release was never seen.
      .on_mouse_down("left", () => { this.drag = null; this.over = null; })
      .on_mouse_move((e, cx) => { if (this.drag) { this.stir(e, cx); this.aim("", cx); } })
      .on_mouse_up("left", (_e, cx) => { this.aim("", cx); this.release(cx); })
      // Taken here, not left to the list around it: a drop from the desktop is a release too,
      // and this element's own on_drop runs before its on_mouse_up, and stops it.
      .on_drop((e, cx) => { cx.stop_propagation(); this.dropped(e.paths, "", cx); })
      .on_mouse_down("right", () => this.menu());
  }

  // The pointer moved, anywhere in the window, with an entry pressed: on_window_mouse_move on
  // the panel's root, so `e.local_position` is against the panel's box (both in window pixels).
  follow(e, cx) {
    const d = this.drag;
    if (!d) return;
    // No button held: the release was never seen. What is left of it must not be a drop.
    if (e.pressed_button !== "left") return this.still(cx);
    this.stir(e, cx);
    const l = e.local_position, b = e.bounds;
    const out = l.x < 0 || l.y < 0 || l.x >= b.width || l.y >= b.height;
    // The header is in the panel's pixels: at a zoom, the window has more of them.
    if (out || (!this.local && l.y < (HEAD + 31) * (Number(settings()?.zoom) || 1))) this.aim(null, cx);
    if (out !== Boolean(d.out)) { d.out = out; cx.notify(); }
  }

  // The left button went up, anywhere in the window: every drag of this panel ends with it, once
  // the release has been through the rows' own handlers, a step later.
  ended(cx) {
    const d = this.drag;
    if (d) cx.timer.after(0, cx => { if (this.drag === d) this.still(cx); });
  }

  // The pointer moved with an entry pressed: far enough from the press, the drag is `moving`.
  stir(e, cx) {
    const d = this.drag;
    if (!d.moving && Math.hypot(e.position.x - d.x, e.position.y - d.y) > DRAG_FROM) { d.moving = true; cx.notify(); }
  }

  // ---- terminal links -----------------------------------------------------

  // link.js leaves the Ctrl-clicked path in a shared value; every copy sees it.
  openLinked(cx) {
    const req = shared(OPEN);
    if (!req || typeof req !== "object" || req.id === this.linkId) return;
    this.linkId = req.id;
    // Shared values are kept across restarts: an old click is not a request.
    if (typeof req.path !== "string" || Date.now() - req.at > 15000) return;
    const { path, on = null, line, dir } = req;
    // Taken in a task, out of the draw.
    cx.spawn(async cx => {
      await cx.sleep(0);
      if (dir) {
        // A folder is shown in the tree: the click also moves the focus, so the folder shown may
        // change first; it is revealed once it is in sight (applyWant()).
        this.want = { path, on, until: Date.now() + 1500 };
        this.applyWant(cx);
      } else {
        this.editor.open({ path, on, select: line ? { line } : null }, cx);
      }
      cx.notify();
    });
  }

  applyWant(cx) {
    const { path, on } = this.want;
    if (this.relative(path, on) === null) return;
    this.want = null;
    this.reveal(path, on, cx);
    this.expand(this.relative(path, on), cx);
  }

  // ---- drawing ------------------------------------------------------------

  // An icon-only control. Its click never reaches the row under it.
  button(id, name, tip, t, act) {
    return h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5).cursor_pointer().hover(s => s.bg(t.raised))
      .tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_mouse_up("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(svg(icon(name)).size(13).text_color(t.muted));
  }

  // The question above the transfers: replace what is already there?
  askBar(t) {
    const ask = this.ask;
    const choice = (id, label, solid, act) => h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6).border_1().cursor_pointer().text_size(12)
      .border_color(solid ? t.solid : t.input).bg(solid ? t.solid : t.raised).text_color(solid ? t.solid_foreground : t.foreground)
      .hover(s => s.opacity(0.88)).on_click((_e, cx) => act(cx)).child(label);
    return v_flex().id("ask").flex_none().p(10).gap(8).border_t(1).border_color(t.border).bg(t.surface)
      .child(div().text_size(12).child(ask.text))
      .child(h_flex().flex_wrap().gap(6).justify_end()
        .child(choice("ask-cancel", "Cancel", false, cx => { this.ask = null; cx.notify(); }))
        // A paste or a transfer between trees: replace what is there, or leave it and skip those.
        .when(Boolean(ask.choose), el => el
          .child(choice("ask-skip", "Skip Those", false, cx => { this.ask = null; ask.choose("skip", cx); }))
          .child(choice("ask-replace", "Replace", true, cx => { this.ask = null; ask.choose("replace", cx); })))
        .when(!ask.choose, el => el.child(choice("ask-replace", "Replace", true, cx => { this.ask = null; this.start(ask.job, cx); }))));
  }

  jobRow(job, t) {
    const up = job.dir === "up", active = job.state === "starting" || job.state === "running";
    const color = job.state === "failed" ? t.ansi1 : job.state === "done" ? t.ansi2 : job.state === "cancelled" ? t.dim : t.accent;
    const status = job.state === "starting" ? "Connecting…" : job.state === "done" ? "Done" : job.state === "failed" ? "Failed"
      : job.state === "cancelled" ? "Cancelled" : job.cancelled ? "Stopping…" : job.percent !== null ? `${job.percent}%` : null;
    const about = `${up ? "Upload to" : "Download to"} ${job.where}${job.method && job.method !== "local" ? ` · ${job.method === "hc" ? "herdr-core" : job.method}` : ""}`;
    const bar = Math.max(0, this.width - 22);
    return v_flex().id(`job-${job.id}`).flex_none().px(10).py(5).gap(4)
      .child(h_flex().gap(7).items_center()
        .child(svg(icon(up ? "upload" : "download")).size(13).flex_none().text_color(color))
        .child(div().id(`job-name-${job.id}`).flex_1().min_w(0).truncate().tooltip(about).child(job.label))
        .child(status !== null
          ? div().flex_none().text_size(11).text_color(job.state === "failed" ? t.ansi1 : t.dim).child(status)
          : div().flex_none().w(12).text_color(t.dim).frames(SPIN, 90))
        .when(job.state !== "starting", el => el.child(this.button(`job-x-${job.id}`, "close", active ? "Cancel" : "Dismiss", t,
          cx => active ? this.cancel(job, cx) : this.dismiss(job, cx)))))
      .when(job.state === "running" && job.percent !== null, el => el.child(div().h(3).w(bar).rounded(2).bg(t.border)
        .child(div().h(3).w(Math.round(bar * job.percent / 100)).rounded(2).bg(t.accent))))
      .when(job.state === "failed" && Boolean(job.message), el => el.child(div().text_size(11).text_color(t.muted).child(job.message)));
  }

  // The tree of this computer under the terminal's (Show This Computer): made while the setting
  // is on, gone when it is off.
  keepLower(cx) {
    const want = prefs().this_computer && !this.local;
    // Made a step after the draw that saw the setting: a focus handle can't be made in a draw.
    if (want && !this.lower && !this.makingLower) {
      this.makingLower = true;
      cx.spawn(async cx => {
        await cx.sleep(0);
        this.makingLower = false;
        if (!prefs().this_computer || this.lower) return;
        const start = prefs().this_computer_root || home();
        // Not `new`: Herdr's View constructor makes a view of its own, which Herdr would then
        // start as a whole second panel. This is only the tree's code, drawn inside this one.
        const lower = Object.create(FileTransfer.prototype);
        lower.initTree(cx, this, { root: start, start });
        this.split = prefs().split;
        this.lower = lower;
        lower.refresh(cx);
        cx.notify();
      });
    } else if (!want && this.lower) {
      this.lower.context?.watch?.pending?.cancel();
      this.lower = null;
    }
  }

  // Both trees, one above the other, with a line between them to drag.
  twoTrees(t, cx) {
    const lower = this.lower, all = this.bodyH ?? 600;
    const top = Math.max(90, Math.min(all - 120, Math.round(all * (this.split ?? 0.55))));
    return v_flex().id("two-trees").flex_1().min_h(0)
      .on_size_change((size, cx) => { const h = size.height / (Number(settings().zoom) || 1); if (Math.abs(h - (this.bodyH ?? 0)) > 1) { this.bodyH = h; cx.notify(); } })
      .child(v_flex().h(top).flex_none().min_h(0).child(this.treeView(t)))
      .child(div().id("trees-line").h(5).flex_none().cursor_row_resize().border_t(1).border_color(this.sizing ? t.accent : t.border).hover(s => s.border_color(t.accent))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.sizing = { y: e.position.y, top }; cx.notify(); }))
      .child(h_flex().id("lower-head").h(28).flex_none().pl(10).pr(6).gap(6).items_center().bg(t.surface).border_b(1).border_color(t.border).text_size(12)
        .child(svg(icon("laptop")).size(13).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child("This computer"))
        .child(this.button("lower-close", "x", "Close this computer's tree", t, () => setPrefs({ this_computer: false }))))
      .child(v_flex().flex_1().min_h(0).child(lower.treeView(t)));
  }

  resizeTrees(e, cx) {
    const s = this.sizing, all = this.bodyH ?? 600, zoom = Number(settings().zoom) || 1;
    if (!s || e.pressed_button !== "left") { this.sizing = false; return cx.notify(); }
    const top = s.top + (e.position.y - s.y) / zoom;
    this.split = Math.max(0.15, Math.min(0.85, top / all));
    cx.notify();
  }

  // The tree a request is for: the one that shows its folder, on its machine.
  treeFor(r) {
    const lower = this.lower, on = r.on ?? null;
    if (lower && r.root === lower.root && on === null && !(r.root === this.root && (this.on ?? null) === null && r.tree !== "lower")) return lower;
    return this;
  }

  header(t) {
    const can = this.canTransfer() && Boolean(this.root);
    const editing = this.editing, open = this.editor.docs.filter(d => !d.of).length;
    const file = editing ? this.editor.current() : null;
    const active = this.activeFile();
    const where = file ? (this.relative(file.path, file.on) ?? file.path) : this.root?.split(/[\\/]/).pop() ?? "";
    return h_flex().id("files-head").h(42).flex_none().pl(editing ? 8 : 14).pr(10).gap(6).items_center().border_b(1).border_color(t.border)
      .when(!editing, el => el.on_mouse_down("right", () => this.menu()))
      .when(editing, el => el.child(h_flex().id("files-back").h(26).px(6).gap(4).flex_none().items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.hover)).tooltip("Back to the files (the open files stay open)").on_click((_e, cx) => this.showTree(cx))
        .child(svg(icon("chevron-left")).size(14).text_color(t.muted))
        .child(div().font_semibold().child("Files"))))
      .when(!editing, el => el.child(div().font_semibold().child("Files")))
      .child(div().id("files-where").flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim)
        .when(Boolean(file), el => el.tooltip(file.path)).child(where))
      .when(!editing && Boolean(active), el => el.child(this.button("files-reveal", "reveal", "Show the editor's file in the tree", t,
        cx => { const s = this.editor.current(); if (s) this.reveal(s.path, s.on, cx); })))
      .when(!editing && open > 0, el => el.child(h_flex().id("files-open").h(24).px(7).gap(5).flex_none().items_center().rounded(6).cursor_pointer()
        .hover(s => s.bg(t.hover)).tooltip("Back to the open files").on_click((_e, cx) => this.showEditor(cx))
        .child(svg(icon("file")).size(13).text_color(t.muted))
        .child(div().text_size(12).text_color(t.muted).child(String(open)))))
      .when(!editing, el => el.child(this.button("head-settings", "settings", "Settings", t, () => openSettings())))
      .when(!editing, el => el.child(this.button("head-local", "laptop", prefs().this_computer ? "Hide this computer's tree" : "Show this computer's tree below", t, () => setPrefs({ this_computer: !prefs().this_computer }))))
      .when(can, el => el.child(h_flex().flex_none().gap(2)
        .when(!editing, el => el
          .child(this.button("head-mkdir", "folder-plus", "New folder", t, () => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 214, props: { naming: { root: this.root, on: this.on, into: "", make: "folder" } } })))
          .child(this.button("head-up", "upload", "Upload into this folder", t, cx => this.pick("files", "", cx))))
        .child(this.button("head-down", "download", file ? `Download ${base(file.path)}` : "Download this folder", t,
          cx => file ? this.download([file.path], file.on, cx) : this.download([this.root.replace(/\/+$/, "") || "/"], this.on, cx)))));
  }

  treeView(t) {
    this.tree = [];
    const shown = this.shown(this.activeFile());
    const highlight = this.handle.is_focused() ? this.cursor ?? shown ?? this.entries.get("")?.[0]?.name : shown;
    // What a drag from a row of several selected hands a terminal: all of their paths.
    const dragAll = this.root && this.selection.size > 1 ? outermost([...this.selection]).map(p => ops.under(this.root, p)) : null;
    const p = prefs();
    const list = this.rows("", 0, [], t, { dark: settings().dark !== false, parent: this.root?.split("/").pop(), ignored: this.inIgnored, git: this.git, highlight, dragAll, hide: p.hide_dotfiles, sizes: p.show_sizes });
    // What is no longer drawn (moved, deleted, gone in a refresh, in a folder folded) is no
    // longer selected.
    this.selection = prune(this.selection, this.tree);
    if (this.scrollTo) {
      const index = this.tree.indexOf(this.scrollTo);
      if (index >= 0) { this.scroll.scroll_to_item(index); this.scrollTo = null; }
      else if (!this.loading) this.scrollTo = null;
    }
    if (!this.scrollTo && !this.tree.includes(this.cursor)) {
      const shown = this.shown(this.activeFile());
      this.cursor = this.tree.includes(shown) ? shown : this.tree[0] ?? null;
    }
    // File sizes switched on since the folders were listed: list them again, with sizes.
    if (p.show_sizes && this.listedSizes === false && !this.loading) { this.listedSizes = null; this.refresh(this.cx, true); }
    const bar = this.selecting || this.selection.size > 1;
    return v_flex().flex_1().min_h(0).child(this.locationLine(t)).child(this.treeList(t, list)).when(bar, el => el.child(this.selectionBar(t)));
  }

  // Under a tree while rows are selected (or in Select Files): what can be done to all of them.
  selectionBar(t) {
    const paths = this.chosen(true), n = paths.length, abs = paths.map(p => ops.under(this.root, p));
    const other = this.otherTree(), on = this.on ?? null;
    const b = (id, name, tip, act) => this.button(id, name, tip, t, cx => { if (n) act(cx); });
    return h_flex().id(`sel-bar-${this.local ? "l" : "u"}`).h(32).flex_none().px(8).gap(2).items_center().border_t(1).border_color(t.border).bg(t.surface).text_size(12)
      .child(div().flex_1().min_w(0).truncate().text_color(n ? t.foreground : t.dim).child(n ? `${n} selected` : "Click rows to select them"))
      .child(b("sel-chat", "chat", "Add to Chat", cx => this.addToChat(abs, on, cx)))
      .when(Boolean(other), el => el.child(b("sel-send", other.local ? "download" : "upload", other.label, cx => this.act({ op: "send", root: this.root, on, paths }, cx))))
      .when(this.canTransfer(), el => el.child(b("sel-down", "download", "Download…", cx => this.panel.download(abs, on, cx))))
      .child(b("sel-copy", "copy", "Copy (then Paste in any folder)", () => this.panel.setClip("copy", on, abs)))
      .child(b("sel-cut", "scissors", "Cut (then Paste in any folder)", () => this.panel.setClip("cut", on, abs)))
      .child(b("sel-delete", "trash", ops.canTrash(this.on) ? `Move to ${ops.trashName()}` : "Delete…", cx => {
        if (ops.canTrash(this.on)) this.act({ op: "trash", root: this.root, on, paths }, cx);
        else askToDelete(this.root, this.on, paths.map(path => ({ path, dir: Boolean(this.entry(path)?.dir) })));
      }))
      .child(this.button("sel-done", "x", "Done selecting", t, cx => { this.selecting = false; this.selection = new Set(); cx.notify(); }));
  }

  // The line under the header: where the tree is, and the ways to go elsewhere. Up one level,
  // Go to /, back to the terminal's folder (while another is shown), Refresh, and the folder's
  // actions (its menu).
  locationLine(t) {
    const at = this.loc(), root = this.root, up = root ? upOf(root) : null, away = Boolean(root && at.home && root !== at.home);
    const shownPath = root ? headerPath(root, at.on ? null : home()) : "";
    const room = Math.max(8, Math.floor((this.width - (away ? 150 : 124)) / 7));
    return h_flex().id("files-where-line").h(30).flex_none().pl(8).pr(6).gap(2).items_center().border_b(1).border_color(t.border).text_size(12)
      .child(this.button("nav-up", "corner-left-up", up ? `Up one level (${headerPath(up, at.on ? null : home())})` : "Already at the top", t, cx => { if (up) this.goTo(up, cx); }))
      .child(this.button("nav-top", "slash", "Go to /", t, cx => this.goTo("/", cx)))
      .child(div().id("nav-path").flex_1().min_w(0).pl(4).truncate().text_color(away ? t.foreground : t.muted).tooltip(root ?? "").child(frontTruncate(shownPath, room)))
      .when(away, el => el.child(this.button("nav-home", "folder", `Back to the terminal's folder (${base(at.home) || "/"})`, t, cx => this.goTo(at.home, cx))))
      .child(this.button("nav-refresh", "refresh-cw", "Refresh", t, cx => { this.sizes = new Map(); this.refresh(cx, true); cx.notify(); }))
      .child(this.button("nav-more", "ellipsis", "Folder actions", t, () => this.menu()));
  }

  treeList(t, list) {
    return v_flex().id("files-tree").track_scroll(this.scroll).flex_1().min_h(0).overflow_y_scrollbar().p(5).border_1().border_color(this.over?.dir === "" ? t.accent : CLEAR)
      // A release here that no row took (the padding) ends the drag at once.
      .on_mouse_up("left", (_e, cx) => this.still(cx))
      // From the desktop, anywhere a row didn't take it: the top folder.
      .on_drop((e, cx) => this.dropped(e.paths, "", cx))
      .children(list)
      .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
      .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))
      .child(this.tail());
  }

  render(cx) {
    if (this.other) return this.other.render(cx);
    if (this.viewer) {
      keys.watch(cx);
      const t = theme();
      return v_flex().id("ft-viewer").size_full().min_h(0).bg(t.background).text_color(t.foreground).text_size(13).child(this.editor.render(cx));
    }
    this.cx = cx;
    if (this.locKey() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    keys.watch(cx);
    this.openLinked(cx);
    if (this.want && Date.now() >= this.want.until) this.want = null;
    // A menu or a dialog left something to do. Taken in a task: only one copy gets it.
    // Waits one step first, in its own scope and outside the draw: act() notifies.
    if (ops.waiting()) cx.spawn(async cx => { await cx.sleep(0); const r = ops.take(); if (r) this.treeFor(r).act(r, cx); });
    const t = theme();
    const jobs = store().jobs;
    this.keepLower(cx);
    const lower = this.lower;
    if (lower) {
      if (lower.locKey() !== lower.context?.key) lower.refresh(cx);
      else lower.refreshIfDue(cx);
    }
    const body = this.editing && this.editor.docs.length ? this.editor.render(cx) : (this.editing = false, lower ? this.twoTrees(t, cx) : this.treeView(t));
    const dragging = this.drag ?? lower?.drag;
    return v_flex().id("file-transfer").track_focus(this.handle).on_key_down((e, cx) => { if (!this.editing) { this.treeKey(e, cx); lower?.treeKey(e, cx); } })
      .size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => { const width = size.width / (Number(settings().zoom) || 1); if (width !== this.width) { this.width = width; cx.notify(); } })
      // Only while an entry is pressed: every move in the window is a call into the script.
      .when(Boolean(dragging), el => el
        .on_window_mouse_move((e, cx) => { this.follow(e, cx); lower?.follow(e, cx); })
        .on_window_mouse_up("left", (_e, cx) => { this.ended(cx); lower?.ended(cx); }))
      // The line between the two trees, being dragged.
      .when(Boolean(this.sizing), el => el
        .on_window_mouse_move((e, cx) => this.resizeTrees(e, cx))
        .on_window_mouse_up("left", () => { this.sizing = false; setPrefs({ split: this.split }); }))
      // A release is not always seen (outside the window), and a drag left behind would turn a
      // later release into a drop. So every press that is not the one that began the drag ends it.
      .on_mouse_down("left", (e, cx) => { this.panelPress(e, cx); lower?.panelPress(e, cx); })
      .on_mouse_down_out((_e, cx) => { this.still(cx); lower?.still(cx); })
      .child(this.header(t))
      .child(div().flex_1().min_h(0).flex().flex_col().child(body))
      .when(Boolean(this.ask), el => el.child(this.askBar(t)))
      .when(jobs.length > 0, el => el.child(v_flex().id("transfers").flex_none().py(4).border_t(1).border_color(t.border)
        .children(jobs.slice(0, SHOWN).map(job => this.jobRow(job, t)))
        .when(jobs.length > SHOWN, el => el.child(div().px(10).py(4).text_size(11).text_color(t.dim).child(`and ${jobs.length - SHOWN} more: dismiss one to see the next`)))));
  }
}

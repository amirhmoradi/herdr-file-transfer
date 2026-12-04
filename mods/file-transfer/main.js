// File Transfer: Herdr's Files panel (a lazy file browser for the focused pane's
// folder, with bounded previews) plus upload and download, new folder, rename,
// delete, and editing text files in place. Files move between this computer and the folder's
// machine through transfer.sh, which sits next to this file: rsync over ssh,
// tar over ssh, or herdr-core itself. link.js sends Ctrl-clicked terminal
// paths here to be previewed.
//
// Derived from the `files` mod shipped with Herdr. Apache-2.0.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Input, InputState } from "gpui-base";
import { spaces, panes, focused, agents, run, exec, hc, readTextFile, writeTextFile, watchFolder, theme, settings, window, home, appHome, pickFiles, pickFolder, notify, props, shared } from "herdr";

// The folder this mod is installed as: mods/<MOD>/. Change it if you rename the folder.
const MOD = "file-transfer";
const script = () => `${appHome()}/mods/${MOD}/transfer.sh`;
const icon = name => `mods/${MOD}/${name}.svg`;
// Transfers and unsaved edits outlive a reload of this file and are shared by every copy of the mod.
const store = () => {
  const s = globalThis[Symbol.for("herdr-file-transfer.v1")] ??= { jobs: [], methods: new Map(), seq: 0 };
  s.drafts ??= new Map();
  return s;
};
// Unsaved edits: JSON [machine, absolute path] -> { text, original }.
const draftKey = (on, path) => JSON.stringify([on ?? null, path]);
const base = path => path.replace(/[\\/]+$/, "").split(/[\\/]/).pop();
// How many transfers the panel lists at once.
const SHOWN = 4;
// How long a finished transfer stays listed, in ms.
const LINGER = 8000;
const SPIN = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
// Each runs as `sh -c <script> <label> <path> [<new path>]`, here or on a machine.
const TAKEN = 'if [ -e "$N" ] || [ -L "$N" ]; then echo "That name is already taken" >&2; exit 1; fi; ';
const MKDIR = `N=$1; ${TAKEN}mkdir -- "$1"`;
const RENAME = `N=$2; ${TAKEN}mv -- "$1" "$2"`;
const DELETE = 'rm -rf -- "$1"';
// The shared value link.js writes when a path is Ctrl-clicked in a terminal.
const OPEN = "file-transfer.open";
const isAbs = path => /^(\/|[A-Za-z]:[\\/])/.test(path);
const EXISTS = 'd=$1; shift; for n; do if [ -e "$d/$n" ] || [ -L "$d/$n" ]; then printf "%s\\n" "$n"; fi; done';

// Saving on a machine: exec has no stdin, so the text goes as arguments, in
// pieces well under Linux's 128 KiB limit on one argument, into a temporary
// file that is then copied over the target. Copying (not moving) keeps the
// file's owner, mode and links.
const SAVE_TMP = 'mktemp "${TMPDIR:-/tmp}/herdr-file-transfer-save.XXXXXX"';
const SAVE_APPEND = 'printf "%s" "$2" >>"$1"';
const SAVE_COPY = 'cat -- "$1" >"$2"; rc=$?; rm -f -- "$1"; exit $rc';
const SAVE_DROP = 'rm -f -- "$1"';
const PIECE = 32768; // UTF-16 units: at most 96 KiB of UTF-8.
const STALE = "changed on disk";

// Writes text to a file whose content was `expected` when it was opened.
// Rejects with an error whose message includes STALE if it changed since.
async function writeText(path, text, expected, on) {
  if (!on) {
    try { await writeTextFile(path, text, expected); }
    catch (e) {
      if ((await readTextFile(path).catch(() => expected)) !== expected) throw new Error(`The file ${STALE} since it was opened`);
      throw e;
    }
    return;
  }
  if ((await readTextFile(path, { on })) !== expected) throw new Error(`The file ${STALE} since it was opened`);
  const run = async (script, args) => {
    const r = await exec("sh", ["-c", script, "file-transfer", ...args], { on, timeout: 120000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || `Cannot save (exit code ${r.code})`);
    return r.stdout.trim();
  };
  const tmp = await run(SAVE_TMP, []);
  if (!tmp.includes("herdr-file-transfer-save.")) throw new Error(`Unexpected answer from the machine: ${tmp}`);
  try {
    for (let at = 0; at < text.length;) {
      let end = Math.min(text.length, at + PIECE);
      // Never split a surrogate pair between two pieces.
      if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1])) end--;
      await run(SAVE_APPEND, [tmp, text.slice(at, end)]);
      at = end;
    }
  } catch (e) { exec("sh", ["-c", SAVE_DROP, "file-transfer", tmp], { on }).catch(() => {}); throw e; }
  await run(SAVE_COPY, [tmp, path]);
  if ((await readTextFile(path, { on })) !== text) throw new Error("The saved file does not match: save again");
}

// Spaces per indent and tabs, as the file already does it.
function indentOf(text) {
  const lines = text.split("\n", 2000);
  if (lines.filter(l => l.startsWith("\t")).length > lines.filter(l => /^ {2}/.test(l)).length) return { tab_size: 4, hard_tabs: true };
  const widths = lines.map(l => /^( +)\S/.exec(l)?.[1].length).filter(Boolean);
  return { tab_size: widths.length && widths.every(w => w % 4 === 0) ? 4 : 2, hard_tabs: false };
}

// Find: the most matches counted, and the search as a RegExp (null for no query).
const MAX_MATCHES = 10000;
function pattern(find, flags = "g") {
  const query = find.query.value();
  if (!query) return null;
  let source = find.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (find.word) source = `\\b(?:${source})\\b`;
  return new RegExp(source, `${flags}m${find.case ? "" : "i"}`);
}
// A regular expression's replacement: $&, $1, $<name>, $$, and \n, \t, \\.
const expand = (m, repl) => repl.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)|\\([nt\\])/g, (s, k, name, esc) =>
  esc ? { n: "\n", t: "\t", "\\": "\\" }[esc] : k === "$" ? "$" : k === "&" ? m[0] : name !== undefined ? m.groups?.[name] ?? "" : m[Number(k)] ?? s);

// The names already taken in a folder, here (on: null) or on a machine.
async function existing(dir, names, on) {
  const r = await exec("sh", ["-c", EXISTS, "exists", dir, ...names], { on });
  if (r.code !== 0) throw new Error(r.stderr || "Cannot look into the destination folder");
  return r.stdout.split("\n").filter(Boolean);
}

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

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
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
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

// A mod pane (this one opened as a pane or tab) has no folder of its own:
// keep showing the folder of the terminal that was focused before it.
const lastCwd = new Map();
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  let cwd = pane?.cwd || f?.cwd;
  if (cwd && space) lastCwd.set(space.id, cwd);
  else if (pane && pane.terminal === null && space) cwd = lastCwd.get(space.id);
  return { cwd: cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;
// Open files at most; past it the oldest without unsaved edits closes.
const MAX_TABS = 20;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class FileTransfer extends View {
  init(_props, cx) {
    this.saved = new Map(); this.tabs = []; this.tab = null;
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.ask = null; this.input = null; this.hover = null; this.width = 368;
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
    cx.timer.every(1000, cx => this.poll(cx));
  }

  // ---- transfers ----------------------------------------------------------

  // How files reach a machine: { method, remote } for transfer.sh.
  async method(on) {
    if (!on) return { method: "local", remote: "-" };
    const s = store(), forced = props()?.method, cached = s.methods.get(on);
    if (!forced && cached && Date.now() - cached.at < 600000) return cached;
    let target = null;
    try {
      const r = await hc(["machine", "ls", "--json"]);
      const machine = JSON.parse(r.stdout).machines?.find(m => m.name === on);
      if (machine && !machine.via && typeof machine.target === "string") target = machine.target;
    } catch {}
    let method = "hc";
    if (["rsync", "ssh", "hc"].includes(forced)) method = forced;
    else if (target) {
      const r = await exec("sh", [script(), "probe", target], { timeout: 45000 });
      if (["rsync", "ssh"].includes(r.stdout.trim())) method = r.stdout.trim();
    }
    if (!target) method = "hc";
    const found = { method, remote: method === "hc" ? on : target, at: Date.now() };
    if (!forced) s.methods.set(on, found);
    return found;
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
    const dest = folder ? `${context.cwd}/${folder}` : context.cwd, on = context.on;
    const names = paths.map(base), where = folder || base(context.cwd) || "/";
    const label = names.length === 1 ? names[0] : `${names.length} items`;
    const job = { dir: "up", on, dest, srcs: paths, label, where };
    this.closeAsk();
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

  // A file or folder of the shown tree ("" is the whole folder) into a folder picked here.
  download(path, cx) {
    const context = this.context;
    if (!this.canTransfer() || !context?.cwd) return;
    const src = this.full(path), on = path && path === this.file ? this.fileOn : context.on, label = base(src) || "/";
    this.closeAsk();
    cx.spawn(async cx => {
      let job = { dir: "down", on, srcs: [src], label, where: "" };
      try {
        const dest = await pickFolder({ prompt: "Download here" });
        if (!dest) return;
        job = { ...job, dest, where: dest };
        const taken = await existing(dest, [label], null);
        if (taken.length) this.ask = { kind: "replace", job, text: `"${label}" is already in ${base(dest) || dest}. Replace?` };
        else this.start(job, cx);
      } catch (e) { this.problem(job, e, cx); }
      finally { cx.notify(); }
    });
  }

  pick(kind, folder, cx) {
    this.closeAsk();
    cx.spawn(async cx => {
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
        const { method, remote } = await this.method(spec.on);
        job.method = method;
        const r = await exec("sh", [script(), "start", job.dirOf, method, spec.dir, remote, spec.dest, ...spec.srcs]);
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
    if (up && this.context) { this.context.catchUp = true; this.refresh(cx); }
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

  // ---- the tree -----------------------------------------------------------

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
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
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, ...this.stashTabs() });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.tabs = saved?.tabs ?? []; this.tab = null; this.error = null; this.limited = false;
      this.loading = false; this.closeAsk();
      if (saved?.active && this.tabs.includes(saved.active)) this.activate(saved.active, cx);
      // A Ctrl-click also moves the focus: the file it asked for wins over what was saved.
      if (this.linked && Date.now() < this.linked.until) this.applyLink(cx);
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else this.open(path, cx);
    cx.notify();
  }

  // Expands a folder of the tree and loads what is in it.
  open(path, cx) {
    this.folders.add(path);
    if (this.entries.has(path) || this.pending.has(path)) return;
    const context = this.context;
    this.pending.add(path);
    cx.spawn(async cx => {
      try { await this.loadFolder(path, context); }
      catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
    });
  }

  // A path of the tree ("" is its root) as an absolute path. A file opened
  // from a terminal link outside the tree already is one.
  full(path) { return !path ? this.root : isAbs(path) ? path : `${this.root}/${path}`; }

  // ---- terminal links -----------------------------------------------------

  // link.js leaves the Ctrl-clicked path in a shared value; every copy sees it.
  openLinked(cx) {
    const req = shared(OPEN);
    if (!req || typeof req !== "object" || req.id === this.linkId) return;
    this.linkId = req.id;
    // Shared values are kept across restarts: an old click is not a request.
    if (typeof req.path !== "string" || Date.now() - req.at > 15000) return;
    this.linked = { req, until: Date.now() + 1500 };
    this.applyLink(cx);
  }

  applyLink(cx) {
    const { path, on = null, line, dir } = this.linked.req;
    const root = this.root?.replace(/\/+$/, "") ?? null;
    if (root !== null && on === (this.on ?? null) && path.startsWith(root + "/")) {
      // In the tree: open the folders above it, so going back shows where it is.
      const rel = path.slice(root.length + 1), parts = rel.split("/");
      for (let i = 1; i < parts.length + (dir ? 1 : 0); i++) this.open(parts.slice(0, i).join("/"), cx);
      this.show(dir ? null : rel, cx, { line });
    } else if (!dir) this.show(path, cx, { on, line });
  }

  // ---- new folder, rename, delete -----------------------------------------

  closeAsk() { this.input?.release(); this.input = null; this.ask = null; }

  // The row's menu: what can be done with this file or folder.
  // From a tab (tab: true) it only copies and adds: renaming is the tree's.
  askActions(path, dir, cx, { tab = false } = {}) {
    if (!this.root && !isAbs(path)) return;
    this.closeAsk();
    this.ask = { kind: "actions", path, dir, tab, name: base(path), text: base(path) };
    cx.notify();
  }

  // A path of the tree as the agents beside it read it: from the folder they
  // run in (the tree's root), or whole when it is outside it.
  relative(path) { return isAbs(path) ? path : path || "."; }

  copyPath(text, cx) {
    cx.write_to_clipboard(text);
    notify({ title: "Copied", body: text, level: "success", timeout: 2000 });
    this.closeAsk(); cx.notify();
  }

  // Types "@path " into the chat of the current tab: the agent focused last
  // there, else the focused terminal. Herdr has no way to type text into a
  // terminal, so it goes through the clipboard, which is put back after.
  addToChat(path, cx) {
    const f = focused(), here = agents().filter(a => a.tab === f?.tab);
    const agent = here.find(a => a.address === f?.terminal) ?? here.find(a => a.focused) ?? [...here].sort((a, b) => b.seq - a.seq)[0];
    const terminal = agent?.address ?? f?.terminal;
    this.closeAsk(); cx.notify();
    if (!terminal) { notify({ title: "No chat to add to", body: "Open an agent or a terminal in this tab first.", level: "warning" }); return; }
    const rel = this.relative(path), text = `@${/\s/.test(rel) ? `"${rel}"` : rel} `;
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

  // Asks for a name: a new folder's (ask.kind "mkdir") or a new one for ask.path ("rename").
  askName(ask, value, cx) {
    if (!this.canTransfer() || !this.root) return;
    this.closeAsk();
    this.input = InputState.new({ value, placeholder: "Name" });
    // Like a file manager: the name is selected, its extension is not.
    const dot = ask.dir ? -1 : value.lastIndexOf(".");
    if (value) this.input.set_selected_range({ start: 0, end: dot > 0 ? dot : value.length });
    this.input.on("change", (_e, cx) => { if (this.ask?.error) this.ask.error = null; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.submitName(cx));
    this.input.focus();
    // The paths are fixed now, so a change of folder while asking cannot redirect it.
    this.ask = { ...ask, on: this.on, target: this.full(ask.path) };
    cx.notify();
  }

  askDelete(path, dir, cx) {
    if (!path || !this.root) return;
    this.closeAsk();
    this.ask = { kind: "delete", path, dir, on: this.on, target: this.full(path),
      text: `Delete "${base(path)}"${dir ? " and everything in it" : ""}? This cannot be undone.` };
    cx.notify();
  }

  submitName(cx) {
    const ask = this.ask;
    if (!ask || !this.input || ask.busy) return;
    const name = this.input.value().trim();
    if (!name || name === "." || name === ".." || /[\/\0]/.test(name)) { ask.error = "A name cannot be empty, . or .. and cannot contain /"; cx.notify(); return; }
    if (ask.kind === "rename") {
      if (name === base(ask.path)) { this.closeAsk(); cx.notify(); return; }
      const parent = ask.path.includes("/") ? ask.path.slice(0, ask.path.lastIndexOf("/")) : "";
      const to = parent ? `${parent}/${name}` : name;
      this.act(ask, RENAME, [ask.target, `${ask.target.slice(0, ask.target.lastIndexOf("/"))}/${name}`], () => this.moved(ask.path, to), cx);
    } else {
      this.act(ask, MKDIR, [`${ask.target}/${name}`], cx => { if (ask.path) this.open(ask.path, cx); }, cx);
    }
  }

  // Runs one of the scripts where the folder is; the question stays open with the error if it fails.
  act(ask, script, args, done, cx) {
    const context = this.context;
    ask.busy = true; ask.error = null;
    cx.spawn(async cx => {
      try {
        const r = await exec("sh", ["-c", script, "file-transfer", ...args], { on: ask.on, timeout: 600000 });
        if (r.code !== 0) throw new Error(r.stderr.trim() || `Failed (exit code ${r.code})`);
        if (this.ask === ask) this.closeAsk();
        if (this.context === context) { done(cx); context.catchUp = true; this.refresh(cx); }
      } catch (e) {
        ask.busy = false; ask.error = String(e?.message ?? e).slice(0, 300);
        if (this.ask !== ask) notify({ title: "File Transfer", body: ask.error, level: "error" });
      } finally { cx.notify(); }
    });
    cx.notify();
  }

  // A path of the tree was renamed (to) or deleted (to: null): what was open under it follows.
  moved(from, to) {
    const under = path => path === from || path.startsWith(from + "/");
    for (const folder of [...this.folders]) if (under(folder)) {
      this.folders.delete(folder); this.entries.delete(folder);
      if (to !== null) this.folders.add(to + folder.slice(from.length));
    }
    // Open tabs follow: a renamed file keeps its tab (and draft), a deleted one loses it.
    for (const tab of [...this.tabs]) if (!isAbs(tab.path) && tab.on === this.on && under(tab.path)) {
      const drafts = store().drafts, old = draftKey(tab.on, this.full(tab.path)), draft = drafts.get(old);
      drafts.delete(old);
      if (to === null) this.dropTab(tab);
      else {
        tab.path = to + tab.path.slice(from.length);
        if (draft) drafts.set(draftKey(tab.on, this.full(tab.path)), draft);
      }
    }
  }

  // ---- open files: tabs ---------------------------------------------------

  // The shown tab's file: a path of the tree, or absolute for a file outside it.
  get file() { return this.tab?.path ?? null; }
  get fileOn() { return this.tab ? this.tab.on : this.on; }
  get code() { return this.tab?.code ?? null; }
  get original() { return this.tab?.original ?? null; }
  get readonly() { return this.tab?.readonly ?? null; }
  get saving() { return Boolean(this.tab?.saving); }
  get fileError() { return this.tab?.error ?? null; }

  // Opens a file in a tab and shows it (path null: back to the tree, tabs stay
  // open). A single click opens a preview tab, which the next one replaces;
  // `pin` (a double click) or an edit keeps it.
  show(path, cx, { on = this.on, line, pin = false } = {}) {
    if (!path) { this.tab = null; return; }
    let tab = this.tabs.find(x => x.path === path && x.on === (on ?? null));
    if (!tab) {
      tab = { path, on: on ?? null, preview: !pin, code: null, original: null, readonly: null, saving: false, error: null, loading: false };
      const preview = pin ? -1 : this.tabs.findIndex(x => x.preview && !this.dirty(x));
      if (preview >= 0) { this.release(this.tabs[preview]); this.tabs.splice(preview, 1, tab); }
      else this.tabs.splice(this.tab ? this.tabs.indexOf(this.tab) + 1 : this.tabs.length, 0, tab);
      // Too many: the oldest tab without unsaved edits goes.
      if (this.tabs.length > MAX_TABS) { const old = this.tabs.find(x => x !== tab && !this.dirty(x)); if (old) this.dropTab(old); }
    } else if (pin) tab.preview = false;
    this.activate(tab, cx, { line });
  }

  activate(tab, cx, { line } = {}) {
    this.tab = tab;
    if (!cx) return;
    if (!tab.code) { if (!tab.loading) this.load(tab, cx, line); return; }
    if (line >= 1) this.selectLine(tab, line);
    else if (!this.dirty(tab)) this.recheck(tab, cx);
    if (this.find) { if (tab.readonly) this.find.replace = false; this.search(null); }
  }

  // A text file opens in an editor; edits are kept as a draft until saved or discarded.
  load(tab, cx, line) {
    const target = this.full(tab.path), id = draftKey(tab.on, target);
    tab.loading = true; tab.error = null;
    cx.spawn(async cx => {
      try {
        const draft = store().drafts.get(id);
        const disk = draft ? draft.original : await readTextFile(target, { on: tab.on });
        if (!this.tabs.includes(tab) || tab.code) return;
        if (disk === null) { tab.error = "This file is no longer available"; return; }
        if (disk.includes("\0")) { tab.error = "Binary file · no text preview"; return; }
        // Saving these would damage them, so they are only shown.
        tab.readonly = disk.length > 400000 ? "Read-only · too large to edit here"
          : disk.includes("�") ? "Read-only · not valid UTF-8" : null;
        const text = draft?.text ?? disk, t = theme(), ext = tab.path.includes(".") ? tab.path.split(".").pop() : "txt";
        tab.original = disk;
        tab.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: Boolean(tab.readonly), ...indentOf(text),
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
        tab.code.on("change", (_e, cx) => this.edited(tab, cx));
        if (line >= 1) this.selectLine(tab, line);
        if (this.find && this.tab === tab) { if (tab.readonly) this.find.replace = false; this.search(null); }
      } catch { if (this.tabs.includes(tab)) tab.error = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { tab.loading = false; cx.notify(); }
    });
  }

  // Select the line a terminal link named (path:line), which also brings it into view.
  selectLine(tab, line) {
    const lines = tab.code.value().split("\n"), at = Math.min(line, lines.length) - 1;
    const start = lines.slice(0, at).reduce((n, l) => n + l.length + 1, 0);
    tab.code.set_selected_range({ start, end: start + lines[at].length });
  }

  // A tab shown again without edits picks up what changed on disk meanwhile.
  recheck(tab, cx) {
    if (tab.readonly || tab.checking) return;
    tab.checking = true;
    cx.spawn(async cx => {
      try {
        const disk = await readTextFile(this.full(tab.path), { on: tab.on });
        if (typeof disk !== "string" || disk === tab.original || !tab.code || this.dirty(tab) || disk.includes("\0") || disk.length > 400000) return;
        const at = tab.code.selected_range().start;
        tab.original = disk;
        tab.code.set_value(disk);
        tab.code.set_selected_range({ start: Math.min(at, disk.length), end: Math.min(at, disk.length) });
        if (this.find && this.tab === tab) this.search(null);
      } catch {} finally { tab.checking = false; cx.notify(); }
    });
  }

  release(tab) { tab.code?.release(); tab.code = null; }

  // Removes a tab; if it was shown, its neighbour (or the tree) is shown instead.
  dropTab(tab, cx) {
    const at = this.tabs.indexOf(tab);
    if (at < 0) return;
    this.release(tab);
    this.tabs.splice(at, 1);
    if (this.tab === tab) {
      const next = this.tabs[at] ?? this.tabs[at - 1] ?? null;
      if (next) this.activate(next, cx); else this.tab = null;
    }
  }

  // ✕ on a tab; with unsaved edits, asks first.
  closeTab(tab, cx) {
    if (this.dirty(tab)) {
      this.closeAsk();
      if (this.tab !== tab) this.activate(tab, cx);
      this.ask = { kind: "unsaved", tab, text: `Save your changes to "${base(tab.path)}"?` };
    } else this.dropTab(tab, cx);
    cx.notify();
  }

  // Leaving a folder: its tabs are kept for coming back, without their editors (drafts keep the edits).
  stashTabs() {
    for (const tab of this.tabs) { this.release(tab); tab.loading = false; tab.saving = false; }
    return { tabs: this.tabs, active: this.tab };
  }

  // The editor's text as it would be saved. Line endings stay as the file had them.
  text(tab = this.tab) {
    const value = tab.code.value();
    return /\r\n/.test(tab.original) && !value.includes("\r") ? value.replace(/\n/g, "\r\n") : value;
  }

  edited(tab, cx) {
    if (!tab.code || tab.original === null) return;
    const drafts = store().drafts, id = draftKey(tab.on, this.full(tab.path)), text = this.text(tab);
    if (text === tab.original) drafts.delete(id);
    else { drafts.set(id, { text, original: tab.original }); tab.preview = false; }
    if (this.find && this.tab === tab) this.search(null);
    cx.notify();
  }

  // ---- find and replace ---------------------------------------------------

  // Opens the find bar (with the replace row when `replace`). A selection on
  // one line becomes the search, as in VS Code.
  openFind(replace, cx) {
    if (!this.code) return;
    const f = this.find ??= this.newFind();
    f.replace = replace && !this.readonly;
    const r = this.code.selected_range(), selected = this.code.value().slice(r.start, r.end);
    if (selected && !selected.includes("\n")) f.query.set_value(selected);
    f.origin = r.start;
    const field = f.replace && f.query.value() ? f.repl : f.query;
    field.set_selected_range({ start: 0, end: field.value().length });
    field.focus();
    this.search(cx, { reveal: true });
  }

  newFind() {
    const f = { query: InputState.new({ placeholder: "Find" }), repl: InputState.new({ placeholder: "Replace" }),
      replace: false, case: false, word: false, regex: false, matches: [], at: -1, error: null, note: null, origin: 0, shiftAt: 0 };
    f.query.on("change", (_e, cx) => this.search(cx, { reveal: true }));
    // Enter goes to the next match; Shift+Enter (seen first by the bar's key handler) to the previous one.
    f.query.on("submit", (_e, cx) => { if (Date.now() - f.shiftAt > 100) this.go(1, cx); });
    f.repl.on("submit", (_e, cx) => this.replaceOne(cx));
    return f;
  }

  closeFind(cx) {
    this.find?.query.release(); this.find?.repl.release(); this.find = null;
    this.code?.focus();
    cx.notify();
  }

  // Finds every match in the editor. `reveal` selects the first one from where the search began.
  search(cx, { reveal = false } = {}) {
    const f = this.find;
    if (!f) return;
    f.matches = []; f.at = -1; f.error = null; f.note = null;
    if (this.code) {
      let re = null;
      try { re = pattern(f); } catch { f.error = "Invalid regular expression"; }
      if (re) for (const m of this.code.value().matchAll(re)) {
        if (!m[0]) continue; // An empty match cannot be selected or replaced.
        f.matches.push({ start: m.index, end: m.index + m[0].length });
        if (f.matches.length >= MAX_MATCHES) break;
      }
      const from = reveal ? f.origin : this.code.selected_range().start;
      if (f.matches.length) f.at = Math.max(0, f.matches.findIndex(m => m.start >= from));
      if (reveal && f.at >= 0) this.code.set_selected_range(f.matches[f.at]);
    }
    cx?.notify();
  }

  // The next (1) or previous (-1) match from the editor's selection, wrapping around.
  go(step, cx) {
    const f = this.find;
    if (!f || !this.code || !f.matches.length) return;
    const r = this.code.selected_range(), n = f.matches.length;
    let i = step > 0 ? f.matches.findIndex(m => m.start >= r.end && !(m.start === r.start && m.end === r.end)) : f.matches.findLastIndex(m => m.end <= r.start);
    if (i < 0) i = step > 0 ? 0 : n - 1;
    f.at = i; f.note = null;
    this.code.set_selected_range(f.matches[i]);
    cx.notify();
  }

  // Replaces the selected match and selects the next one. With no match selected, selects one first.
  replaceOne(cx) {
    const f = this.find;
    if (!f || !this.code || this.readonly || !f.matches.length) return;
    const r = this.code.selected_range(), hit = f.matches.findIndex(m => m.start === r.start && m.end === r.end);
    if (hit < 0) { this.go(1, cx); return; }
    let text = f.repl.value();
    if (f.regex) {
      const re = pattern(f, "y");
      re.lastIndex = r.start;
      const m = re.exec(this.code.value());
      if (!m) { this.search(cx); return; }
      text = expand(m, text);
    }
    this.code.replace(text);
    this.edited(this.tab, cx);
    f.origin = r.start + text.length;
    this.search(cx, { reveal: true });
  }

  // Replaces every match as one edit: a single Undo brings them all back.
  replaceAll(cx) {
    const f = this.find;
    if (!f || !this.code || this.readonly || !f.matches.length) return;
    const re = pattern(f), repl = f.repl.value(), before = this.code.value();
    let count = 0;
    const after = before.replace(re, (...a) => {
      const groups = typeof a.at(-1) === "object" ? a.pop() : undefined;
      a.splice(-2);
      if (!a[0]) return "";
      count++;
      return f.regex ? expand(Object.assign(a, { groups }), repl) : repl;
    });
    if (after === before) return;
    this.code.set_selected_range({ start: 0, end: before.length });
    this.code.replace(after);
    this.code.set_selected_range({ start: 0, end: 0 });
    this.edited(this.tab, cx);
    this.search(null);
    f.note = `Replaced ${count}`;
    cx.notify();
  }

  flip(option, cx) {
    this.find[option] = !this.find[option];
    this.search(cx, { reveal: true });
  }

  findBar(t) {
    const f = this.find, n = f.matches.length, query = f.query.value();
    const status = f.error ?? f.note ?? (!query ? "" : n ? `${f.at + 1} of ${n >= MAX_MATCHES ? `${MAX_MATCHES}+` : n}` : "No results");
    const toggle = (id, label, tip, on, act) => h_flex().id(id).h(20).px(4).flex_none().items_center().rounded(4).border_1().cursor_pointer()
      .text_size(11).border_color(on ? t.accent : t.background).bg(on ? t.raised : t.background).text_color(on ? t.foreground : t.muted)
      .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
    const field = (state, id, extra) => h_flex().id(id).flex_1().min_w(0).h(26).pl(6).pr(3).gap(2).items_center().rounded(6).border_1()
      .border_color(id === "find-query" && f.error ? t.ansi1 : t.input).bg(t.background)
      .child(Input.new(state).flex_1().min_w(0).text_size(12).text_color(t.foreground))
      .children(extra);
    const text = (id, label, look, act) => h_flex().id(id).h(26).px(8).flex_none().items_center().rounded(6).border_1().cursor_pointer().text_size(12)
      .border_color(t.input).bg(t.raised).text_color(n ? t.foreground : t.dim).hover(s => s.opacity(0.88))
      .on_click((_e, cx) => { cx.stop_propagation(); act(cx); }).child(label);
    const replaceKey = window()?.platform === "macos" ? "⌥⌘F" : "Ctrl+H";
    return v_flex().id("find").flex_none().px(8).py(6).gap(6).border_b(1).border_color(t.border).bg(t.surface)
      .on_key_down((e, cx) => {
        if (e.keystroke === "shift-enter") { f.shiftAt = Date.now(); cx.stop_propagation(); this.go(-1, cx); }
        else if (e.keystroke === "cmd-enter" && f.replace) { cx.stop_propagation(); this.replaceAll(cx); }
      })
      .child(h_flex().gap(4).items_center()
        .when(!this.readonly, el => el.child(h_flex().id("find-more").size(20).flex_none().items_center().justify_center().rounded(4).cursor_pointer().hover(s => s.bg(t.raised))
          .tooltip(f.replace ? "Hide replace" : `Replace (${replaceKey})`).on_click((_e, cx) => { f.replace = !f.replace; if (f.replace) f.repl.focus(); cx.notify(); })
          .child(svg(icon(f.replace ? "chevron-down" : "chevron-right")).size(12).text_color(t.dim))))
        .child(field(f.query, "find-query", [
          toggle("find-case", "Aa", "Match case", f.case, cx => this.flip("case", cx)),
          toggle("find-word", "ab", "Whole word", f.word, cx => this.flip("word", cx)),
          toggle("find-regex", ".*", "Regular expression", f.regex, cx => this.flip("regex", cx)),
        ]))
        .child(div().flex_none().min_w(44).text_right().text_size(11).text_color(f.error || (query && !n) ? t.ansi1 : t.dim).child(status))
        .child(this.button("find-prev", "arrow-up", "Previous match (Shift+Enter)", t, cx => this.go(-1, cx)))
        .child(this.button("find-next", "arrow-down", "Next match (Enter)", t, cx => this.go(1, cx)))
        .child(this.button("find-close", "close", "Close (Esc)", t, cx => this.closeFind(cx))))
      .when(f.replace && !this.readonly, el => el.child(h_flex().gap(4).items_center()
        .child(div().w(20).flex_none())
        .child(field(f.repl, "find-repl", []))
        .child(text("find-replace", "Replace", false, cx => this.replaceOne(cx)))
        .child(text("find-all", "All", false, cx => this.replaceAll(cx)))));
  }

  dirty(tab = this.tab) { return Boolean(tab && tab.original !== null && store().drafts.has(draftKey(tab.on, this.full(tab.path)))); }

  save(cx, { tab = this.tab, force = false, then } = {}) {
    if (!tab?.code || tab.readonly || tab.saving || !this.dirty(tab)) { if (tab && !this.dirty(tab)) then?.(cx); return; }
    const path = tab.path, on = tab.on, target = this.full(path), id = draftKey(on, target);
    const text = this.text(tab), context = this.context;
    tab.saving = true;
    if (this.ask?.kind === "stale" || this.ask?.kind === "unsaved") this.closeAsk();
    cx.spawn(async cx => {
      try {
        // Overwrite: compare against what is there now, so only this one save ignores the change.
        const expected = force ? await readTextFile(target, { on }) : tab.original;
        await writeText(target, text, expected, on);
        const drafts = store().drafts;
        if (drafts.get(id)?.text === text) drafts.delete(id);
        else if (drafts.has(id)) drafts.get(id).original = text;
        tab.original = text;
        if (this.context === context) { context.catchUp = true; this.refresh(cx); }
        then?.(cx);
      } catch (e) {
        const message = String(e?.message ?? e).slice(0, 300);
        if (this.tab !== tab) notify({ title: `Cannot save ${base(path)}`, body: message, level: "error" });
        else if (message.includes(STALE)) this.ask = { kind: "stale", text: `"${base(path)}" ${STALE} since you opened it. Keep your version or the one on disk?` };
        else this.ask = { kind: "save-error", text: `Cannot save "${base(path)}"`, error: message };
      } finally { tab.saving = false; cx.notify(); }
    });
    cx.notify();
  }

  // Drops the edits and shows the file as it is on disk.
  revert(cx) {
    const tab = this.tab;
    if (!tab) return;
    store().drafts.delete(draftKey(tab.on, this.full(tab.path)));
    this.closeAsk();
    this.release(tab);
    this.load(tab, cx);
    cx.notify();
  }

  // Back to the tree; the tabs stay open.
  back(cx) {
    this.closeAsk();
    this.show(null);
    cx.notify();
  }

  tabBar(t) {
    // Two open files with the same name also show their folder.
    const names = this.tabs.map(tab => base(tab.path));
    return h_flex().id("tabs").h(32).flex_none().px(4).gap(2).items_end().overflow_x_scroll().border_b(1).border_color(t.border).bg(t.surface)
      .children(this.tabs.map((tab, i) => {
        const shown = tab === this.tab, dirty = this.dirty(tab), hovered = this.hoverTab === tab;
        const parts = tab.path.split(/[\\/]/), name = names[i];
        const label = names.filter(n => n === name).length > 1 ? `${name} · ${parts.length > 1 ? parts.at(-2) : base(this.root ?? "") || "/"}` : name;
        const id = `tab-${i}-${tab.on ?? ""}-${tab.path}`;
        return h_flex().id(id).h(28).flex_none().max_w(200).pl(10).pr(4).gap(4).items_center().rounded_t(6).cursor_pointer().text_size(12)
          .bg(shown ? t.background : t.surface).text_color(shown ? t.foreground : t.muted)
          .when(shown, el => el.border_1().border_b(0).border_color(t.border))
          .hover(s => s.text_color(t.foreground))
          .tooltip(`${this.full(tab.path)}${tab.preview ? " · preview: edit or double-click to keep it open" : ""}`)
          .on_click((e, cx) => { if (e.click_count >= 2) tab.preview = false; this.closeAsk(); this.activate(tab, cx); cx.notify(); })
          .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.closeTab(tab, cx); })
          .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.askActions(tab.path, false, cx, { tab: true }); })
          .on_hover((over, cx) => { if (over) this.hoverTab = tab; else if (this.hoverTab === tab) this.hoverTab = null; cx.notify(); })
          .child(div().min_w(0).truncate().when(tab.preview, el => el.italic()).child(label))
          // ● for unsaved edits, ✕ under the pointer, as in VS Code.
          .child(dirty && !hovered
            ? h_flex().size(18).flex_none().items_center().justify_center().text_size(10).text_color(t.accent).child("●")
            : h_flex().id(`${id}-x`).size(18).flex_none().items_center().justify_center().rounded(4).hover(s => s.bg(t.raised))
              .opacity(shown || hovered ? 1 : 0).tooltip(dirty ? "Close (unsaved changes)" : "Close")
              .on_click((_e, cx) => { cx.stop_propagation(); this.closeTab(tab, cx); })
              .child(svg(icon("close")).size(11).text_color(t.muted)));
      }));
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      const hovered = this.hover === path && this.canTransfer();
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(hovered ? 4 : 8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((e, cx) => entry.dir ? this.toggle(path, cx) : (this.show(path, cx, { pin: e.click_count >= 2 }), cx.notify()))
        .on_hover((over, cx) => { if (over) this.hover = path; else if (this.hover === path) this.hover = null; cx.notify(); })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.askActions(path, entry.dir, cx); })
        // Dropped on a folder: into it. Dropped on a file: beside it.
        .on_drop((e, cx) => { cx.stop_propagation(); this.dropped = Date.now(); this.upload(e.paths, entry.dir ? path : prefix, cx); })
        .child(entry.dir ? svg(`mods/${MOD}/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/${MOD}/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(!entry.dir && store().drafts.has(draftKey(this.on, `${this.root}/${path}`)), el => el.child(div().id(`draft-${path}`).text_size(10).text_color(t.accent).tooltip("Unsaved changes").child("●")))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark)))
        .when(hovered && entry.dir, el => el.child(this.button(`up-${path}`, "upload", `Upload into ${entry.name}`, t, cx => this.askUpload(path, cx))))
        .when(hovered, el => el.child(this.button(`down-${path}`, "download", `Download ${entry.name}`, t, cx => this.download(path, cx)))
          .child(this.button(`more-${path}`, "more", "Copy path, add to chat, rename…", t, cx => this.askActions(path, entry.dir, cx)))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  askUpload(folder, cx) {
    const name = folder ? base(folder) : base(this.root ?? "") || "/";
    this.closeAsk();
    this.ask = { kind: "upload", folder, text: `Upload into ${name}` };
    cx.notify();
  }

  // An icon-only control. Its click never reaches the row under it.
  button(id, name, tip, t, act) {
    return h_flex().id(id).size(22).flex_none().items_center().justify_center().rounded(5).cursor_pointer().hover(s => s.bg(t.raised))
      .tooltip(tip).on_click((_e, cx) => { cx.stop_propagation(); act(cx); })
      .child(svg(icon(name)).size(13).text_color(t.muted));
  }

  // The question above the transfers: what to upload, whether to replace or
  // delete, what to do with a row, or a name to type.
  askBar(t) {
    const ask = this.ask, busy = Boolean(ask.busy);
    const choice = (id, label, look, act) => h_flex().id(id).h(26).px(10).flex_none().items_center().rounded(6).border_1().cursor_pointer().text_size(12)
      .border_color(look === "danger" ? t.ansi1 : look ? t.solid : t.input).bg(look === "danger" ? t.ansi1 : look ? t.solid : t.raised)
      .text_color(look === "danger" ? t.background : look ? t.solid_foreground : t.foreground)
      .hover(s => s.opacity(0.88)).on_click((_e, cx) => { if (!busy) act(cx); }).child(label);
    let buttons = h_flex().flex_wrap().gap(6).justify_end().child(choice("ask-cancel", "Cancel", false, cx => { this.closeAsk(); cx.notify(); }));
    if (ask.kind === "upload") buttons = buttons
      .child(choice("ask-folder", "Folder…", false, cx => this.pick("folder", ask.folder, cx)))
      .child(choice("ask-files", "Files…", true, cx => this.pick("files", ask.folder, cx)));
    else if (ask.kind === "replace") buttons = buttons.child(choice("ask-replace", "Replace", true, cx => { this.closeAsk(); this.start(ask.job, cx); }));
    else if (ask.kind === "actions") buttons = buttons
      .child(choice("ask-copy-rel", "Copy relative path", false, cx => this.copyPath(this.relative(ask.path), cx)))
      .child(choice("ask-copy-full", "Copy path", false, cx => this.copyPath(this.full(ask.path), cx)))
      .child(choice("ask-chat", "Add to chat", true, cx => this.addToChat(ask.path, cx)))
      .when(this.canTransfer() && !ask.tab && ask.dir, el => el.child(choice("ask-mkdir", "New folder", false, cx => this.askName({ kind: "mkdir", path: ask.path, text: `New folder in ${ask.name}` }, "", cx))))
      .when(this.canTransfer() && !ask.tab, el => el
        .child(choice("ask-rename", "Rename", false, cx => this.askName({ kind: "rename", path: ask.path, dir: ask.dir, text: `Rename ${ask.name}` }, ask.name, cx)))
        .child(choice("ask-delete", "Delete", false, cx => this.askDelete(ask.path, ask.dir, cx))));
    else if (ask.kind === "unsaved") buttons = buttons
      .child(choice("ask-discard", "Discard", false, cx => { store().drafts.delete(draftKey(ask.tab.on, this.full(ask.tab.path))); this.closeAsk(); this.dropTab(ask.tab, cx); cx.notify(); }))
      .child(choice("ask-save-leave", "Save", true, cx => this.save(cx, { tab: ask.tab, then: cx => { this.dropTab(ask.tab, cx); cx.notify(); } })));
    else if (ask.kind === "stale") buttons = buttons
      .child(choice("ask-reload", "Use the disk's", false, cx => this.revert(cx)))
      .child(choice("ask-overwrite", "Keep mine", true, cx => this.save(cx, { force: true })));
    else if (ask.kind === "save-error") buttons = buttons.child(choice("ask-retry", "Try again", true, cx => { this.closeAsk(); this.save(cx); }));
    else if (ask.kind === "delete") buttons = buttons.child(choice("ask-delete-yes", busy ? "Deleting…" : "Delete", "danger", cx => this.act(ask, DELETE, [ask.target], () => this.moved(ask.path, null), cx)));
    else buttons = buttons.child(choice("ask-save", busy ? "Working…" : ask.kind === "mkdir" ? "Create" : "Rename", true, cx => this.submitName(cx)));
    return v_flex().id("ask").flex_none().p(10).gap(8).border_t(1).border_color(t.border).bg(t.surface)
      .on_key_down((e, cx) => { if (e.key === "escape") { this.closeAsk(); cx.stop_propagation(); cx.notify(); } })
      .child(div().text_size(12).child(ask.text))
      .when(Boolean(this.input) && (ask.kind === "mkdir" || ask.kind === "rename"), el => el.child(
        Input.new(this.input).h(30).px(8).rounded(6).border_1().border_color(t.accent).bg(t.background).text_size(12).text_color(t.foreground)))
      .when(Boolean(ask.error), el => el.child(div().text_size(11).text_color(t.ansi1).child(ask.error)))
      .child(buttons);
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

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    this.openLinked(cx);
    const t = theme();
    // A file outside the tree shows the end of its path: the start is the least telling part.
    const shownFile = this.file && isAbs(this.file) ? `…/${this.file.split(/[\\/]/).slice(-2).join("/")}` : this.file;
    const font = this.code ? settings() : null;
    const jobs = store().jobs, can = this.canTransfer() && Boolean(this.root);
    const dirty = this.dirty(), editing = Boolean(this.code) && !this.readonly;
    const saveKey = window()?.platform === "macos" ? "⌘S" : "Ctrl+S";
    return v_flex().id("file-transfer").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .on_size_change((size, cx) => { const width = size.width / (Number(settings().zoom) || 1); if (width !== this.width) { this.width = width; cx.notify(); } })
      // "cmd" is the platform key everywhere: Cmd+S on macOS, Ctrl+S elsewhere.
      // Find and replace use VS Code's keys: Cmd+F; Cmd+Alt+F on macOS, Ctrl+H elsewhere; Cmd+G or F3 for the next match.
      .on_key_down((e, cx) => {
        if (!this.file) return;
        const k = e.keystroke, mac = window()?.platform === "macos";
        const act = k === "cmd-s" ? () => this.save(cx)
          : k === "cmd-f" ? () => this.openFind(false, cx)
          : k === (mac ? "cmd-alt-f" : "cmd-h") ? () => this.openFind(true, cx)
          : !this.find ? null
          : k === "cmd-g" || k === "f3" ? () => this.go(1, cx)
          : k === "cmd-shift-g" || k === "shift-f3" ? () => this.go(-1, cx)
          : k === "escape" ? () => this.closeFind(cx) : null;
        if (act) { cx.stop_propagation(); act(); }
      })
      .child(h_flex().h(42).flex_none().pl(14).pr(10).gap(8).items_center().border_b(1).border_color(t.border)
        .when(Boolean(this.file), el => el.child(div().id("files-back").w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => this.back(cx)).child("←")))
        .child(div().font_semibold().child("Files"))
        .child(div().id("files-where").flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim)
          .when(Boolean(this.file), el => el.tooltip(this.full(this.file) ?? ""))
          .child(shownFile ?? this.root?.split(/[\\/]/).pop() ?? ""))
        .when(dirty, el => el.child(div().id("files-dirty").flex_none().text_size(10).text_color(t.accent).tooltip("Unsaved changes").child("●")))
        .when(editing && (dirty || this.saving), el => el.child(this.saving
          ? div().flex_none().w(22).text_color(t.dim).frames(SPIN, 90)
          : this.button("head-save", "save", `Save (${saveKey})`, t, cx => this.save(cx))))
        .when(can, el => el.child(h_flex().flex_none().gap(2)
          .when(!this.file, el => el
            .child(this.button("head-mkdir", "folder-plus", "New folder", t, cx => this.askName({ kind: "mkdir", path: "", text: `New folder in ${base(this.root) || "/"}` }, "", cx)))
            .child(this.button("head-up", "upload", "Upload into this folder", t, cx => this.askUpload("", cx))))
          .child(this.button("head-down", "download", this.file ? `Download ${base(this.file)}` : "Download this folder", t, cx => this.download(this.file ?? "", cx))))))
      .when(this.tabs.length > 0, el => el.child(this.tabBar(t)))
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
        // Dropped beside the rows: into the folder shown. A row's own drop comes first.
        .on_drop((e, cx) => { if (Date.now() - (this.dropped ?? 0) > 200) this.upload(e.paths, "", cx); })
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file && this.code && this.find), el => el.child(this.findBar(t)))
      .when(Boolean(this.file), el => el.child(this.code
        ? Editor.new(this.code).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0)
        : div().flex_1().min_h(0).p(12).text_color(t.dim).child(this.fileError || "Loading file…")))
      .when(Boolean(this.code && this.readonly), el => el.child(div().flex_none().px(12).py(5).border_t(1).border_color(t.border).text_size(11).text_color(t.dim).child(this.readonly)))
      .when(Boolean(this.ask), el => el.child(this.askBar(t)))
      .when(jobs.length > 0, el => el.child(v_flex().id("transfers").flex_none().py(4).border_t(1).border_color(t.border)
        .children(jobs.slice(0, SHOWN).map(job => this.jobRow(job, t)))
        .when(jobs.length > SHOWN, el => el.child(div().px(10).py(4).text_size(11).text_color(t.dim).child(`and ${jobs.length - SHOWN} more: dismiss one to see the next`)))));
  }
}

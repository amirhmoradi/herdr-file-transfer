// Loads the panel (main.js) with its editor (editor.js) in Node, against stand-ins for Herdr
// (host/), in a temporary git repository, and goes through what a person does: open the tree,
// click a file, edit and save it, rename and delete files through the menu's requests, and the
// tab menu's own actions. Pointer drags and real key presses are Herdr's: not here.
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

register(new URL("./host/loader.mjs", import.meta.url));
process.on("unhandledRejection", e => { throw e; });
const { host } = await import("./host/herdr.mjs");
const { texts, find } = await import("./host/gpui.mjs");

const dir = mkdtempSync(join(tmpdir(), "ft-smoke-"));
const home = mkdtempSync(join(tmpdir(), "ft-home-"));
mkdirSync(join(home, "mods"));
symlinkSync(new URL("../mods/file-transfer", import.meta.url).pathname, join(home, "mods", "file-transfer"));
host.appHome = home;
host.cwd = dir;
const git = (...a) => execFileSync("git", a, { cwd: dir, stdio: "pipe" });
git("init", "-q");
writeFileSync(join(dir, ".gitignore"), "ignored/\n");
writeFileSync(join(dir, "notes.md"), "# Notes\n\nSome **text**.\n");
writeFileSync(join(dir, "plain.txt"), "one\ntwo\n");
writeFileSync(join(dir, "data.csv"), "a,b\n1,2\n");
mkdirSync(join(dir, "src")); writeFileSync(join(dir, "src", "app.js"), "const x = 1;\n");
mkdirSync(join(dir, "ignored")); writeFileSync(join(dir, "ignored", "junk.txt"), "x");
git("add", "."); git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "first");
writeFileSync(join(dir, "plain.txt"), "one\ntwo\nthree\n");

// GPUI's context, enough for the panel: tasks are kept so a test can wait for all of them.
const jobs = [];
let clipboard = "";
const handle = () => { const h = { focused: false, focus() { h.focused = true; }, is_focused: () => h.focused }; return h; };
const cx = {
  notify() {}, stop_propagation() {}, propagate() {},
  spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); jobs.push(p); p.is_done = () => false; p.catch(e => { cx.errors.push(e); }); return p; },
  sleep: (ms = 0) => new Promise(r => setTimeout(r, ms)),
  timer: { every() { return { cancel() {} }; }, after(ms, fn) { const t = setTimeout(() => fn(cx), ms); return { cancel: () => clearTimeout(t) }; } },
  // As Herdr: a focus handle made in a draw would be a new one every frame.
  focus_handle: () => { if (cx.rendering) throw new Error("cx.focus_handle() cannot run during render"); return handle(); },
  bind_keys: (list) => { cx.bound.push(...list); return list.length; },
  write_to_clipboard: t => { clipboard = t; }, read_from_clipboard: () => clipboard,
  open_url() {}, errors: [], bound: [],
};
// Waits until the tasks begun are done, or have waited on something that never comes (the
// command loop, a folder watch): a quiet half second ends it.
async function settle() {
  const pending = new Set();
  for (let quiet = 0; quiet < 10;) {
    for (const p of jobs.splice(0)) { pending.add(p); p.finally(() => pending.delete(p)); }
    const before = pending.size;
    await cx.sleep(50);
    quiet = jobs.length || pending.size !== before ? 0 : quiet + 1;
  }
}

const { default: FileTransfer } = await import("../mods/file-transfer/main.js");
const ops = await import("../mods/file-transfer/ops.js");
const panel = new FileTransfer();
const draw = () => { cx.rendering = true; try { return panel.render(cx); } finally { cx.rendering = false; } };
const press = (id, o = {}) => {
  const row = find(draw(), id);
  assert.ok(row, `no element ${id}`);
  const e = { position: { x: 1, y: 1 }, modifiers: o.modifiers ?? {}, click_count: o.clicks ?? 1, button: "left" };
  for (const fn of row.handlers["on_mouse_down:left"] ?? []) fn(e, cx);
  for (const fn of row.handlers["on_mouse_up:left"] ?? []) fn(e, cx);
};
const ask = async (r) => { ops.request(r); draw(); await settle(); draw(); };

test.after(() => { rmSync(dir, { recursive: true, force: true }); rmSync(home, { recursive: true, force: true }); });

test("the tree lists the folder, with icons, git marks and what is ignored faded", async () => {
  panel.init(null, cx);
  await settle();
  const tree = draw();
  const shown = texts(tree);
  for (const name of ["src", "ignored", ".gitignore", "notes.md", "plain.txt", "data.csv"]) assert.ok(shown.includes(name), `${name} is listed`);
  // plain.txt changed since the commit: M.
  assert.ok(find(tree, "file-plain.txt").items.flatMap(texts).includes("M"));
  assert.ok(panel.git.ignored.has(join(dir, "ignored")));
  assert.ok(cx.bound.some(b => b.action === "file-transfer.save" && b.keystroke === "ctrl-s"));
  assert.deepEqual(cx.errors, []);
});

test("a click on a file opens it in the editor, in the tree's place", async () => {
  press("file-plain.txt");
  await settle();
  assert.equal(panel.editing, true);
  assert.equal(panel.editor.docs.length, 1);
  const d = panel.editor.docs[0];
  assert.equal(d.path, join(dir, "plain.txt"));
  assert.equal(d.temporary, true, "one click previews");
  draw();
  assert.ok(texts(draw()).includes("plain.txt"));
  // Another single click replaces the preview tab.
  panel.showTree(cx);
  press("file-notes.md");
  await settle();
  assert.equal(panel.editor.docs.filter(d => !d.of).length, 1);
  assert.equal(panel.editor.docs[0].path, join(dir, "notes.md"));
  // The second click of a double click keeps it open.
  panel.showTree(cx);
  press("file-notes.md", { clicks: 2 });
  await settle();
  assert.equal(panel.editor.docs.length, 1);
  assert.equal(panel.editor.docs[0].temporary, false);
  assert.deepEqual(cx.errors, []);
});

test("an edit is saved to the file, and kept as a draft until then", async () => {
  const d = panel.editor.docs.find(d => d.path === join(dir, "notes.md"));
  d.state.set_value("# Notes\n\nChanged.\n");
  d.state.emit("change", {}, cx);
  await settle();
  draw();
  assert.equal(d.dirty, true);
  panel.command("save", cx);
  await settle();
  assert.equal(readFileSync(join(dir, "notes.md"), "utf8"), "# Notes\n\nChanged.\n");
  assert.equal(d.dirty, false);
  panel.command("preview", cx);
  await settle();
  draw();
  assert.deepEqual(cx.errors, []);
});

test("the menu offers the panel's own actions with the explorer's", async () => {
  panel.showTree(cx);
  draw();
  host.overlays.length = 0;
  const row = find(draw(), "file-src");
  row.handlers["on_mouse_down:right"].at(-1)({ position: { x: 1, y: 1 }, modifiers: {} }, cx);
  const o = host.overlays.at(-1);
  assert.equal(o.props.menu.path, "src");
  const saved = host.props;
  host.props = o.props;
  const menu = new FileTransfer();
  menu.init(null, cx);
  await settle();
  const labels = texts(menu.render(cx));
  host.props = saved;
  for (const label of ["Add to Chat", "Download…", "Upload Files…", "New File…", "Rename…", "Duplicate", "Copy Path", "Delete Permanently…"]) assert.ok(labels.includes(label), label);
  assert.deepEqual(cx.errors, []);
});

test("a rename through the menu moves the open file's tab with it, and undo takes it back", async () => {
  await ask({ op: "move", root: dir, on: null, from: "notes.md", to: "renamed.md" });
  assert.ok(existsSync(join(dir, "renamed.md")));
  assert.ok(panel.editor.docs.some(d => d.path === join(dir, "renamed.md")));
  panel.command("undo", cx);
  await settle();
  assert.ok(existsSync(join(dir, "notes.md")));
  assert.ok(panel.editor.docs.some(d => d.path === join(dir, "notes.md")));
  assert.deepEqual(cx.errors, []);
});

test("a new file opens in the editor; a deleted one closes", async () => {
  await ask({ op: "make", root: dir, on: null, to: "src/new.js", dir: false });
  assert.ok(existsSync(join(dir, "src", "new.js")));
  assert.ok(panel.editor.docs.some(d => d.path === join(dir, "src", "new.js")));
  await ask({ op: "delete", root: dir, on: null, paths: ["src/new.js"] });
  assert.ok(!existsSync(join(dir, "src", "new.js")));
  assert.ok(!panel.editor.docs.some(d => d.path === join(dir, "src", "new.js")));
  assert.deepEqual(cx.errors, []);
});

test("a duplicate is named as Finder names it", async () => {
  await ask({ op: "copy", root: dir, on: null, from: "plain.txt", dir: false });
  assert.ok(existsSync(join(dir, "plain copy.txt")));
});

test("the tab menu's Add to Chat and Reveal reach the panel", async () => {
  panel.showEditor(cx);
  const d = panel.editor.docs.find(d => d.path === join(dir, "notes.md"));
  host.overlays.length = 0;
  panel.editor.openTabMenu(d);
  const tm = host.overlays.at(-1).props.tabMenu;
  assert.ok(tm.items.some(i => i[0] === "add-to-chat"));
  assert.equal(tm.file.relative, "notes.md");
  host.setShared?.("x", 1);
  const { setShared } = await import("./host/herdr.mjs");
  setShared("file-transfer.tab-action", { editor: tm.editor, tab: tm.tab, name: "reveal" });
  draw();
  await settle();
  draw();
  assert.equal(panel.editing, false);
  assert.equal(panel.cursor, "notes.md");
  assert.deepEqual(cx.errors, []);
});

test("a CSV opens as a grid, and a Ctrl-clicked terminal path opens at its line", async () => {
  const { setShared } = await import("./host/herdr.mjs");
  setShared("file-transfer.open", { id: "x1", at: Date.now(), path: join(dir, "data.csv"), on: null, dir: false, line: null });
  draw();
  await settle();
  draw();
  assert.ok(panel.editor.docs.some(d => d.path === join(dir, "data.csv")));
  setShared("file-transfer.open", { id: "x2", at: Date.now(), path: join(dir, "src", "app.js"), on: null, dir: false, line: 1 });
  draw();
  await settle();
  draw();
  assert.ok(panel.editor.docs.some(d => d.path === join(dir, "src", "app.js")));
  assert.equal(panel.editing, true);
  assert.deepEqual(cx.errors, []);
});

test("open files and drafts come back after a restart", async () => {
  const d = panel.editor.docs.find(d => d.path === join(dir, "src", "app.js"));
  d.state.set_value("const x = 2;\n");
  d.state.emit("change", {}, cx);
  await settle();
  panel.editor.store();
  await panel.close();
  const again = new FileTransfer();
  again.init(null, cx);
  await settle();
  const back = again.editor.docs.find(d => d.path === join(dir, "src", "app.js"));
  assert.ok(back, "the file is open again");
  await settle();
  assert.equal(back.state?.value?.() ?? back.text, "const x = 2;\n");
  assert.equal(readFileSync(join(dir, "src", "app.js"), "utf8"), "const x = 1;\n", "nothing saved by itself");
  assert.deepEqual(cx.errors, []);
});

test("two sides, a Markdown preview beside its text, and the tab menu drawn", async () => {
  const { setShared } = await import("./host/herdr.mjs");
  setShared("file-transfer.open", { id: "x3", at: Date.now(), path: join(dir, "notes.md"), on: null, dir: false, line: null });
  draw(); await settle();
  panel.command("preview-aside", cx);
  await settle();
  draw();
  assert.equal(panel.editor.sides.length, 2, "the preview is on a side of its own");
  assert.ok(panel.editor.docs.some(d => d.of?.path === join(dir, "notes.md")));
  panel.command("rotate", cx);
  panel.command("other-side", cx);
  draw();
  panel.command("preview-aside", cx);
  await settle();
  draw();
  host.overlays.length = 0;
  panel.editor.openTabMenu(panel.editor.doc());
  const saved = host.props;
  host.props = host.overlays.at(-1).props;
  const menu = new FileTransfer();
  menu.init(null, cx);
  const labels = texts(menu.render(cx));
  host.props = saved;
  for (const label of ["Close", "Close Others", "Pin", "Copy Path", "Add to Chat", "Reveal in Files"]) assert.ok(labels.includes(label), label);
  panel.command("close-all", cx);
  await settle();
  draw();
  assert.deepEqual(cx.errors, []);
});

test("a PDF and a picture are previewed, where the tools for them are installed", { skip: !["pdftoppm", "soffice"].every(t => { try { execFileSync("sh", ["-c", `command -v ${t}`]); return true; } catch { return false; } }) }, async () => {
  execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", dir, join(dir, "plain.txt")], { stdio: "pipe", timeout: 90000 });
  // A 1×1 PNG.
  writeFileSync(join(dir, "dot.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));
  for (const name of ["plain.pdf", "dot.png"]) {
    panel.editor.open({ path: join(dir, name), on: null }, cx);
    for (let i = 0; i < 40 && !panel.editor.docs.find(d => d.name === name)?.media && !panel.editor.docs.find(d => d.name === name)?.mediaError; i++) { draw(); await settle(); }
    const d = panel.editor.docs.find(d => d.name === name);
    assert.equal(d.mediaError ?? null, null, `${name}: ${d.mediaError}`);
    assert.ok(d.media, `${name} has a preview`);
    draw();
  }
  assert.deepEqual(cx.errors, []);
});

test("unsaved text left by the version before the editor opens in it", async () => {
  const store = globalThis[Symbol.for("herdr-file-transfer.v1")];
  store.drafts = new Map([[JSON.stringify([null, join(dir, "data.csv")]), { text: "a,b\n9,9\n", original: "a,b\n1,2\n" }]]);
  const again = new FileTransfer();
  again.init(null, cx);
  await settle();
  const d = again.editor.docs.find(d => d.path === join(dir, "data.csv"));
  assert.ok(d, "it is open");
  assert.equal(d.dirty, true);
  assert.equal(d.text, "a,b\n9,9\n");
  assert.equal(store.drafts.size, 0);
  assert.equal(readFileSync(join(dir, "data.csv"), "utf8"), "a,b\n1,2\n");
  assert.deepEqual(cx.errors, []);
});

test("browsing: sizes, hidden files, Up and back, Show as Root, Calculate Size", async () => {
  const { setShared } = await import("./host/herdr.mjs");
  panel.showTree(cx);
  setShared("file-transfer.settings", { show_sizes: true, hide_dotfiles: false });
  panel.refresh(cx, true); await settle();
  let tree = draw();
  assert.ok(texts(find(tree, "file-plain.txt")).some(t => /^\d+ B$/.test(t)), "a file shows its size");
  assert.ok(texts(tree).includes(".gitignore"));
  setShared("file-transfer.settings", { show_sizes: true, hide_dotfiles: true });
  assert.ok(!texts(draw()).includes(".gitignore"), "hidden files are hidden");
  setShared("file-transfer.settings", { show_sizes: true, hide_dotfiles: false });

  // Up one level: the parent is shown, with the old root open in it.
  const parent = dir.replace(/\/[^/]+$/, ""), name = dir.split("/").pop();
  find(draw(), "nav-up").handlers.on_click.at(-1)({}, cx);
  await settle();
  assert.equal(panel.root, parent);
  assert.ok(panel.folders.has(name));
  // Back to the terminal's folder.
  find(draw(), "nav-home").handlers.on_click.at(-1)({}, cx);
  await settle();
  assert.equal(panel.root, dir);
  assert.equal(find(draw(), "nav-home"), null);

  // Show as Root, with a double click on a folder.
  press("file-src", { clicks: 2 });
  await settle();
  assert.equal(panel.root, join(dir, "src"));
  panel.goTo(dir, cx); await settle();

  // Calculate Size on a folder.
  await ask({ op: "size", root: dir, on: null, path: "src" });
  for (let i = 0; i < 20 && !texts(find(draw(), "file-src")).some(t => t.startsWith("~")); i++) await settle();
  assert.ok(texts(find(draw(), "file-src")).some(t => /^~\d+ B$/.test(t)), "the folder shows its size");
  assert.deepEqual(cx.errors, []);
});

test("two trees: this computer below, copy between them, Copy, Cut and Paste, Select Files", async () => {
  const { setShared } = await import("./host/herdr.mjs");
  const other = mkdtempSync(join(tmpdir(), "ft-lower-"));
  setShared("file-transfer.settings", { this_computer: true, this_computer_root: other, show_sizes: false });
  draw(); await settle(); draw();
  assert.ok(panel.lower, "the lower tree is made");
  assert.equal(panel.lower.root, other);
  assert.ok(find(draw(), "lower-head"));

  // The row menu offers the other tree.
  assert.equal(panel.otherTree().label, `Copy to ${other.split("/").pop()}`);
  await ask({ op: "send", root: dir, on: null, paths: ["data.csv"] });
  for (let i = 0; i < 10 && !existsSync(join(other, "data.csv")); i++) await settle();
  assert.ok(existsSync(join(other, "data.csv")), "copied to the lower tree's folder");

  // Copy to the clipboard, Paste into a folder: a copy; again: asks, Skip leaves it.
  await ask({ op: "copy-clip", root: dir, on: null, paths: ["plain.txt"] });
  await ask({ op: "paste-clip", root: dir, on: null, to: "src" });
  for (let i = 0; i < 10 && !existsSync(join(dir, "src", "plain.txt")); i++) await settle();
  assert.ok(existsSync(join(dir, "src", "plain.txt")));
  await ask({ op: "paste-clip", root: dir, on: null, to: "src" });
  assert.equal(panel.ask?.kind, "conflict");
  panel.ask.choose("skip", cx); panel.ask = null;

  // Cut and Paste: a move.
  await ask({ op: "cut-clip", root: dir, on: null, paths: ["src/plain.txt"] });
  await ask({ op: "paste-clip", root: other, on: null, to: "" });
  for (let i = 0; i < 10 && existsSync(join(dir, "src", "plain.txt")); i++) await settle();
  assert.ok(existsSync(join(other, "plain.txt")) && !existsSync(join(dir, "src", "plain.txt")), "moved");

  // Select Files: a click selects, and the bar acts on what is selected.
  await ask({ op: "select", root: dir, on: null });
  assert.equal(panel.selecting, true);
  press("file-data.csv"); press("file-notes.md");
  assert.deepEqual([...panel.selection].sort(), ["data.csv", "notes.md"]);
  assert.ok(texts(draw()).includes("2 selected"));
  setShared("file-transfer.settings", { this_computer: false });
  draw();
  assert.equal(panel.lower, null);
  rmSync(other, { recursive: true, force: true });
  assert.deepEqual(cx.errors, []);
});

test("a Mermaid fence in Markdown is drawn as a picture", async () => {
  const file = join(dir, "flow.md");
  writeFileSync(file, "# Flow\n\n```mermaid\nflowchart LR\n  A[Here] --> B[There]\n```\n\nAfter.\n");
  panel.editor.open({ path: file, on: null }, cx);
  await settle();
  panel.command("preview", cx);
  for (let i = 0; i < 30; i++) {
    draw(); await settle();
    const d = panel.editor.docs.find(d => d.path === file);
    if ([...(d.diagrams?.values() ?? [])].some(v => v.asset || v.error)) break;
  }
  const d = panel.editor.docs.find(d => d.path === file);
  const state = [...d.diagrams.values()][0];
  assert.equal(state.error, undefined, state.error);
  assert.ok(existsSync(join(host.appHome, state.asset)), "the SVG is written");
  assert.ok(readFileSync(join(host.appHome, state.asset), "utf8").startsWith("<svg"));
  const blocks = d.markdownPreview.blocks.map(b => b.type);
  assert.deepEqual(blocks, ["text", "mermaid", "text"]);
  assert.ok(find(draw(), `fe-md-diagram-${d.n}-${d.markdownPreview.blocks[1].start}`), "the picture is drawn");
  assert.deepEqual(cx.errors, []);
});

test("Full Tab opens the file in a tab of its own, which closes with its last file", async () => {
  const file = join(dir, "flow.md");
  host.runs.length = 0;
  panel.fullTab(file, null, true);
  const [cmd, args] = host.runs.at(-1);
  assert.equal(cmd, "tab.new");
  assert.deepEqual(args.props.viewer, { path: file, on: null, preview: true });
  const saved = host.props;
  host.props = args.props;
  const viewer = new FileTransfer();
  viewer.init(null, cx);
  await settle();
  const d = viewer.editor.docs.find(d => d.path === file);
  assert.ok(d, "the file is open");
  assert.equal(d.preview, true, "rendered");
  cx.rendering = true; try { viewer.render(cx); } finally { cx.rendering = false; }
  viewer.editor.command("close-all", cx);
  await settle();
  host.props = saved;
  assert.deepEqual(host.runs.at(-1), ["tab.close", { id: "t1", confirmed: true }]);
  assert.deepEqual(cx.errors, []);
});

test("a PDF shows two pages side by side, and fits its width", { skip: !["pdftoppm", "soffice"].every(t => { try { execFileSync("sh", ["-c", `command -v ${t}`]); return true; } catch { return false; } }) }, async () => {
  writeFileSync(join(dir, "long.txt"), Array.from({ length: 160 }, (_, i) => `line ${i + 1}`).join("\n"));
  execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", dir, join(dir, "long.txt")], { stdio: "pipe", timeout: 90000 });
  const file = join(dir, "long.pdf");
  panel.showEditor(cx);
  panel.editor.open({ path: file, on: null }, cx);
  const doc = () => panel.editor.docs.find(d => d.path === file);
  for (let i = 0; i < 40 && !doc()?.media?.pages; i++) { draw(); await settle(); }
  const d = doc();
  assert.ok(d.media.pages >= 3, `pages: ${d.media.pages}`);
  d.side.mediaSize = { width: 900, height: 700 };
  find(draw(), `fe-spread-${d.n}`).handlers.on_click.at(-1)({}, cx);
  // A picture is a plain { image } item; elements have a kind.
  const images = node => (node?.items ?? []).flatMap(i => i && typeof i === "object" && !i.kind && i.image ? [i.image] : images(i));
  for (let i = 0; i < 40 && images(find(draw(), `fe-media-frame-${d.n}`)).length < 2; i++) await settle();
  assert.equal(images(find(draw(), `fe-media-frame-${d.n}`)).length, 2, "two pages drawn");
  assert.ok(texts(draw()).some(x => /^Pages 1–2 of \d+$/.test(x)));
  find(draw(), `fe-spread-next-${d.n}`).handlers.on_click.at(-1)({}, cx);
  for (let i = 0; i < 40 && d.media.page !== 3; i++) { draw(); await settle(); }
  assert.ok(texts(draw()).some(x => /^Pages 3–4 of \d+$|^Page 3 of 3$/.test(x)), "the next two");
  // Width: as wide as the pane.
  d.spread = false;
  panel.editor.command("zoom-width", cx);
  assert.equal(d.mediaView.mode, "custom");
  assert.ok(d.mediaView.alignTop);
  assert.deepEqual(cx.errors, []);
});

test("tools: extract, permissions, Save a Copy, Edit in Terminal, settings", async () => {
  const { setShared, shared } = await import("./host/herdr.mjs");
  const { warnings, inside } = await import("../mods/file-transfer/perms.js");
  panel.showTree(cx);
  // Extract to "pkg/", then the same again is refused; Extract Here refuses names already there.
  mkdirSync(join(dir, "pkgsrc", "pkg"), { recursive: true });
  writeFileSync(join(dir, "pkgsrc", "pkg", "a.txt"), "a");
  execFileSync("tar", ["-czf", join(dir, "pkg.tar.gz"), "-C", join(dir, "pkgsrc"), "pkg"]);
  host.notes.length = 0;
  await ask({ op: "extract", root: dir, on: null, path: "pkg.tar.gz", into: true });
  for (let i = 0; i < 20 && !host.notes.some(n => /^Extracted|^Couldn't extract/.test(n.title)); i++) await settle();
  assert.ok(existsSync(join(dir, "pkg", "pkg", "a.txt")), host.notes.map(n => n.title + " " + n.body).join(" | "));
  host.notes.length = 0;
  await ask({ op: "extract", root: dir, on: null, path: "pkg.tar.gz", into: true });
  for (let i = 0; i < 20 && !host.notes.some(n => /^Couldn't extract/.test(n.title)); i++) await settle();
  assert.ok(host.notes.some(n => /already there/.test(n.body ?? "")), "a taken name is refused");

  // Permissions: chmod, and inside a folder X keeps scripts runnable.
  writeFileSync(join(dir, "pkg", "run.sh"), "#!/bin/sh\n"); execFileSync("chmod", ["755", join(dir, "pkg", "run.sh")]);
  await ask({ op: "chmod", root: dir, on: null, path: "pkg", mode: "750", recursive: true });
  for (let i = 0; i < 20 && (execFileSync("stat", ["-c", "%a", join(dir, "pkg")]).toString().trim() !== "750"); i++) await settle();
  assert.equal(execFileSync("stat", ["-c", "%a", join(dir, "pkg")]).toString().trim(), "750");
  assert.equal(execFileSync("stat", ["-c", "%a", join(dir, "pkg", "run.sh")]).toString().trim(), "750", "a script stays runnable");
  assert.equal(execFileSync("stat", ["-c", "%a", join(dir, "pkg", "pkg", "a.txt")]).toString().trim(), "640", "a file gets no Execute");
  assert.equal(inside("750"), "u=rwX,g=rX,o=");
  assert.ok(warnings(0o666, 0o644, { dir: false }).some(w => /Others can write/.test(w)));
  assert.ok(warnings(0o044, 0o644, { dir: false }).some(w => /no longer be able to read/.test(w)));

  // Save a Copy: beside the file, never over one.
  const notes = join(dir, "notes.md");
  panel.editor.open({ path: notes, on: null }, cx); await settle();
  panel.command("save-copy", cx); await settle();
  panel.command("save-copy", cx); await settle();
  assert.ok(existsSync(join(dir, "notes copy.md")) && existsSync(join(dir, "notes copy 2.md")));
  assert.equal(readFileSync(join(dir, "notes copy.md"), "utf8"), readFileSync(notes, "utf8"));

  // Edit in Terminal: a terminal split under the terminal, on its machine.
  host.runs.length = 0;
  await ask({ op: "terminal-edit", root: dir, on: null, path: "notes.md" });
  const [cmd, args] = host.runs.at(-1);
  assert.equal(cmd, "pane.split");
  assert.equal(args.argv.at(-1), notes);

  // Settings: the dialog's switches write the shared settings.
  host.props = { settings: true };
  const settingsView = new FileTransfer(); settingsView.init(null, cx);
  const before = Boolean(shared("file-transfer.settings")?.hide_dotfiles);
  find(settingsView.render(cx), "set-hide_dotfiles").handlers.on_click.at(-1)({}, cx);
  assert.equal(Boolean(shared("file-transfer.settings").hide_dotfiles), !before);
  setShared("file-transfer.settings", { hide_dotfiles: false });
  // The menu offers the new items.
  host.props = { menu: { root: dir, on: null, path: "pkg.tar.gz", dir: false, transfer: true } };
  const m = new FileTransfer(); m.init(null, cx); await settle();
  const labels = texts(m.render(cx));
  host.props = null;
  for (const label of ["Extract Here", "Extract to “pkg/”", "Permissions…", "Edit in Terminal"]) assert.ok(labels.includes(label), label);
  assert.deepEqual(cx.errors, []);
});

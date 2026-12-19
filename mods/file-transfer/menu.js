// The panel's right-click menu, opened as a popup with props { menu: { root, on, path, dir,
// project, repo, tab, diff, history, selection, transfer } }. `transfer`: files can be uploaded
// and downloaded here (transfer.sh runs on this computer). `path` (under root) is the file or folder clicked, null for the header or
// the room under the list. `project` is the repo's top folder, else the panel's own; `repo` only the former.
// `diff` names a changed file by its own checkout root and Git-relative path, and `history` a
// file git has, the same way. `selection` ([{ path, dir }], two or more): the rows selected,
// when the one right-clicked is one of them; the menu is then for all of them.
// ↑/↓ move, Enter runs, Esc closes. Drawn like Herdr's own menu.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle } from "gpui-base";
import { appHome, props, closeOverlay, openOverlay, readTextFile, theme, setShared, shared, run } from "herdr";

const CLIP = "file-transfer.clip";
import * as ops from "./ops.js";
import * as external from "./external-apps.js";
import { askToDelete } from "./confirm.js";
import { prefs, setPrefs } from "./prefs.js";
import { archiveOf } from "./archives.js";
import { editors, installed } from "./editors.js";

const MOD = "file-transfer";
const DIFF = "git-diff";
// The Search panel of Herdr Power Tools: what it reads in shared state, and the command that
// shows it. Offered only when it is installed.
const SEARCH = "project-search";
const ROW = 31;
const ICON = {
  settings: "mods/file-transfer/settings.svg",
  open: `mods/${MOD}/open.svg`, trash: `mods/${MOD}/trash.svg`, copy: `mods/${MOD}/copy.svg`, paste: `mods/${MOD}/clipboard.svg`,
  file: `mods/${MOD}/file-plus.svg`, folder: "mods/file-transfer/folder-plus.svg",
  rename: "mods/file-transfer/square-pen.svg", duplicate: "mods/file-transfer/layers.svg", reveal: "mods/file-transfer/folder.svg",
  find: "mods/file-transfer/search.svg", history: "mods/file-transfer/clock.svg", add: "mods/file-transfer/files.svg", diff: "mods/file-transfer/git-compare.svg",
  root: `mods/${MOD}/corner-left-up.svg`, size: `mods/${MOD}/files.svg`, view: `mods/${MOD}/settings.svg`,
  cut: `mods/${MOD}/scissors.svg`, extract: `mods/${MOD}/files.svg`, perms: `mods/${MOD}/settings.svg`, terminal: `mods/${MOD}/square-pen.svg`,
  editor: `mods/${MOD}/open.svg`, select: `mods/${MOD}/check.svg`,
  upload: `mods/${MOD}/upload.svg`, download: `mods/${MOD}/download.svg`, chat: `mods/${MOD}/chat.svg`,
};

// Rows: { label, icon, act(cx), rule? (a line above) } and { section, rule? } (a heading, not a choice).
function rows(m, apps, diffInstalled, localCopy, searchInstalled, editorIds = []) {
  const out = [];
  // This panel's own: the transfers (transfer.sh) and the agent's chat. What they take is the
  // panel's to do: this copy is gone before a folder could be picked.
  const transfer = (op, extra, label, icon, rule) => ({ label, icon, rule, act: () => ops.request({ op, root: m.root, on: m.on, ...extra }) });
  const uploads = (to, rule) => m.transfer ? [
    transfer("upload", { to, kind: "files" }, "Upload Files…", "upload", rule),
    transfer("upload", { to, kind: "folder" }, "Upload Folder…", "upload"),
  ] : [];
  const download = (paths) => m.transfer ? [transfer("download", { paths }, "Download…", "download")] : [];
  const chat = (paths, rule) => transfer("chat", { paths }, "Add to Chat", "chat", rule);
  // To the other tree, and the panel's own Copy, Cut and Paste (between folders, trees, machines).
  const send = (paths) => m.other ? [transfer("send", { paths }, m.other.label, m.other.local ? "download" : "upload")] : [];
  const clip = (paths, rule) => [
    transfer("copy-clip", { paths }, "Copy", "copy", rule),
    transfer("cut-clip", { paths }, "Cut", "cut"),
  ];
  const held = shared(CLIP);
  const pasteHere = (to) => held?.paths?.length
    ? [transfer("paste-clip", { to }, `Paste ${held.paths.length === 1 ? `“${ops.base(held.paths[0])}”` : `${held.paths.length} items`}`, "paste")] : [];
  const select = () => transfer("select", {}, m.selecting ? "Stop Selecting" : "Select Files", "select");
  const opening = (target) => external.choices(apps, target).map(({ id, label }) => ({
    label, icon: external.isReveal(id) ? "reveal" : "open",
    act: () => ops.request({ op: "open", app: id, repo: m.repo, on: m.on, ...target }),
  }));
  // `to`: the folder, under root, that takes what is on the clipboard ("": root itself).
  const paste = (to, rule) => ({ label: `Paste in “${ops.base(to || m.root)}”`, icon: "paste", rule, act: () => ops.request({ op: "paste", root: m.root, on: m.on, to }) });
  const naming = (n) => openOverlay({ mod: MOD, kind: "dialog", width: 440, height: 214, props: { naming: { root: m.root, on: m.on, ...n } } });
  // `into`: the folder, under root, the new file or folder is made in ("": root itself).
  const create = (into, rule) => [
    { label: "New File…", icon: "file", rule, act: () => naming({ into, make: "file" }) },
    { label: "New Folder…", icon: "folder", act: () => naming({ into, make: "folder" }) },
  ];
  // `folder`: the one, under root, the Search panel is asked to search ("": root itself).
  const find = (folder) => searchInstalled ? [{ label: "Find in Folder…", icon: "find", act: () => {
    setShared(`${SEARCH}.ask`, { folder: folder ? ops.under(m.root, folder) : m.root, on: m.on ?? null, at: Date.now() });
    run(`${SEARCH}.open`);
  } }] : [];
  // The path as text, as Search's menu words and copies it: written here, with the click's `cx`,
  // on every system and for every machine. Its own group, apart from Copy (the file itself).
  const copyPath = (path, relative, rule) => ({
    label: relative ? "Copy Relative Path" : "Copy Path", icon: "copy", rule,
    act: (cx) => ops.copyPath(cx, m.root, path, relative),
  });
  const share = ops.canShare(m.on);
  // Away from the folder shown: to the Trash at once, where there is one, as Finder does (undo
  // brings it back); else for good, after a question (confirm.js).
  const remove = (items, rule) => ops.canTrash(m.on)
    ? { label: `Move to ${ops.trashName()}`, icon: "trash", rule, act: () => ops.request(items.length === 1
      ? { op: "trash", root: m.root, on: m.on, from: items[0].path }
      : { op: "trash", root: m.root, on: m.on, paths: items.map(i => i.path) }) }
    : { label: "Delete Permanently…", icon: "trash", rule, act: () => askToDelete(m.root, m.on, items) };
  // Several rows selected (`paths`, two or more, in the order drawn): what can be done to all of
  // them at once. Nothing that takes one item (Rename, Open Diff, the apps). Their paths are
  // copied as text, all of them; what goes on the file clipboard or away is `selection`
  // ([{ path, dir }]), where a folder's own contents are left out: they go with it.
  if (m.paths?.length > 1) {
    const paths = m.paths, outer = m.selection ?? paths.map(path => ({ path, dir: false }));
    out.push({ section: `${paths.length} items` }, chat(paths), ...send(outer.map(i => i.path)), ...download(outer.map(i => i.path)), ...clip(outer.map(i => i.path), true));
    if (share) out.push({ label: `Copy for ${ops.filesApp()}`, icon: "copy", act: () => ops.request(outer.length === 1
      ? { op: "clip", root: m.root, on: m.on, from: outer[0].path }
      : { op: "clip", root: m.root, on: m.on, paths: outer.map(i => i.path) }) });
    out.push(
      { label: "Copy Path", icon: "copy", rule: share, act: (cx) => ops.copyPaths(cx, m.root, paths, false) },
      { label: "Copy Relative Path", icon: "copy", act: (cx) => ops.copyPaths(cx, m.root, paths, true) },
      remove(outer, true),
    );
    return out;
  }
  if (m.path) {
    const name = ops.base(m.path), abs = ops.under(m.root, m.path);
    const actions = opening({ path: abs, dir: m.dir });
    // The commits that changed the file, in the diff pane: under Open Diff, when there is one.
    if (!m.dir && m.tab && m.history && diffInstalled) actions.unshift({
      label: "Open History", icon: "history",
      act: () => ops.openPane(DIFF, m.tab, { root: m.history.root, on: m.on ?? null, source: { kind: "history", path: m.history.path } }),
    });
    if (!m.dir && m.tab && m.diff && diffInstalled) actions.unshift({
      label: "Open Diff", icon: "diff",
      act: () => ops.openPane(DIFF, m.tab, { ...m.diff, on: m.on ?? null, source: { kind: "work" } }),
    });
    // Desktop editors (editors.js): here, or over SSH for a machine's file. One the apps above
    // already offer is left out.
    const offered = new Set(actions.map(a => a.label));
    const inEditors = editors().filter(e => editorIds.includes(e.id) && (!m.on || e.remote)).map(e => ({ label: m.on ? `Open in ${e.name} over SSH` : `Open in ${e.name}`, icon: "editor",
      act: () => ops.request({ op: "editor", id: e.id, root: m.root, on: m.on, path: m.path }) })).filter(a => !offered.has(a.label));
    const archive = !m.dir && archiveOf(name);
    out.push({ section: name }, chat([m.path]), ...send([m.path]), ...download([m.path]), ...(m.dir ? uploads(m.path) : []), ...actions, ...inEditors);
    if (!m.dir) out.push({ label: "Edit in Terminal", icon: "terminal", act: () => ops.request({ op: "terminal-edit", root: m.root, on: m.on, path: m.path }) });
    if (archive) out.push(
      { label: "Extract Here", icon: "extract", rule: true, act: () => ops.request({ op: "extract", root: m.root, on: m.on, path: m.path, into: false }) },
      ...(["tar", "zip"].includes(archive.kind) ? [{ label: `Extract to “${archive.stem}/”`, icon: "extract", act: () => ops.request({ op: "extract", root: m.root, on: m.on, path: m.path, into: true }) }] : []),
    );
    if (m.dir) out.push(
      { label: "Show as Root", icon: "root", rule: true, act: () => ops.request({ op: "root", root: m.root, on: m.on, path: m.path }) },
      { label: "Calculate Size", icon: "size", act: () => ops.request({ op: "size", root: m.root, on: m.on, path: m.path }) },
    );
    // In the folder clicked, or next to the file clicked.
    out.push(...create(m.dir ? m.path : ops.parent(m.path), true));
    if (m.dir) out.push(...find(m.path));
    out.push({ label: "Rename…", icon: "rename", rule: true, act: () => naming({ path: m.path }) });
    out.push({ label: "Duplicate", icon: "duplicate", act: () => ops.request({ op: "copy", root: m.root, on: m.on, from: m.path, dir: m.dir }) });
    out.push(...clip([m.path], true), ...pasteHere(m.dir ? m.path : ops.parent(m.path)), select());
    out.push({ label: "Permissions…", icon: "perms", act: () => ops.request({ op: "perms", root: m.root, on: m.on, path: m.path, dir: m.dir }) });
    if (share) {
      out.push({ label: `Copy for ${ops.filesApp()}`, icon: "copy", rule: true, act: () => ops.request({ op: "clip", root: m.root, on: m.on, from: m.path }) });
      // Into the folder clicked, or next to the file clicked.
      out.push(paste(m.dir ? m.path : ops.parent(m.path)));
    }
    out.push(copyPath(m.path, false, true), copyPath(m.path, true));
    out.push(remove([{ path: m.path, dir: m.dir }], true));
    if (m.on && !m.dir && localCopy === abs) {
      const open = app => ops.request({ op: "open", app, path: abs, dir: false, on: null, localCopy: true });
      out.push(
        { section: "Local copy on this Mac", rule: true },
        { label: "Open with Default App", icon: "open", act: () => open("default") },
        { label: "Reveal in Finder", icon: "reveal", act: () => open("reveal") },
      );
    }
  }
  const project = m.project ? opening({ path: m.project, dir: true }) : [];
  if (project.length) out.push({ section: `Project · ${ops.base(m.project)}`, rule: Boolean(m.path) }, ...project);
  // Nothing clicked (the header, the room under the list): the folder shown takes what is new,
  // and the paste. Its path can be copied; a relative one would be empty.
  if (!m.path && m.root) {
    out.push({ section: ops.base(m.root), rule: out.length > 0 }, ...uploads(""), ...download([""]), ...pasteHere(""), select(), ...create("", m.transfer), ...find(""));
    if (share) out.push(paste(""));
    out.push(copyPath("", false, true));
    // What the tree shows: switches, read and written in the shared settings (prefs.js).
    const p = prefs();
    out.push(
      { label: p.hide_dotfiles ? "Show Hidden Files" : "Hide Hidden Files", icon: "view", rule: true, act: () => setPrefs({ hide_dotfiles: !p.hide_dotfiles }) },
      { label: p.show_sizes ? "Hide File Sizes" : "Show File Sizes", icon: "view", act: () => setPrefs({ show_sizes: !p.show_sizes }) },
      { label: "Calculate Size", icon: "size", act: () => ops.request({ op: "size", root: m.root, on: m.on, path: "" }) },
    );
  }
  if (apps?.settingsInstalled) out.push({ label: "Configure external apps…", icon: "settings", rule: true,
    act: () => run("mod.open", { name: "powertools-settings" }) });
  return out;
}

// Whether there is anything to offer: a menu of nothing isn't opened.
export const any = (m) => rows(m).some((r) => r.act);

export default class Menu {
  init(cx) {
    this.at = 0;
    this.scroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    this.handle.focus();
    const menu = props()?.menu;
    cx.spawn(async (cx) => {
      this.editorIds = await installed().catch(() => []);
      cx.notify();
    });
    cx.spawn(async (cx) => {
      this.searchInstalled = await readTextFile(`${appHome()}/mods/${SEARCH}/mod.json`).then(text => text != null, () => false);
      cx.notify();
    });
    if (menu?.tab && (menu.diff || menu.history)) cx.spawn(async (cx) => {
      this.diffInstalled = await readTextFile(`${appHome()}/mods/${DIFF}/mod.json`).then(text => text != null, () => false);
      this.at = 0;
      cx.notify();
    });
    if (menu && !menu.on) cx.spawn(async (cx) => {
      this.apps = await external.load(menu.on);
      this.at = 0;
      cx.notify();
    });
    // Append the local actions so the check can't move a choice under the pointer or keyboard.
    if (menu?.on && menu.path && !menu.dir && !menu.paths) cx.spawn(async (cx) => {
      const path = ops.under(menu.root, menu.path);
      if (await ops.hasLocalCopy(path)) {
        this.localCopy = path;
        cx.notify();
      }
    });
  }

  render() {
    const t = theme();
    const p = props() ?? {};
    const list = rows(p.menu ?? {}, this.apps, this.diffInstalled, this.localCopy, this.searchInstalled, this.editorIds);
    const choices = list.filter((r) => r.act);
    // `cx`: the click's or the key's, for what is done at once (the clipboard's text).
    const choose = (r, cx) => {
      closeOverlay(p.overlay);
      r.act(cx);
    };
    const draw = (r, i) =>
      v_flex()
        .flex_none()
        .when(Boolean(r.rule), (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)))
        .child(r.section
          ? div().px(8).pt(3).pb(4).text_size(11).text_color(t.dim).truncate().child(r.section)
          : h_flex()
            .id(`mi-${i}`)
            .h(ROW)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .text_color(t.foreground)
            .when(choices[this.at] === r, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => choose(r, cx))
            .child(svg(ICON[r.icon]).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().min_w(0).truncate().child(r.label)));
    const long = list.reduce((h, r) => h + (r.rule ? 9 : 0) + (r.section ? 24 : ROW), 10) > 620;
    const items = list.map(draw);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (e.key === "down") this.at = (this.at + 1) % choices.length;
        else if (e.key === "up") this.at = (this.at + choices.length - 1) % choices.length;
        else if (e.key === "enter") { if (choices[this.at]) choose(choices[this.at], cx); }
        else if (e.key === "escape") closeOverlay(p.overlay);
        else return;
        if (long && (e.key === "up" || e.key === "down")) this.scroll.scroll_to_item(list.indexOf(choices[this.at]));
        cx.notify();
      })
      .children(long ? [v_flex().id("menu-rows").h(610).overflow_y_scrollbar().track_scroll(this.scroll).children(items)] : items);
  }
}

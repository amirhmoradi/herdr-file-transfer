// Permissions…: a file's or a folder's mode as a matrix (Owner, Group, Others by Read, Write,
// Execute) and as octal, the two in step, with warnings while it is changed. Opened as a dialog
// with props { perms: { root, on, path, dir } }; Apply leaves a request for the panel (ops.js),
// which runs chmod where the file is. Only the entry's own mode: no sudo, no chown, links are
// never changed (chmod follows them, so a link is refused). For a folder, "Also everything
// inside" applies the same Read and Write to what is in it, and Execute to its folders only.
//
// The dialog, its matrix and its warnings follow Filer Pro's (https://github.com/Srv-02/herdr-filerpro,
// lib/perms.js and ui/permsdialog.js, MIT): see NOTICE.

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { props, closeOverlay, theme, exec, openOverlay } from "herdr";
import * as ops from "./ops.js";

const MOD = "file-transfer";
const WHO = ["Owner", "Group", "Others"], WHAT = ["Read", "Write", "Execute"];

// The mode (with the special bits) and whether it is a link: `%a %F`.
const STAT = 'if stat -c "%a %F" -- "$1" >/dev/null 2>&1; then stat -c "%a %F" -- "$1"; else stat -f "%Lp %HT" -- "$1"; fi';

export function askPermissions(root, on, path, dir) {
  openOverlay({ mod: MOD, kind: "dialog", width: 460, height: 360, props: { perms: { root, on, path, dir } } });
}

// What to say about a mode before it is applied (`was`: the mode now), each one line.
export function warnings(mode, was, { dir, recursive }) {
  const out = [];
  if (mode & 0o002) out.push("Others can write: anyone on the machine can change it.");
  if (!(mode & 0o400) && (was & 0o400)) out.push("You will no longer be able to read it.");
  if (!(mode & 0o200) && (was & 0o200)) out.push(dir ? "You will no longer be able to change what is in it." : "You will no longer be able to change it.");
  if (dir && !(mode & 0o100) && (was & 0o100)) out.push("You will no longer be able to open the folder.");
  if (was & 0o7000) out.push("It has special bits (setuid, setgid or sticky): they are kept.");
  if (recursive) out.push("Everything inside changes too, and that can't be undone.");
  return out;
}

export default class Permissions {
  init(cx) {
    const p = props()?.perms ?? {};
    this.p = p;
    this.mode = null; // the mode shown, 0..0o777
    this.was = null; // as it is on disk, with the special bits
    this.recursive = false;
    this.error = null;
    this.input = InputState.new({ value: "", placeholder: "644" });
    this.input.on("change", (_e, cx) => {
      const v = this.input.value().trim();
      if (/^[0-7]{3}$/.test(v)) { this.mode = parseInt(v, 8); this.error = null; }
      else this.error = "Three digits from 0 to 7, as 644 or 755";
      cx.notify();
    });
    this.input.on("submit", () => this.apply());
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("sh", ["-c", STAT, "perms", ops.under(p.root, p.path)], { on: p.on ?? null });
        const [octal, ...kind] = r.stdout.trim().split(" ");
        if (r.code !== 0 || !/^[0-7]+$/.test(octal)) throw new Error(r.stderr.trim() || "Couldn't read its permissions");
        if (/link/i.test(kind.join(" "))) throw new Error("This is a link: its target's permissions are changed there");
        this.was = parseInt(octal, 8);
        this.set(this.was & 0o777);
      } catch (e) { this.failed = String(e?.message ?? e); }
      cx.notify();
    });
  }

  set(mode) {
    this.mode = mode;
    this.error = null;
    this.input.set_value(mode.toString(8).padStart(3, "0"));
  }

  apply() {
    if (this.mode === null || this.error || this.failed) return;
    const p = this.p, special = (this.was ?? 0) & 0o7000;
    ops.request({ op: "chmod", root: p.root, on: p.on ?? null, path: p.path, dir: Boolean(p.dir),
      mode: (special | this.mode).toString(8), recursive: Boolean(p.dir && this.recursive) });
    closeOverlay(props().overlay);
  }

  render() {
    const t = theme(), p = this.p;
    const cell = (who, what) => {
      const bit = 1 << ((2 - who) * 3 + (2 - what)), on = this.mode !== null && Boolean(this.mode & bit);
      return h_flex().id(`perm-${who}-${what}`).w(64).h(28).flex_none().items_center().justify_center().cursor_pointer()
        .on_click((_e, cx) => { if (this.mode !== null) { this.set(this.mode ^ bit); cx.notify(); } })
        .child(h_flex().size(16).items_center().justify_center().rounded(4).border_1()
          .border_color(on ? t.accent : t.input).bg(on ? t.accent : t.background)
          .when(on, el => el.child(svg(`mods/${MOD}/check.svg`).size(12).text_color(t.background))));
    };
    const warn = this.mode === null ? [] : warnings(this.mode, this.was ?? this.mode, { dir: p.dir, recursive: this.recursive });
    const button = (id, label, solid, act) => h_flex().id(id).h(30).px(14).items_center().rounded(7).border_1().cursor_pointer()
      .border_color(solid ? t.solid : t.input).bg(solid ? t.solid : t.raised).text_color(solid ? t.solid_foreground : t.foreground)
      .hover(s => s.opacity(0.88)).on_click(act).child(label);
    return v_flex().id("perms").track_focus(this.handle).size_full().p(18).gap(10).bg(t.popover).text_size(13)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .child(div().text_size(15).font_semibold().truncate().child(`Permissions of “${ops.base(p.path || p.root)}”`))
      .when(Boolean(this.failed), el => el.child(div().text_color(t.ansi1).child(this.failed)))
      .when(!this.failed, el => el
        .child(h_flex().pl(70).children(WHAT.map(w => div().w(64).text_center().text_size(12).text_color(t.muted).child(w))))
        .children(WHO.map((who, i) => h_flex().items_center().child(div().w(70).text_size(12).text_color(t.muted).child(who))
          .children(WHAT.map((_, j) => cell(i, j)))))
        .child(h_flex().gap(8).items_center()
          .child(div().text_size(12).text_color(t.muted).child("Octal"))
          .child(Input.new(this.input).w(80).h(28).px(8).rounded(6).border_1().border_color(this.error ? t.ansi1 : t.input).bg(t.background))
          .when(Boolean(p.dir), el => el.child(h_flex().id("perm-recursive").gap(6).items_center().cursor_pointer()
            .on_click((_e, cx) => { this.recursive = !this.recursive; cx.notify(); })
            .child(h_flex().size(14).items_center().justify_center().rounded(3).border_1().border_color(this.recursive ? t.accent : t.input).bg(this.recursive ? t.accent : t.background))
            .child(div().text_size(12).child("Also everything inside")))))
        .when(Boolean(this.error), el => el.child(div().text_size(11).text_color(t.ansi1).child(this.error)))
        .child(v_flex().flex_1().min_h(0).gap(2).children(warn.map(w => div().text_size(12).text_color(t.blocked).child(w)))))
      .child(h_flex().justify_end().gap(8)
        .child(button("perm-cancel", "Cancel", false, () => closeOverlay(props().overlay)))
        .child(button("perm-apply", "Apply", true, () => this.apply())));
  }
}

// The mode as chmod's symbols for what is inside a folder: Read and Write as given, and X (Execute
// on folders, and on files that already have it for someone) where the mode has Execute.
export function inside(mode) {
  const m = parseInt(mode, 8) & 0o777;
  return ["u", "g", "o"].map((who, i) => {
    const bits = (m >> ((2 - i) * 3)) & 7;
    return `${who}=${bits & 4 ? "r" : ""}${bits & 2 ? "w" : ""}${bits & 1 ? "X" : ""}`;
  }).join(",");
}

// `sh -c CHMOD chmod <mode> <path> [<symbols for inside>]`: the mode on the path (never a link),
// and with symbols the same on everything inside it but links (inside()).
export const CHMOD = `m=$1 p=$2 s=$3
case $p in -*) p=./$p ;; esac
[ -L "$p" ] && { echo "This is a link: change its target instead" >&2; exit 1; }
chmod "$m" -- "$p" || exit 1
if [ -n "$s" ]; then find "$p" -mindepth 1 ! -type l -exec chmod "$s" {} + || exit 1; fi`;

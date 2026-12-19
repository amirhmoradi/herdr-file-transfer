// The panel's Settings (the gear in its header): a dialog, opened with props { settings: true }.
// Every change is saved at once in the shared settings (prefs.js), and the panel follows it
// without a restart. Esc or Done closes it.
//
// Modelled on the Settings dialog of Filer Pro (https://github.com/Srv-02/herdr-filerpro, MIT).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { props, closeOverlay, openOverlay, theme } from "herdr";
import { prefs, setPrefs } from "./prefs.js";

const MOD = "file-transfer";

export function openSettings() {
  openOverlay({ mod: MOD, kind: "dialog", width: 520, height: 640, props: { settings: true } });
}

const SWITCHES = [
  ["hide_dotfiles", "Hide hidden files", "Names that start with a dot, and .DS_Store, Thumbs.db and the like"],
  ["show_sizes", "Show file sizes", "Beside each file's name"],
  ["this_computer", "Show this computer's tree", "A second tree under the terminal's, of a folder here"],
  ["poll_machines", "Look for changes on other machines", "Every 10 seconds. Off: on Refresh, after your own changes and when you come back to the window"],
];

export default class Settings {
  init(cx) {
    const p = prefs();
    const field = (key, placeholder) => {
      const s = InputState.new({ value: String(p[key] ?? ""), placeholder });
      s.on("change", () => setPrefs({ [key]: s.value().trim() }));
      return s;
    };
    this.root = field("this_computer_root", "Your home folder");
    this.editor = field("terminal_editor", "$VISUAL, $EDITOR, else vi");
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  render() {
    const t = theme(), p = prefs();
    const toggle = ([key, label, about]) => h_flex().id(`set-${key}`).gap(10).items_start().cursor_pointer().py(4)
      .on_click(() => setPrefs({ [key]: !p[key] }))
      .child(h_flex().w(34).h(20).flex_none().mt(1).px(2).items_center().rounded(10).bg(p[key] ? t.accent : t.raised)
        .when(Boolean(p[key]), el => el.justify_end())
        .child(div().size(16).rounded(8).bg(p[key] ? t.background : t.muted)))
      .child(v_flex().min_w(0).child(div().child(label)).child(div().text_size(11.5).text_color(t.dim).child(about)));
    const box = (label, about, state) => v_flex().gap(4)
      .child(div().child(label)).child(div().text_size(11.5).text_color(t.dim).child(about))
      .child(Input.new(state).h(28).px(8).rounded(6).border_1().border_color(t.input).bg(t.background).text_size(12.5));
    return v_flex().id("settings").track_focus(this.handle).size_full().p(20).gap(12).bg(t.popover).text_size(13).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "escape") { closeOverlay(props().overlay); cx.stop_propagation(); } })
      .child(h_flex().items_center().gap(8)
        .child(svg(`mods/${MOD}/settings.svg`).size(16).text_color(t.muted))
        .child(div().flex_1().text_size(15).font_semibold().child("File Transfer settings")))
      .child(v_flex().flex_1().min_h(0).gap(10).overflow_y_scrollbar().id("set-body")
        .children(SWITCHES.map(toggle))
        .child(box("This computer's tree starts in", "A folder on this computer", this.root))
        .child(box("Edit in Terminal uses", "A program that takes the file's path: vi, nano, hx…", this.editor))
        .child(div().text_size(11.5).text_color(t.dim).child("VS Code, Cursor and Zed are offered when installed. To add another desktop editor, see \"Editors\" in the README.")))
      .child(h_flex().justify_end().child(h_flex().id("set-done").h(30).px(16).items_center().rounded(7).cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).hover(s => s.opacity(0.88)).on_click(() => closeOverlay(props().overlay)).child("Done")));
  }
}

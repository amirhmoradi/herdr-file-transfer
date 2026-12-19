// The panel's settings, in Herdr's shared state (`file-transfer.settings`): every copy of the mod
// reads them (the panel, its menu and its dialogs, which have props of their own and so a
// localStorage of their own), and Herdr keeps them across restarts.
import { shared, setShared } from "herdr";

const KEY = "file-transfer.settings";

export const DEFAULTS = Object.freeze({
  hide_dotfiles: false, // names that start with a dot, and the system's own files (.DS_Store, Thumbs.db)
  show_sizes: true, // file sizes beside the names
  poll_machines: false, // look for changes on other machines every 10 s (else: on Refresh, after own changes, on coming back)
  this_computer: false, // the second tree, of this computer, under the terminal's
  this_computer_root: "", // where it starts: "" for the home folder
  split: 0.55, // the share of the height the upper tree takes while both show
  editors: [], // more desktop editors: [{ name, command, args, remote? }] (editors.js)
  terminal_editor: "", // vi, nano, hx…: "" for $EDITOR, else vi
});

export function prefs() {
  const s = shared(KEY);
  return { ...DEFAULTS, ...(s && typeof s === "object" ? s : {}) };
}

export function setPrefs(patch) {
  setShared(KEY, { ...prefs(), ...patch });
}

// The panel's key commands, with default keys that work without editing keys.json.
//
// Each default is installed with `cx.bind_keys` under the key context `mod == file-transfer`,
// so it counts only while the keyboard is in this panel, and arrives as a command through
// `nextCommand()`, exactly as a binding in keys.json's section `mod:file-transfer` would. A
// text field (and the editor's text) binds some keys of its own (Cmd+F, Cmd+W) and passes
// nothing on: those are installed again under `mod == file-transfer > Input`, which is as deep
// as the field.
//
// A binding in keys.json's section `mod:file-transfer` for the same command replaces the
// default (the default is then left out), so a person can move any of these keys.
//
// Herdr drops every binding a script made whenever keys.json changes, and puts back only its
// own: so they are installed again whenever `keys()` says anything else (watch()).
//
// Adapted from fieldkeys.js of Herdr Power Tools' file-editor (Apache-2.0).
import { keys, window } from "herdr";
import { formatShortcut } from "./shortcut.js";

export const MOD = "file-transfer";

// [command, macOS key, key elsewhere, also in text fields]. "cmd" is the platform key: Cmd on
// macOS, Super elsewhere, so elsewhere the defaults use Ctrl, as Linux and Windows apps do (the
// keys Herdr Power Tools gives its editor and explorer on Windows).
const DEFAULTS = [
  ["save", "cmd-s", "ctrl-s", false],
  ["close", "cmd-w", "ctrl-w", true],
  ["find", "cmd-f", "ctrl-f", true],
  ["replace", "cmd-alt-f", "ctrl-h", true],
  ["find-next", "cmd-g", "f3", false],
  ["find-prev", "cmd-shift-g", "shift-f3", false],
  ["escape", "escape", "escape", false],
  ["preview", "cmd-shift-v", "ctrl-shift-v", true],
  ["bold", "cmd-b", "ctrl-b", false],
  ["italic", "cmd-i", "ctrl-i", false],
  ["code", "cmd-e", "ctrl-e", false],
  ["link", "cmd-k", "ctrl-k", false],
  // Off macOS, Ctrl+Shift+X is Herdr's own (close the pane): left for keys.json.
  ["strike", "cmd-shift-x", null, false],
  ["bullets", "cmd-shift-8", "ctrl-shift-8", false],
  ["numbers", "cmd-shift-7", "ctrl-shift-7", false],
  ["tasks", "cmd-shift-9", "ctrl-shift-9", false],
  ["comment", "cmd-/", "ctrl-/", false],
  ["line-up", "alt-up", "alt-up", false],
  ["line-down", "alt-down", "alt-down", false],
  ["duplicate", "cmd-shift-d", "ctrl-shift-d", false],
  ["next-same", "cmd-d", "ctrl-d", false],
  ["next-change", "alt-f3", "alt-f3", false],
  ["prev-change", "alt-shift-f3", "alt-shift-f3", false],
  ["split-right", "cmd-\\", "ctrl-\\", true],
  ["other-side", "cmd-alt-\\", "ctrl-shift-\\", true],
  // The tree's. Undo takes back the last move, rename or Trash; in the editor's text, the
  // text's own undo comes first (it is bound deeper).
  ["save-copy", "cmd-shift-s", "ctrl-shift-s", true],
  // No key by default: Cmd-, and Ctrl-, are Herdr's own Settings.
  ["settings", null, null, false],
  ["undo", "cmd-z", "ctrl-z", false],
  ["copy-path", "cmd-alt-c", "alt-shift-c", false],
  ["copy-relative-path", "cmd-alt-shift-c", "alt-shift-r", false],
  ["delete", "cmd-backspace", "delete", false],
];

const mac = () => window()?.platform === "macos";

// The commands keys.json binds for this mod, by command name.
function userBound() {
  const out = new Map();
  for (const k of keys() ?? []) {
    if (!k?.keys || typeof k.action !== "string" || !k.action.startsWith(`${MOD}.`)) continue;
    if (k.section !== `mod:${MOD}` && k.section !== `mod:${MOD} > Input`) continue;
    const name = k.action.slice(MOD.length + 1);
    if (!out.has(name)) out.set(name, k.keys);
  }
  return out;
}

// The key for a command, as keys.json or the defaults bind it, or null.
export function keyOf(command) {
  const user = userBound().get(command);
  if (user) return user.includes(" ") ? null : user;
  const d = DEFAULTS.find(([name]) => name === command);
  return d ? (mac() ? d[1] : d[2]) ?? null : null;
}

// "Save (Ctrl S)": what a control does, and its key.
export function hint(text, command) {
  const k = keyOf(command);
  return k ? `${text} (${formatShortcut(k, mac())})` : text;
}

let bound = null;
const sign = () => JSON.stringify([keys() ?? [], window()?.platform ?? ""]);

// Installs the defaults unless they are in already. Not from render(): see watch().
export function bind(cx) {
  const now = sign();
  if (now === bound) return;
  const user = userBound(), list = [];
  for (const [name, macKey, otherKey, field] of DEFAULTS) {
    if (user.has(name)) continue;
    const keystroke = mac() ? macKey : otherKey, action = `${MOD}.${name}`;
    if (!keystroke) continue;
    list.push({ keystroke, action, context: `mod == ${MOD}` });
    if (field) list.push({ keystroke, action, context: `mod == ${MOD} > Input` });
    // Ctrl+W closes a file on a Mac as well, as it does in the editor of Herdr Power Tools.
    if (name === "close" && mac()) list.push({ keystroke: "ctrl-w", action, context: `mod == ${MOD}` }, { keystroke: "ctrl-w", action, context: `mod == ${MOD} > Input` });
  }
  // keys.json's own `mod:file-transfer > Input` section binds nothing by itself since Herdr
  // 0.1.17: its keys are installed here, as deep as a field.
  for (const k of keys() ?? []) {
    if (k?.section === `mod:${MOD} > Input` && k.keys && k.action) list.push({ keystroke: k.keys, action: k.action, context: `mod == ${MOD} > Input` });
  }
  try {
    if (list.length) cx.bind_keys(list);
  } catch (e) {
    console.log(`${MOD}: the default keys were not installed: ${e}`);
  }
  bound = now;
}

// From render(), which may not bind: installs them again a step later when keys.json changed.
// The step is a sleep, never `await null`, so the bindings stay this mod's.
export function watch(cx) {
  if (sign() === bound) return;
  cx.spawn(async (cx) => { await cx.sleep(0); bind(cx); });
}

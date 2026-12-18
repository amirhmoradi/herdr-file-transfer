// gpui-kit and gpui-base for Node: every element is a chain that takes any call and keeps its
// children, so a render can be walked (texts()). States keep a value and a selection.
const chain = (kind) => {
  const node = { kind, items: [], handlers: {} };
  const proxy = new Proxy(node, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (prop === "then") return undefined;
      return (...args) => {
        if (prop === "child") target.items.push(args[0]);
        else if (prop === "children") target.items.push(...(args[0] ?? []));
        else if (prop === "when") { if (args[0]) return args[1](proxy) ?? proxy; }
        else if (prop === "id") target.id = args[0];
        else if (prop.startsWith("on_")) (target.handlers[typeof args[0] === "string" && args.length > 1 ? `${prop}:${args[0]}` : prop] ??= []).push(args.at(-1));
        return proxy;
      };
    },
  });
  return proxy;
};
export class View {}
export const div = () => chain("div");
export const svg = (path) => { const n = chain("svg"); n.items.push({ svg: path }); return n; };
export const image = (path) => { const n = chain("image"); n.items.push({ image: path }); return n; };
export const h_flex = () => chain("h_flex");
export const v_flex = () => chain("v_flex");
export const v_virtual_list = (...args) => chain("v_virtual_list");
const handlers = () => {
  const on = {};
  return { on: (name, fn) => { (on[name] ??= []).push(fn); }, emit: (name, e, cx) => (on[name] ?? []).forEach(fn => fn(e, cx)) };
};
class State {
  constructor(o = {}) { Object.assign(this, handlers()); this.text = o.value ?? ""; this.sel = { start: 0, end: 0 }; this.o = o; }
  value() { return this.text; }
  set_value(v) { this.text = v; }
  selected_range() { return this.sel; }
  set_selected_range(r) { this.sel = r; }
  focus() { State.focused = this; }
  is_focused() { return State.focused === this; }
  release() {}
  static new(o) { return new this(o); }
}
const stateLike = cls => new Proxy(cls, {
  get(target, prop) {
    if (prop in target) return target[prop];
    return undefined;
  },
});
const loose = (cls) => {
  // Any method a test did not write does nothing.
  return class extends cls {
    constructor(o) {
      super(o);
      return new Proxy(this, { get: (t, p) => (p in t ? t[p] : typeof p === "string" ? () => undefined : undefined) });
    }
  };
};
export const EditorState = stateLike(loose(State));
export const InputState = stateLike(loose(State));
export const TextareaState = stateLike(loose(State));
export const Editor = { new: () => chain("Editor") };
export const Input = { new: () => chain("Input") };
export const Textarea = { new: () => chain("Textarea") };
export const TextView = { markdown: () => chain("TextView"), new: () => chain("TextView") };
export const ScrollHandle = { new: () => ({ scroll_to_item() {}, offset: () => ({ x: 0, y: 0 }), set_offset() {}, bounds: () => null, release() {} }) };
export const VirtualListScrollHandle = ScrollHandle;
export const Scrollbar = { vertical: () => chain("Scrollbar"), horizontal: () => chain("Scrollbar"), both: () => chain("Scrollbar") };

// Every text drawn, in order.
export function texts(node) {
  if (node == null || typeof node === "boolean") return [];
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(texts);
  if (node.items) return node.items.flatMap(texts);
  return [];
}
// The first element with this id.
export function find(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const item of node.items ?? []) { const f = find(item, id); if (f) return f; }
  return null;
}

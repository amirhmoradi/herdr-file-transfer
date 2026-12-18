// Resolves the modules Herdr gives a mod (herdr, gpui-kit, gpui-base) to the stubs beside this
// file, so main.js and editor.js load in Node. Registered by smoke.test.mjs.
const stubs = { herdr: "herdr.mjs", "gpui-kit": "gpui.mjs", "gpui-base": "gpui.mjs" };
export async function resolve(specifier, context, next) {
  if (stubs[specifier]) return { url: new URL(stubs[specifier], import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}

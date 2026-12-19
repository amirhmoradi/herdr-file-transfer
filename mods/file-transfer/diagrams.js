// Mermaid diagrams in the Markdown preview: a ```mermaid fence is drawn as a picture.
//
// The drawing happens outside the mod runtime, in Node (bin/render-mermaid.mjs, with the bundled
// beautiful-mermaid and elkjs): the 1.5 MB bundle would hold up the panel. Each diagram is drawn
// once for its text and the theme's colors, into <app home>/data/file-transfer-diagrams/, and
// shown from there. Without Node the fence stays as text, with a note why.
//
// Adapted from Filer Pro (https://github.com/Srv-02/herdr-filerpro, preview/diagrams.js), itself
// from herdr-files-plus by jjongkwann: MIT, see NOTICE.
import { appHome, exec, readTextFile } from "herdr";
import { mkdir, writeFile, unlink } from "fs/promises";
import { hash, colorsFor, FONT, RENDER_VERSION, MAX_DIAGRAMS, MAX_DIAGRAM_CHARS } from "./mermaid.js";

const DIR = "data/file-transfer-diagrams";
const NODES = ["node", "/opt/homebrew/bin/node", "/usr/local/bin/node", "/home/linuxbrew/.linuxbrew/bin/node"];
const NO_NODE = "Install Node.js to draw diagrams";

// The text blocks of a preview (`blocks`: [{ type: "text", text, start, end }], as
// markdown-images.mjs makes them, or the whole page) with every ```mermaid or ~~~mermaid fence
// taken out as { type: "mermaid", source, start, end } (offsets in the page's text). A block the
// image scan shortened (prefixLength) is left whole.
export function withDiagrams(page, blocks) {
  if (!/^\s*(`{3,}|~{3,})[ \t]*mermaid[ \t]*\r?$/m.test(page)) return blocks;
  const out = [];
  for (const block of blocks ?? [{ type: "text", text: page, start: 0, end: page.length }]) {
    if (block.type !== "text" || block.prefixLength) { out.push(block); continue; }
    out.push(...split(block.text, block.start));
  }
  return out;
}

function split(text, base) {
  const out = [], lines = text.split("\n");
  let at = 0, from = 0, n = 0;
  const offsets = lines.map(l => { const o = at; at += l.length + 1; return o; });
  const keep = (start, end) => { if (end > start && text.slice(start, end).trim()) out.push({ type: "text", text: text.slice(start, end), start: base + start, end: base + end }); };
  for (let i = 0; i < lines.length; i++) {
    const open = /^(`{3,}|~{3,})[ \t]*mermaid[ \t]*\r?$/.exec(lines[i]);
    if (!open) continue;
    const fence = new RegExp(`^${open[1][0]}{${open[1].length},}[ \\t]*\\r?$`);
    let close = -1;
    for (let j = i + 1; j < lines.length; j++) if (fence.test(lines[j])) { close = j; break; }
    if (close < 0) break;
    keep(from, offsets[i]);
    const end = close + 1 < lines.length ? offsets[close + 1] : text.length;
    out.push({ type: "mermaid", source: lines.slice(i + 1, close).join("\n").replace(/\r$/gm, ""), start: base + offsets[i], end: base + end, n: n++ });
    from = end;
    i = close;
  }
  keep(from, text.length);
  return out;
}

let node = null, noNode = false;
async function runNode(args) {
  if (noNode) throw new Error(NO_NODE);
  for (const cmd of node ? [node] : NODES) {
    try {
      const r = await exec(cmd, args, { timeout: 60000 });
      node = cmd;
      return r;
    } catch (e) {
      if (/time[d ]*-?\s*out/i.test(String(e?.message ?? e))) throw new Error("Drawing the diagram took too long");
    }
  }
  noNode = true;
  throw new Error(NO_NODE);
}

// Draws one diagram in the theme `t`: { asset, width, height } (asset: under the app home), or
// throws with what went wrong, one line.
export async function drawDiagram(source, t) {
  if (source.length > MAX_DIAGRAM_CHARS) throw new Error(`The diagram is too large (over ${MAX_DIAGRAM_CHARS.toLocaleString()} characters)`);
  const colors = colorsFor(t), full = JSON.stringify([RENDER_VERSION, source, colors, FONT]), key = hash(full);
  const base = `${appHome()}/${DIR}/${key}`;
  const known = async () => {
    try {
      const meta = JSON.parse(await readTextFile(`${base}.json`));
      return meta?.key === full && meta.width > 0 ? { asset: `${DIR}/${key}.svg`, width: meta.width, height: meta.height } : null;
    } catch { return null; }
  };
  const hit = await known();
  if (hit) return hit;
  await mkdir(`${appHome()}/${DIR}`, { recursive: true });
  const input = `${base}.${Math.random().toString(36).slice(2, 8)}.mmd`;
  await writeFile(input, source);
  let r;
  try { r = await runNode([`${appHome()}/mods/file-transfer/bin/render-mermaid.mjs`, input, base, JSON.stringify(colors)]); }
  catch (e) { await unlink(input).catch(() => {}); throw e; }
  const made = await known();
  if (made) return made;
  await unlink(input).catch(() => {});
  throw new Error(String(r?.stderr ?? "").split("\n").map(l => l.trim()).find(Boolean) ?? "The diagram could not be drawn");
}

export const MOST_DIAGRAMS = MAX_DIAGRAMS;

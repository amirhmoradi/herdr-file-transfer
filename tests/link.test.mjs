// Ctrl-click on a path the terminal shows over two or more rows: Herdr hands link.js the part on
// the row clicked, and link.js finds the whole path in the terminal's rows (stand-ins here).
import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

register(new URL("./host/loader.mjs", import.meta.url));
const { host, shared } = await import("./host/herdr.mjs");
const { handleLink, wrappedPaths } = await import("../mods/file-transfer/link.js");

const dir = mkdtempSync(join(tmpdir(), "ft-link-"));
const deep = join(dir, "projects", "my-project", "docs", "architecture");
mkdirSync(deep, { recursive: true });
const file = join(deep, "overview-of-the-system.md");
writeFileSync(file, Array.from({ length: 50 }, (_, i) => `line ${i + 1}`).join("\n"));
writeFileSync(join(dir, "a.txt"), "a");
writeFileSync(join(dir, "b.txt"), "b");
test.after(() => rmSync(dir, { recursive: true, force: true }));

const COLS = 40;
// Rows as a terminal shows `text` soft-wrapped at COLS.
const soft = text => {
  const out = [];
  for (let at = 0; at < text.length; at += COLS) out.push({ text: text.slice(at, at + COLS), wrapped: at + COLS < text.length });
  return out;
};
const click = async (raw, rows) => {
  host.rows = rows; host.cols = COLS;
  host.shared.delete("file-transfer.open");
  const r = await handleLink({ link: { kind: "file", raw, path: raw.replace(/:\d+$/, "") }, source: { terminal: "1", machine: null, cwd: dir, pane: null, tab: null, space: null } });
  return { r, open: shared("file-transfer.open") };
};

test("a soft-wrapped path opens from a click on its first row", async () => {
  const rows = [{ text: "$ make" }, ...soft(`error in ${file}:12 here`), { text: "$" }];
  const first = rows[1].text.split(" ").pop();
  const { r, open } = await click(first, rows);
  assert.equal(r, "handled");
  assert.equal(open.path, file);
  assert.equal(open.line, 12);
});

test("and from a click on its last row", async () => {
  const rows = soft(`error in ${file}:7`);
  const last = rows.at(-1).text.trim();
  const { r, open } = await click(last, rows);
  assert.equal(r, "handled");
  assert.equal(open.path, file);
  assert.equal(open.line, 7);
});

test("and from its middle row, over three rows", async () => {
  const rows = soft(`${file}${"x".repeat(0)}`);
  assert.ok(rows.length >= 3, "the path spans three rows");
  const { r, open } = await click(rows[1].text, rows);
  assert.equal(r, "handled");
  assert.equal(open.path, file);
});

test("a path an agent broke onto an indented next line (a hard wrap) opens too", async () => {
  const cut = file.length - 12;
  const rows = [
    { text: `  ⎿  Read ${file.slice(0, cut)}` },
    { text: `     ${file.slice(cut)} (50 lines)` },
    { text: "" },
  ];
  for (const raw of [file.slice(0, cut), file.slice(cut)]) {
    const { r, open } = await click(raw, rows);
    assert.equal(r, "handled", raw);
    assert.equal(open.path, file, raw);
  }
});

test("two paths on two lines are not joined into one", async () => {
  const rows = [{ text: join(dir, "a.txt") }, { text: join(dir, "b.txt") }];
  const { open } = await click(join(dir, "a.txt"), rows);
  assert.equal(open.path, join(dir, "a.txt"));
  const { open: second } = await click(join(dir, "b.txt"), rows);
  assert.equal(second.path, join(dir, "b.txt"));
});

test("a path on one row is left as it was, and a missing one is passed on", async () => {
  const rows = [{ text: `cat ${join(dir, "a.txt")}` }];
  assert.deepEqual(wrappedPaths(join(dir, "a.txt"), rows), []);
  const { r } = await click(join(dir, "nope.txt"), [{ text: join(dir, "nope.txt") }]);
  assert.equal(r, "pass");
});

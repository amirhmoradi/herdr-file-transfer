# File Transfer

Herdr's Files panel with upload and download, file management and an editor.
The person browses the folder of the terminal they are in, on this computer or
on another machine, and moves files between their computer and that folder:
buttons in the header and on each row, the row's menu, drag and drop onto the
tree, and a strip at the bottom that shows each transfer's progress. The tree
also makes, moves, renames, duplicates and deletes files, with undo. A click on
a file opens it in an editor drawn in the tree's place: tabs, two sides, find
and replace, Markdown tools, previews of Markdown, pictures, PDF, Office files,
CSV, SVG and HTML, and unsaved text kept across restarts. A Ctrl-click on a
path in a terminal opens that file in the panel; on a URL, the browser.

![File Transfer](preview.png)

## What you see

A card that fills its block: `background` fill, 1px `border`, 10px corners,
13px text. Top to bottom:

- **Header**, 42px, 1px `border` below. With the tree: "Files" in semibold,
  the shown folder's name (12px `dim`, right-aligned, truncated), a reveal
  button while the editor shows a file of this folder, a file icon with the
  number of open files (back to the editor) while any is open, then 22px icon
  buttons: new folder, upload, download (13px icons in `muted`, `raised` fill
  on hover, tooltips). With the editor: a "‹ Files" control first (back to the
  tree), the shown file's path from the shown folder (or whole, outside it,
  with the whole path as a tooltip), and only the download button.
- **Tree**, fills the rest and scrolls, 5px padding. Rows are 28px, 7px
  corners, indented 18px per level: a chevron for folders (12px, `dim`), the
  file type's icon (16px, Material Icon Theme: by name, by extension, by
  parent folder, open or closed for folders, light variants on a light
  theme), the name. What the repository ignores is faded: name in `dim`, icon
  at 45%. A changed file has its git mark at the right (`A` in `ansi2`, `D`
  and `U` in `ansi1`, `M` in `blocked`); a folder with changes inside, a 7px
  dot in that color. A nested repository that the outer one ignores shows a
  git icon. A file with unsaved text has a ● in `accent`. The row under the
  pointer shows upload (folders), download and "⋯" buttons at its right. The
  editor's file (or the closed folder it is in) has `selected` fill; rows
  selected with modifiers `selection` fill; the keyboard's row `selected`
  fill while the tree has the keyboard; a drop target `selected` fill and
  its contents `hover`. Rows being dragged are at 50%. Under the list, room
  to drop into the shown folder and to right-click for its menu.
- **Editor**, in the tree's place while a file is open (editor.js). Each side:
  a strip of tabs (the file's Material icon, its name, italic in Geist Mono's
  italic for a preview tab, a pin for a pinned one, ● for unsaved; the shown
  tab `background` fill), then the side's buttons (Wrap, Preview or Edit, ±N
  changes, Find), the find bar while open, the text (Herdr's `Editor`, line
  numbers, syntax colors) with a 6px strip of change marks at its right, or
  the preview, and a 24px status strip (size, lines, chars, line endings,
  pages, dimensions, rows × cols, Unsaved or Read-only, SSH). Two sides stand
  left and right or one above the other, with a 1px line between them; the
  side without the keyboard is veiled slightly.
- **Popups and dialogs**, drawn like Herdr's own: the row's menu (236px, 31px
  rows with a 14px icon, section headings in 11px `dim`, lines between
  groups), the tab's menu (216px, 28px rows), the name dialog (440×214: a
  title, the field, Cancel and Save), and the delete question (440×196, a red
  "Delete Permanently" button).
- **Question bar**, only to ask whether to replace what a transfer would
  overwrite: 1px `border` above, `surface` fill, 10px padding, one line of
  12px text, then Cancel and a primary Replace (`solid` fill).
- **Transfers strip**, only while there are transfers. 1px `border` above. One
  line per transfer, newest first, at most four: an upload or download arrow
  (13px), the item's name (or "3 items"), a status at the right in 11px `dim`,
  and a ✕ button. Under a running transfer with a known percentage, a 3px
  track in `border` with an `accent` bar. Under a failed one, the error in
  11px `muted`, wrapped. With more than four, a last line says how many more.

## How it behaves

- The panel follows the focused pane: its folder and its machine. While a mod
  pane has the focus (this one, opened as a pane), it keeps the folder of the
  terminal that had it before, in that tab.
- The tree loads a folder's entries when it opens (500 at most a folder, 5,000
  in all), and watches the shown folder here; a machine's folder is polled.
  One `git status --porcelain=v1 -z --ignored=matching` scan per repository at
  a time, shared by every copy of the panel, gives the marks, the folder dots
  and what is ignored; a nested repository's folder gets its own scan once
  opened.
- A click on a folder opens or closes it. A click on a file opens it in the
  editor as a preview tab, which the next one replaces; a double click keeps
  it. Alt-click opens it on the editor's other side. Keyboard, while the tree
  has it: ↑/↓ move, → opens a folder (or goes into it), ← closes it (or goes
  to its parent), Enter opens, Space previews and keeps the keyboard in the
  tree, Shift-↑/↓ select.
- Cmd-click (Ctrl-click off macOS) adds a row to the selection or takes it
  out; Shift-click selects a range from the anchor. A drag of a selected row
  takes all the selected (a folder's contents go with it); the menu of a
  selected row is for all of them: Add to Chat, Download…, Copy, Copy Path,
  Copy Relative Path, and Delete or Move to Trash.
- Dragging rows onto a folder (or under the list, for the shown folder) moves
  them, after checking them all: a taken name, two of one name or a folder
  into itself refuse the whole drop. A notification says what moved where and
  the undo key. Dragging a row onto a terminal pastes its path (Herdr's
  `drag_paths`). Files dropped from the desktop are uploaded into the folder
  they land on.
- The row's menu (a popup: this mod again, with `props.menu`): the name as a
  heading, Add to Chat, Download…, Upload Files… and Upload Folder… (folders),
  Open Diff and Open History (when the git-diff mod of Herdr Power Tools is
  installed), the desktop apps for a local item (VS Code, Obsidian, the
  default app, Show in File Manager), New File…, New Folder…, Find in
  Folder… (when project-search is installed), Rename…, Duplicate, Copy and
  Paste (macOS and Windows), Copy Path, Copy Relative Path, then Move to
  Trash (macOS and Windows, here) or Delete Permanently…. A right-click on the
  header or under the list: the folder's uploads, download, new file and
  folder, and its path. ↑/↓ move, Enter runs, Esc closes.
- A popup or a dialog is gone before what it asked for could run, so it
  leaves a request in shared state (`file-transfer.request`, `ops.js`) and the
  panel takes it on its next draw. Changes run one at a time.
- Undo (Cmd-Z, Ctrl-Z elsewhere, while the tree has the keyboard) takes back
  the last move, rename or Trash, within five minutes. A duplicate is named
  `name copy.ext`, `name copy 2.ext`. A new file opens in the editor.
- Moves and renames reach the editor: a tab of a moved file goes on under its
  new path. A deleted file's tab closes, unless it has unsaved text, which
  stays with a note that the file is gone.
- Editor: one side or two. Each side has its tabs, its shown file and its
  find bar; key commands go to the side that last had the keyboard. A tab
  dragged onto the other side moves there; onto its own strip, in its order.
  A side left empty closes. The tab's menu: Close, Pin or Unpin, Close Others,
  Close to the Right, Close All (pinned tabs stay), Split Right and Split
  Down (or Move to Other Side), Preview to the Side for Markdown, Copy Path,
  Copy Relative Path, Add to Chat, Download…, Reveal in Files, and Open
  History. The last tab closed shows the tree again.
- Open files, their order, sides, pins, wrap, preview and unsaved text are
  kept in the panel's `localStorage` (key `editor`) a moment after each
  change; the panel's next start opens them again with the drafts.
- A save writes only if the file is still what was read; else a notice offers
  Keep my text or Load the file. A file without unsaved text takes what
  changed on disk when it is looked at again. On a machine the file is read
  and written through herdr-core (`remote.js`).
- Changes since the last commit: the file's `HEAD` text is diffed with the
  editor's text (diff.js) and drawn as marks in a strip beside it; ±N and
  next-change/prev-change go through them.
- Previews: Markdown rendered by `TextView.markdown` with its pictures (read
  from the project, at most 32), find matches lit in it; pictures decoded to a
  bounded PNG (sips on macOS; ImageMagick 7 or 6, else
  `gdk-pixbuf-thumbnailer` on Linux) with fit, zoom, pan and 1:1; PDF pages
  rendered with `pdftoppm` or `mutool`; Word, PowerPoint, Excel and
  OpenDocument through LibreOffice (`document-preview.py`); CSV and sheets as
  a paged grid, CSV cells edited in place; SVG as a picture; HTML as a
  snapshot (`html-preview.py`) or in the browser. Staged under
  `<app home>/data/file-transfer-preview/`.
- Key commands arrive through `nextCommand()` and go to the editor while it is
  shown, else to the tree: see keys.js for their default keys.
- Header upload, or a folder row's upload: the system picker for files opens
  (the menu also offers a folder). Download: the system folder picker opens
  with the button "Download here".
- Add to Chat finds the agent to type into: of the agents in the shown tab,
  the focused terminal if it is one, else the one marked focused, else the one
  that changed last; with no agent there, the focused terminal; with neither,
  a warning notification "No chat to add to". It focuses that terminal
  (`pane.focus {terminal}`), puts `@<relative path> ` on the clipboard (quoted
  if it has spaces; one for each item), runs `terminal.paste`, and after
  500 ms puts the old clipboard text back if the clipboard still holds the
  paths.
- Ctrl-click (Cmd-click on macOS) on a file path in a terminal: the panel
  comes into view (its stack child is selected and hidden parents are shown)
  and opens the file in the editor, selecting the line the path names. A
  folder inside the shown folder is revealed and opened in the tree. If no
  layout block holds the mod, it opens as a pane to the right of the clicked
  pane. Paths that do not exist, and folders outside the shown folder, are
  passed on.
- A path the terminal shows over several rows reaches link.js as the part on
  the row clicked (Herdr finds links one row at a time). link.js reads the
  terminal's last 512 rows (`terminalRows`), finds the part there, and joins
  the pieces next to it: across soft wraps (a row marked `wrapped`, the path
  running to its edge) always, and across hard wraps (the path ends one row's
  text and the next row's text, after its indent, goes on with path
  characters) as candidates. The longest candidate that exists wins, before
  the part itself; its `:line` suffix gives the line.
- Ctrl-click on an http(s) URL opens it in this computer's browser.
- Before a transfer starts, the destination is checked for the same names. If
  any are there, the question bar asks to Replace.
- A transfer's arrow is `accent` while it runs, `ansi2` when done, `ansi1`
  when failed, `dim` when cancelled. Its status reads "Connecting…" while the
  method is being worked out, then a percentage or a braille spinner (no
  percentage for tar over ssh), then "Done", "Failed" or "Cancelled"
  ("Stopping…" in between).
- ✕ on a running transfer cancels it and removes what it had put in temporary
  places. ✕ on a failed one dismisses it. Done and cancelled ones leave by
  themselves after 8 seconds.
- A notification is posted when a transfer finishes ("Uploaded <name>", "to
  <folder>") or fails (with the error).
- After an upload, the tree reloads at once.
- Hovering a transfer's name shows where it goes and the method.
- On Windows the transfer buttons are off; the tree and the editor still work.
- A 30px line under the header (tree only): Up one level, Go to /, the shown
  folder's path (`~/…`, cut at the front), Back to the terminal's folder (while
  another is shown), Refresh and ⋯ (the folder's menu). The folder shown instead
  of a terminal's is kept per terminal (a pane id) on `globalThis`
  (`file-transfer.nav.v1`) until Back, or a change of machine; open folders
  are carried over (browse.js `carryFolders`). Double-click on a folder and
  Show as Root show it. A machine's folder is read again only on Refresh,
  after the panel's own changes and on coming back to the window, unless
  `poll_machines` is on. `/` and folders above home are polled, not watched.
- Settings are one shared value, `file-transfer.settings` (prefs.js), read by
  the panel, the menu and the dialogs: `hide_dotfiles`, `show_sizes`,
  `poll_machines`, `this_computer`, `this_computer_root`, `split`, `editors`,
  `terminal_editor`. The gear opens the Settings dialog (props
  `{ settings: true }`).
- File sizes come from the listing script (`stat` per file) and show in 11px
  `dim` at the row's right. Calculate Size runs a `find … -exec stat` sum with
  a two minute watchdog and shows `~1.2 MB` on the folder's row.
- Show This Computer adds a second tree under the first: the same class,
  made with `Object.create(FileTransfer.prototype)` (a `new` View would be
  started as a second panel by Herdr) a `cx.sleep(0)` after the draw that saw
  the setting (no focus handle in a draw), fixed to a local folder, sharing
  the panel's editor, transfers and questions. A 5px line between them
  resizes; its 28px head says "This computer" with ✕.
- Copy / Cut / Paste use a shared clipboard `file-transfer.clip`
  `{ op, on, paths }`. Paste: same machine `cp -Rp` / `mv` (PLACE script);
  this computer to a machine an upload, the other way a download, machine
  to machine a download into `~/.cache/herdr-file-transfer/relay/<id>` then
  an upload (jobs chain with `then`). Cut removes the originals after the copy
  succeeded. Taken names ask Replace or Skip Those.
- Select Files puts a 14px checkbox on each row; a click toggles; a 32px bar
  under the tree: "N selected", Add to Chat, send, Download…, Copy, Cut,
  Delete, ✕.
- Extract Here / Extract to "stem/" (archives.js EXTRACT, one `sh -c` where
  the archive is): lists the entries and refuses absolute paths and `..`,
  unpacks into `.extract.XXXXXX` beside it, reports links pointing outside,
  then moves what came out in place, refusing a taken name.
- Permissions… (perms.js, a 460×360 dialog): a 3×3 matrix of 16px boxes and
  an octal field in step, warnings in `blocked`, "Also everything inside" for
  folders (`chmod u=rwX,…` on everything but links). Special bits are kept.
- Open in VS Code / Cursor / Zed (editors.js) for the installed ones; over SSH
  for a machine's file with the target transfers use. Edit in Terminal:
  `pane.split { direction: "down", argv }` under the terminal, same machine.
- Markdown ```` ```mermaid ```` fences become pictures (diagrams.js): Node runs
  bin/render-mermaid.mjs with the bundled renderer, into
  `data/file-transfer-diagrams/<hash>.svg` with a `.json` beside it holding
  the full key; a failure shows the fence as code with the reason under it.
- Full Tab: `tab.new { mod: "file-transfer", props: { viewer: { path, on,
  preview } } }`; that copy shows only the editor and closes its tab with
  its last file. PDF Two Pages shows the odd page and the next side by side,
  ‹ › step two; Width scales the page to the pane's width.
- Save a Copy writes `stem copy[ n].ext` beside the file with `expected:
  null` (never over a file) and opens it.

## Built from

One mod, `mods/file-transfer/`. Its tree started as Herdr's shipped `files`
mod, by way of the `file-explorer` mod of Herdr Power Tools (Apache-2.0),
whose menu, dialogs, file operations and selection it takes; its editor is
that project's `file-editor` mod, made into a part of the panel. The
browsing, the two trees, the tools and the Mermaid drawing follow Filer Pro
(https://github.com/Srv-02/herdr-filerpro, MIT).

- `mod.json`: `{ "place": "none", "title": "File Transfer", "palette": [...],
  "link_handlers": [...] }` with one palette entry, "File Transfer: open
  beside this pane", running `pane.split { direction: "right", mod:
  "file-transfer" }`, and the link rules `{ "kind": "file", "pattern": "." }`
  and `{ "kind": "url", "pattern": "^https?://" }`.
- `link.js`: exports `handleLink`.
- `main.js`: the view: the tree, the transfers, and the host of the editor.
  Opened with `props.menu`, `props.naming`, `props.confirm` or
  `props.tabMenu` it is the menu, the name dialog, the delete question or a
  tab's menu instead. Props: `method` (`"rsync" | "ssh" | "hc"`, optional)
  forces how files travel; `streams` (1 to 16, default 4) is how many
  connections a large transfer uses at once.
- `editor.js`: `FileEditor` (made by the panel: `init(host, cx)`, `render`,
  `command`, `open`, `moved`, `gone`, `current`, `unsaved`, `close`) and
  `TabMenu`. It asks its host `editorShown()`, `editorClosed()`,
  `reveal(path, on)`, `relative(path, on)`, `canTransfer()` and
  `fileAction(name, path, on)`.
- `keys.js`: the key commands' default keys, installed with `cx.bind_keys`
  under `mod == file-transfer` (and `> Input` for those that must win in a
  text field); a binding in keys.json's `mod:file-transfer` replaces one.
- `menu.js`, `naming.js`, `confirm.js`: the popup and dialogs. `ops.js`: the
  requests and what runs them. `selection.js`: selection, drop planning and
  undo records. `icons.js` and `icons/`: Material Icon Theme's icons and the
  map from names to them. `external-apps.js`, `app-config.js`: the desktop
  apps of the menu. `sh.js`: `sh` everywhere (Git's on Windows).
  `shortcut.js`: key labels.
- `edit.js` (text tools), `diff.js` (change marks), `remote.js` (saving on a
  machine), `preview.js`, `documents.js`, `markdown-media.js`,
  `markdown-images.mjs`, `media-zoom.mjs`, `document-preview.py`,
  `html-preview.py`: the editor's parts.
- `browse.js` (navigation, hidden files, sizes), `prefs.js` (settings),
  `settings.js` (its dialog), `archives.js`, `perms.js` (its dialog),
  `editors.js`, `diagrams.js`, `mermaid.js`, `bin/render-mermaid.mjs` and
  `mermaid.bundle.js` (beautiful-mermaid with elkjs, run by Node only), and
  `licenses/` for the bundle's notices.
- `transfer.sh`: a POSIX `sh` worker that runs on this computer.
- Lucide icons (24px viewBox, stroke 2): upload, download, close, more, chat,
  save, arrows, chevrons, folder-plus, file, folder, pin, reveal, open, copy,
  clipboard, file-plus, trash, square-pen, layers, search, clock, files,
  git-compare, settings.

To put it in place of the Files panel: `layout.clone { name: "main" }`, then
in the clone give the block with id `files` the content
`{ "mod": "file-transfer" }`. The block keeps its id, so the tab bar's Files
button still opens it.

`herdr` functions: `spaces`, `panes`, `focused`, `agents`, `window`, `theme`,
`settings`, `props`, `exec`, `hc`, `readTextFile`, `writeTextFile`,
`watchFolder`, `home`, `appHome`, `pickFiles`, `pickFolder`, `notify`,
`shared`, `setShared`, `checking`, `nextCommand`, `keys`, `layout`, `run`,
`openOverlay`, `closeOverlay`; `localStorage`. Elements: `div`, `svg`,
`image`, `h_flex`, `v_flex`, `v_virtual_list`, `Editor`/`EditorState`,
`Input`/`InputState`, `Textarea`, `TextView.markdown`, `ScrollHandle`,
`Scrollbar`, with `.on_drop`, `.drag_paths`, `.on_window_mouse_move`,
`.on_window_mouse_up`, `.on_mouse_down_out`, `.on_pinch`, `.on_scroll_wheel`,
`.track_focus`, `.track_scroll`, `.on_key_down`, `.tooltip`, `.frames`,
`.on_size_change`.

Programs: `sh`, `tar`, `cp`, `rsync`, `ssh`, `split`, `dd`, `od`, `du`, `hc`,
`git`, optionally `gzip`, `python3`, `pdftoppm`/`pdfinfo` or `mutool`,
`soffice`, ImageMagick or `gdk-pixbuf-thumbnailer`, `gdbus`, and `xdg-open`
or `open` on this computer; `sh`, `tar`,
`dd`, `du`, `mktemp`, `git` and optionally `rsync` and `gzip` on the machine;
`mkdir`, `mv`, `cp`, `rm` where the shown folder is.

The file operations (`ops.js`) each run one `sh -c` script where the folder
is: make, move, copy and delete refuse a name that is taken and report a
source that is gone with their own exit codes. The Trash is macOS's
`/usr/bin/trash` and Windows' Recycle Bin. Names that are empty, `.`, `..`,
or contain `/` or control characters are refused before anything runs.

`handleLink({ link, source })`: for a URL, runs `xdg-open`, then `open`, then
`cmd /c start`, and answers "handled" at the first that exits 0, else "pass".
For a file, it takes `link.path`, `link.raw`, and `link.raw` without a
`:line[:column]` or `#L<n>` suffix (a `file:` URI is decoded instead), and
runs one script on `source.machine` that resolves each against `source.cwd`
(`~` is `$HOME`) and prints `d` or `f` and the physical absolute path of the
first that exists. None: "pass". Then it writes
`setShared("file-transfer.open", { id, at, path, on, dir, line })`, walks
`layout()` to the block whose `content.mod` is the mod, runs `layout.select`
on each stack above it and `layout.show` on each hidden node, and answers
"handled". The view reads the shared value on every render, acts once per
`id`, and ignores one older than 15 seconds (shared values outlive a restart).

`transfer.sh` commands, all called through `exec("sh", [script, ...])`
(`start` through `exec("env", ["HFT_STREAMS=<n>", "HFT_GZIP=<0|1>", "sh", script, ...])`):

- `probe <ssh-target>` prints `rsync`, `ssh` or `hc`, followed by ` gz` when
  both sides have `gzip`: it logs in with
  `ssh -o BatchMode=yes -o ConnectTimeout=15`, then checks for a local rsync
  of at least 3.1 and a remote one of at least 3.0, else for `tar` on both
  sides, else `hc`. The view keeps the answer per machine for 10 minutes and
  probes even when `method` is forced (except to `hc`), to learn about gzip.
- `start <job-folder> <method> <up|down> <remote> <dest> <src>...` starts a
  detached worker in its own process group and returns at once. The worker
  writes `log`, `pid` and, when it ends, `rc` into the job folder.
- `status <job-folder>` prints `rc=<n|running|dead>` and the log's last lines.
- `cancel <job-folder>` signals the worker's process group.
- `clean <job-folder>` deletes the job folder.

Methods: `local` is `cp -Rp`. `rsync` is
`rsync -a -s -z --partial --no-inc-recursive --info=progress2 -e "ssh ..."`.
`ssh` pipes `tar -cf - | gzip -1` into `gzip -dc | tar -xf -` through ssh
(without gzip when `HFT_GZIP` is not 1). `hc` makes a tar archive, gzip'd when
both sides have gzip, moves it in 4 MiB pieces with
`hc exec --on <machine> [-i]`, `HFT_STREAMS` at a time with one retry each,
and unpacks it on the other side.

Parallel ssh, for `rsync` and `ssh` when `HFT_STREAMS` is over 1. Upload,
when the items take at least `HFT_PAR_MIN` bytes (16 MiB): the archive is
written to the job folder, cut into up to `HFT_STREAMS` ranges of whole
1 MiB blocks, and each range goes `dd | ssh` into
`${TMPDIR:-/tmp}/herdr-file-transfer.<12 random hex>/p.<k>` on the machine,
which echoes the part's size every second for progress. A last connection
checks every part's size, unpacks `cat p.* | gzip -dc | tar -xf -`, and
removes the folder. Download (always, so a small one needs one connection):
one connection runs a script that measures the items with `du`; under 16 MiB
it answers `S gz|raw` and streams the archive on the same connection; else it
writes the archive into the temporary folder and answers
`P gz|raw <folder> <bytes>`, and the parts come back with `ssh dd` in
parallel, are checked against the size, and are joined and unpacked here
while the machine's copy is removed. Progress lines read
`<done> of <total> MB  <rate> MB/s  <n>%`. Archives are built as `-C <parent> ./<name>` for
each item, so they hold only the picked names.

The machine's ssh target comes from `hc machine ls --json` (`target`, and
`via`: a machine with `via` set always uses `hc`). A target like
`user@host:2222` becomes `user@host` with `-p 2222`.

The job list lives on `globalThis` under
`Symbol.for("herdr-file-transfer.v1")`, so it survives a hot reload and is
shared by every copy. A 1 second `cx.timer` polls `status` for running jobs
and drops finished ones after 8 seconds. Job folders are in
`~/.cache/herdr-file-transfer/jobs/`.

## Watch out

- `exec` ends a command after at most 10 minutes and `hc exec` passes at most
  8 MB each way. That is why transfers run detached and why the `hc` method
  works in 4 MiB pieces.
- The detached worker must have stdin, stdout and stderr redirected, or `exec`
  waits for it. Start it with `setsid` where there is one, else with perl's
  `POSIX::setsid`, so cancel can signal the whole group. `set -m` does not
  work without a terminal in dash.
- In dash, `kill -TERM -- -<pgid>` fails ("Illegal number"). Use
  `kill -s TERM -- -<pgid>`.
- POSIX `sh` has no `pipefail`: write the left side's exit code to a file and
  check it, or a failed remote `tar` looks like success.
- Do not put a scrollbar with `max_h` on the transfers strip: it takes the
  whole maximum height even with one line. List at most four instead.
- `refreshIfDue` does nothing while the window is inactive. Call `refresh`
  directly after an upload.
- A row's action buttons call `cx.stop_propagation()` so the row itself is
  not clicked.
- There is no element width in percent. The progress bar's width comes from
  the root's `on_size_change`, divided by `settings().zoom`.
- A Ctrl-click also focuses the clicked terminal, which changes the shown
  folder and resets the preview a moment after the link arrives. Keep the
  request for 1.5 seconds and apply it again after such a change.
- Herdr adds the mod to `link_handlers` only on a personal layout. Shipped
  layouts never run it.
- `writeTextFile` works on this computer only. On a machine, save with
  `exec("sh", ...)`: `exec` has no stdin, so pass the text as arguments, at
  most 32,768 UTF-16 units each (Linux refuses one argument over 128 KiB), not
  splitting a surrogate pair, appended with `printf "%s" "$2" >>"$1"` to a
  `mktemp` file, then `cat` it over the target (keeps owner, mode and links)
  and read the file back to compare.
- `writeTextFile(path, text, expected)` rejects when the file is no longer
  `expected`; read the file again to tell that from other errors. Overwrite
  passes what is on disk now as `expected`.
- `readTextFile` turns invalid UTF-8 into U+FFFD. Saving that text would
  change the file's bytes, so such files are read-only.
- A row's drop calls `cx.stop_propagation()` so the tree's own drop does
  not also fire.
- A key bound in keys.json's section `mod:<name> > Input` binds nothing since
  Herdr 0.1.17: keys that must win inside a text field are installed with
  `cx.bind_keys` under `mod == <name> > Input`. Herdr drops script bindings
  whenever keys.json changes, so install them again when `keys()` changes;
  `bind_keys` is illegal in `render`, so do it a `cx.sleep(0)` later.
- A task begun in `render` must `await cx.sleep(0)` first, never `await
  null`: that continuation can run as another mod.
- Read `props()` in `init` and `render` only. Views with the same props share
  `localStorage`.
- A popup or dialog is a new copy of the mod: it cannot run what it asks for.
  It leaves a request in shared state for the panel.
- On a mod pane's focus Herdr gives the keyboard to the window on its next
  draw: take it back a moment later where it must stay.
- There is no command to type text into a terminal: `terminal.send_key`
  takes one key, and `terminal.paste` pastes the clipboard into the focused
  terminal. Focus the terminal first, then paste. `read_from_clipboard` is
  `undefined` for an image, which cannot be put back.
- GPUI's `image` has no error callback: decode a picture to a bounded PNG
  first, and give each version a new path, or GPUI shows its cached texture.
- The mod's folder name is written in several files (`MOD` in keys.js and
  link.js, and the icon and helper paths): replace every `file-transfer` if
  the folder is renamed.
- The system pickers, pointer drags and real key presses cannot be driven
  from a script. Check them by hand. The rest is covered by `node --test
  'tests/*.test.mjs'`, which runs the panel against stand-ins for Herdr.
- It assumes macOS or Linux where the app runs, and a Unix-like machine.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/file-transfer` passes.
- In a space on an ssh machine, uploading a 30 MB file shows a percentage and
  a bar, ends in "Done", the file appears in the tree without a manual
  refresh, and its checksum matches on the machine.
- Uploading the same file again asks to Replace.
- Downloading a folder with a file whose name has a space and an apostrophe
  gives an identical folder (`diff -r`).
- Cancelling a running transfer shows "Cancelled", leaves no `rsync`, `ssh` or
  `tar` process behind, and no `herdr-file-transfer.*` folder in the
  machine's temp folder.
- With `props: { method: "hc" }`, an upload and a download both end in "Done"
  with matching checksums.
- Uploading into a folder that was deleted on the machine shows "Failed" with
  the error under it and posts an error notification.
- In a space on this computer, a download copies the item to the picked folder.
- `node --test 'tests/*.test.mjs'` passes.
- Up shows the parent with the old folder open; Back returns; `cd` in the
  terminal does not move the tree while it is away. Double-click on a folder
  shows it alone.
- Hide Hidden Files hides `.env` and `.gitignore`; Show File Sizes shows
  `61 B` on a file; Calculate Size shows `~…` on a folder.
- With This computer on, Download to This Computer on a machine's file puts it
  in the lower tree's folder. Cut on a file there and Paste in a folder of the
  upper tree moves it. Paste where the name exists asks Replace or Skip Those.
- Extract to "pkg/" on `pkg.tar.gz` makes `pkg/` with its files; again, it is
  refused; a tar with `/etc/passwd` in it is refused with nothing written.
- Permissions… on a folder with "Also everything inside" to 750 leaves a
  script inside at 750 and a text file at 640.
- A Markdown file with a mermaid flowchart shows the diagram in its preview.
- Full Tab opens the file in a new tab; Two Pages shows pages 1 and 2.
- In a row's menu, Rename… to a free name renames the item on the machine and
  in the tree; to a taken name refuses and changes nothing. Undo renames it
  back.
- Dragging two selected files onto a folder moves both, and one undo moves
  both back. Dragging a row onto a terminal pastes its path there.
- New File… in a folder's menu makes the file there and opens it in the
  editor. New Folder… from the header's button makes it in the shown folder.
- Copy Relative Path on `src/app.js` puts `src/app.js` on the clipboard; Copy
  Path puts its full path there.
- With Claude Code running in the tab, Add to Chat on a file puts
  `@src/app.js ` in its prompt, the keyboard is in that terminal, and a
  second later the clipboard holds what it held before.
- On Linux, Delete Permanently… asks, and Delete Permanently removes a folder
  and what is in it; Cancel removes nothing. Its open tab closes.
- The tree shows file type icons, `node_modules` faded in a repository that
  ignores it, and a dot on a folder with a changed file inside.
- With the panel closed, a Ctrl-click on `/tmp/x.txt:40` in a terminal on an
  ssh machine opens the panel on that file with line 40 in view; on
  `https://example.com`, the browser opens it.
- Opening a text file, typing and pressing Ctrl-S (Cmd-S on macOS) saves it,
  locally and on an ssh machine; `cat` on the machine shows the new text, and
  its mode and owner are unchanged.
- Typing, then quitting and starting Herdr again: the file is open again with
  the typed text, unsaved, and its row shows ●.
- Clicking three files in turn leaves one italic tab; double-clicking one
  leaves it upright and the next click adds a second tab.
- Changing the file in a terminal while it has unsaved text shows the notice;
  Keep my text and Load the file each do what they say.
- Ctrl-\ puts the file on a second side; Preview to the Side on a Markdown
  file shows its rendered page beside the text, following the typing.
- A PDF, a picture, a Word file and a CSV each show their preview; a CSV
  cell edited and saved changes that cell in the file.
- Opened with the palette entry, the pane shows the folder of the terminal
  beside it.

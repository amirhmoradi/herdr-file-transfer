# File Transfer

Herdr's Files panel with upload and download. The person browses the folder of
the terminal they are in, on this computer or on another machine, and moves
files between their computer and that folder: buttons in the header and on
each row, drag and drop onto the tree, and a strip at the bottom that shows
each transfer's progress. Rows can also be renamed and deleted and folders
made, and text files edited (with find and replace) and saved in place, here or on the machine. A Ctrl-click on a path in a terminal opens that file in the panel; on a
URL, the browser.

![File Transfer](preview.png)

## What you see

A card that fills its block: `background` fill, 1px `border`, 10px corners,
13px text. Top to bottom:

- **Header**, 42px, 1px `border` below. Left: "Files" in semibold. Then the
  shown folder's name, 12px `dim`, right-aligned, truncated. Right: three 22px
  icon buttons, new folder, upload, download, 13px icons in `muted`, `raised` fill on
  hover, each with a tooltip. While a file is previewed the header starts with
  a "←" back control, shows the file's path instead of the folder's name, and
  keeps only the download button. With unsaved changes a ● (10px, `accent`,
  tooltip "Unsaved changes") follows the path, then a save button ("Save
  (⌘S)" on macOS, "Save (Ctrl+S)" elsewhere), a braille spinner in its place
  while saving. A previewed file outside the shown folder
  shows "…/" and the last two parts of its path, with the whole path as a
  tooltip.
- **Tabs**, under the header while any file is open: 32px, `surface` fill, 1px
  `border` below, 4px side padding, scrolling sideways. A tab is 28px high,
  at most 200px wide, 6px top corners, 12px text, the file's name truncated
  (`name · folder` when two open files share a name), italic for a preview
  tab. The shown tab has `background` fill, `foreground` text and a 1px
  `border` frame open at the bottom; the others `muted` text, `foreground`
  under the pointer. At its right an 18px close control: ✕ (11px, `muted`,
  `raised` under the pointer), visible on the shown tab and under the
  pointer; ● in `accent` instead while the file has unsaved changes and the
  pointer is elsewhere. Tooltip: the whole path.
- **Tree**, fills the rest and scrolls. Rows are 28px, 7px corners, `hover`
  fill under the pointer, indented 18px per level. A folder row has a chevron
  (12px, `dim`) and a folder icon (14px, `muted`); a file row has a file icon.
  A git mark sits at the right of a changed row: `A` in `ansi2`, `D` and `U`
  in `ansi1`, `M` in `blocked`. The row under the pointer also shows its
  action buttons at the far right: upload (folders only), download and "⋯".
  A file with unsaved changes has a ● in `accent` after its name.
- **Editor**, in place of the tree when a file is open: a code editor with
  line numbers and syntax colors from the theme. A file that cannot be saved
  safely is read-only, with one 11px `dim` line under it, 1px `border` above:
  "Read-only · too large to edit here" or "Read-only · not valid UTF-8".
- **Find bar**, between the header and the editor while open: `surface`
  fill, 1px `border` below, 6px by 8px padding, two rows 6px apart. First
  row: a 20px chevron (`dim`, right when replace is hidden, down when shown;
  absent for read-only files), the search field (26px, 6px corners, 1px
  `input` border, `ansi1` for an invalid pattern, `background` fill) holding
  three 20px toggles at its right, "Aa", "ab" and ".*" in 11px (`accent`
  border and `raised` fill when on, `muted` text when off), then the count in
  11px (`dim`, `ansi1` for "No results" or an error), then the up and down
  arrows and ✕ as 22px icon buttons. Replace row: a 20px gap, the replace
  field, and 26px "Replace" and "All" buttons.
- **Question bar**, only while there is something to decide. 1px `border`
  above, `surface` fill, 10px padding: one line of 12px text, then
  right-aligned 26px buttons. "Upload into <folder>" has Cancel, Folder… and
  Files… (Files… is the primary button: `solid` fill, `solid_foreground`
  text). "<name> is already in <folder>. Replace?" has Cancel and Replace. A row's
  menu shows the row's name with Cancel, Copy relative path, Copy path, a
  primary Add to chat, then New folder (folders only), Rename and Delete; the
  buttons wrap onto a second line in a narrow panel. A tab's menu has only
  Cancel and the three path buttons. "Save your changes to "<name>"?" has Cancel,
  Discard and Save. ""<name>" changed on disk since you opened it. Keep your
  version or the one on disk?" has Cancel, Use the disk's and Keep mine.
  "Cannot save "<name>"" shows the error and has Cancel and Try again.
  "Rename <name>" and "New folder in <folder>"
  add a 30px text input (`background` fill, 1px `accent` border) above Cancel
  and a primary Rename or Create; an error shows under the input in 11px
  `ansi1`. "Delete "<name>" and everything in it? This cannot be undone." has
  Cancel and a Delete button with `ansi1` fill and `background` text.
- **Transfers strip**, only while there are transfers. 1px `border` above. One
  line per transfer, newest first, at most four: an upload or download arrow
  (13px), the item's name (or "3 items"), a status at the right in 11px `dim`,
  and a ✕ button. Under a running transfer with a known percentage, a 3px
  track in `border` with an `accent` bar. Under a failed one, the error in
  11px `muted`, wrapped. With more than four, a last line says how many more.

## How it behaves

- The panel follows the focused pane: its folder and its machine. Opened as a
  pane itself, it keeps showing the folder of the terminal that was focused
  before it. Agent statuses are not shown; this mod does not look at agents.
- Clicking a folder row opens or closes it. Clicking a file row opens it in
  the editor.
- Typing in the editor keeps the text as a draft, shared by every copy of the
  panel and kept across a reload of the mod, keyed by machine and absolute
  path; back at the original text, the draft goes. Opening the file again
  shows the draft. Cmd-S (Ctrl-S on Linux and Windows) or the save button
  writes it. Indentation (tabs, 2 or 4 spaces) is guessed from the file, and a
  file with CRLF line endings is saved with CRLF.
- A save first checks that the file is still the text it was opened with. If
  not, the question bar asks: Keep mine saves over it, Use the disk's drops
  the draft and opens the file again. After a save the tree reloads.
- Clicking a file row opens it in a preview tab, which the next click on
  another file replaces (a preview tab with unsaved changes is not
  replaced). A double click on the row or the tab, or typing, keeps it. A new
  tab goes right after the shown one. More than 20: the oldest without
  unsaved changes closes.
- Each tab keeps its own `EditorState`, so its cursor, scroll and undo
  survive switching. Showing a tab without unsaved changes reads the file
  again and takes the disk's text if it changed.
- "←" shows the tree, with the tabs kept and none selected.
- ✕ or a middle click closes a tab and shows its right-hand neighbour, else
  its left, else the tree. With unsaved changes it shows that tab and asks
  Save, Discard or Cancel; Save closes it once it has saved.
- Rename moves a tab (and its draft) with its file; delete closes it.
- Leaving a folder keeps its tabs for coming back, but frees their editors;
  drafts keep the edits and the editors are made again when shown.
- Cmd-F opens the find bar and focuses the search, filled with the editor's
  selection when it is on one line, and selects the first match after where
  the cursor was. Cmd-Alt-F on macOS, Ctrl-H elsewhere, also opens the replace
  row. Typing searches as you go. Enter and Shift-Enter, Cmd-G and
  Cmd-Shift-G, F3 and Shift-F3, or the arrows, select the next or previous
  match, wrapping around. Esc closes the bar and gives the editor the
  keyboard.
- Matches are counted up to 10,000; the current one is the editor's
  selection. Case-insensitive unless "Aa"; "ab" wraps the search in `\b`; ".*"
  takes it as a JavaScript regular expression with the `m` flag. Empty
  matches are skipped.
- Replace replaces the selected match (with no match selected, it selects
  the next one) and selects the next. Enter in the replace field does the
  same. All, or Cmd-Enter in the bar, replaces every match as one edit;
  the count then reads "Replaced 12". With ".*" the replacement expands `$1`,
  `$<name>`, `$&`, `$$`, `\n`, `\t` and `\\`; otherwise it is literal.
  Replacing marks the file unsaved like typing does.
- The find bar stays open across files and searches each one as it opens.
- Header upload, or a folder row's upload: the question bar asks Files… or
  Folder…, then the system picker opens (several files, or one folder).
- Dropping files or folders from the desktop onto a folder row uploads into
  it; onto a file row, beside it; onto the empty part of the tree, into the
  shown folder.
- Row download, header download (the whole shown folder, or the previewed
  file): the system folder picker opens with the button "Download here".
- "⋯" on a row, or a right-click on it, opens the row's menu in the question
  bar. Rename opens the input with the name filled in and selected up to its
  extension. The header's new-folder button asks for a name in the shown
  folder; New folder in a folder's menu, inside that folder, which is then
  opened. Enter confirms, Esc cancels and the keyboard goes back to the
  terminal. A taken name is refused with "That name is already taken" and the
  input stays. Delete removes the item for good after its second click.
  Afterwards the tree reloads; open folders under a renamed folder stay open.
  A change of shown folder closes the question bar.
- A right-click on a tab opens the same menu with only the path buttons.
  Copy relative path copies the path from the shown folder (`.` for the
  folder itself; a file outside it stays whole); Copy path copies the full
  path on the folder's machine. Either posts a short "Copied" notification.
- Add to chat finds the agent to type into: of the agents in the shown tab,
  the focused terminal if it is one, else the one marked focused, else the one
  that changed last; with no agent there, the focused terminal; with neither,
  a warning notification "No chat to add to". It focuses that terminal
  (`pane.focus {terminal}`), puts `@<relative path> ` on the clipboard (quoted
  if it has spaces), runs `terminal.paste`, and after 500 ms puts the old
  clipboard text back if the clipboard still holds the path.
- Ctrl-click (Cmd-click on macOS) on a file path in a terminal: the panel
  comes into view (its stack child is selected and hidden parents are shown)
  and previews the file, selecting the line the path names. A file inside the
  shown folder also has the folders above it opened in the tree. A folder
  inside the shown folder is opened in the tree. A file elsewhere on the
  terminal's machine is previewed by its absolute path, and its download
  button downloads it. If no layout block holds the mod, it opens as a pane
  to the right of the clicked pane. Paths that do not exist, and folders
  outside the shown folder, are passed on.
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
- On Windows the transfer buttons and drops are off; the tree and the
  editor still work.

## Built from

One mod, `mods/file-transfer/`, started as a copy of Herdr's shipped `files`
mod (tree, git marks, refresh timing are its code, unchanged).

- `mod.json`: `{ "place": "none", "title": "File Transfer", "palette": [...],
  "link_handlers": [...] }` with one palette entry, "File Transfer: open
  beside this pane", running `pane.split { direction: "right", mod:
  "file-transfer" }`, and the link rules `{ "kind": "file", "pattern": "." }`
  and `{ "kind": "url", "pattern": "^https?://" }`.
- `link.js`: exports `handleLink`.
- `main.js`: the view. Props: `method` (`"rsync" | "ssh" | "hc"`, optional)
  forces how files travel.
- `transfer.sh`: a POSIX `sh` worker that runs on this computer.
- Icons: `upload.svg`, `download.svg`, `close.svg`, `more.svg`, `save.svg`,
  `arrow-up.svg`, `arrow-down.svg`,
  `folder-plus.svg`, `file.svg`, `folder.svg`,
  `chevron-right.svg`, `chevron-down.svg` (Lucide, 24px viewBox, stroke 2).

To put it in place of the Files panel: `layout.clone { name: "main" }`, then
in the clone give the block with id `files` the content
`{ "mod": "file-transfer" }`. The block keeps its id, so the tab bar's Files
button still opens it.

`herdr` functions: `spaces`, `panes`, `focused`, `window`, `theme`, `settings`,
`props`, `exec`, `hc`, `readTextFile`, `writeTextFile`, `watchFolder`, `home`, `appHome`,
`pickFiles`, `pickFolder`, `notify`, `shared`; in `link.js`: `exec`, `run`,
`panes`, `layout`, `setShared`. Elements: `div`, `svg`, `h_flex`, `v_flex`,
`Editor`/`EditorState`, `Input`/`InputState`, with `.on_drop`, `.on_hover`,
`.on_mouse_down("right")`, `.on_key_down`, `.tooltip`, `.frames`,
`.on_size_change`.

Programs: `sh`, `tar`, `cp`, `rsync`, `ssh`, `split`, `hc`, and `xdg-open` or
`open` on this computer; `sh`, `tar`, `dd`, `mktemp` and optionally `rsync` on
the machine; `mkdir`, `mv`, `rm` where the shown folder is.

New folder, rename and delete each run one `sh -c` script through
`exec(..., { on })` with a 10 minute timeout: `mkdir -- <path>`,
`mv -- <from> <to>`, both after checking that the new name is free (`-e` or
`-L`), and `rm -rf -- <path>`. The absolute paths and the machine are fixed
when the question opens. Names that are empty, `.`, `..` or contain `/` are
refused before anything runs.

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

`transfer.sh` commands, all called through `exec("sh", [script, ...])`:

- `probe <ssh-target>` prints `rsync`, `ssh` or `hc`: it logs in with
  `ssh -o BatchMode=yes -o ConnectTimeout=15`, then checks for a local rsync
  of at least 3.1 and a remote one of at least 3.0, else for `tar` on both
  sides, else `hc`.
- `start <job-folder> <method> <up|down> <remote> <dest> <src>...` starts a
  detached worker in its own process group and returns at once. The worker
  writes `log`, `pid` and, when it ends, `rc` into the job folder.
- `status <job-folder>` prints `rc=<n|running|dead>` and the log's last lines.
- `cancel <job-folder>` signals the worker's process group.
- `clean <job-folder>` deletes the job folder.

Methods: `local` is `cp -Rp`. `rsync` is
`rsync -a -s --partial --no-inc-recursive --info=progress2 -e "ssh ..."`.
`ssh` pipes `tar -cf -` into `tar -xf -` through ssh. `hc` makes a tar
archive, moves it in 4 MiB pieces with `hc exec --on <machine> [-i]`, and
unpacks it on the other side. Archives are built as `-C <parent> ./<name>` for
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
- A row's drop must stop the tree's drop from also firing: the row records
  the time and the tree ignores drops within 200 ms of it.
- A row's action buttons call `cx.stop_propagation()` so the row itself is
  not clicked.
- There is no element width in percent. The progress bar's width comes from
  the root's `on_size_change`, divided by `settings().zoom`.
- A Ctrl-click also focuses the clicked terminal, which changes the shown
  folder and resets the preview a moment after the link arrives. Keep the
  request for 1.5 seconds and apply it again after such a change.
- Herdr adds the mod to `link_handlers` only on a personal layout. Shipped
  layouts never run it.
- Build the question bar's buttons by reassigning (`buttons =
  buttons.child(...)`), not by calling `.child` for its side effect.
- Esc reaches the question bar only while its input has the keyboard.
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
- Cmd-S: `on_key_down` on the panel's root sees keys while the editor holds
  the keyboard; compare `e.keystroke` with `"cmd-s"`, which means Ctrl-S on
  Linux and Windows. No `keys.json` entry is needed.
- The editor has no find or highlight of its own. `set_selected_range`
  shows a match and scrolls to it. `replace(text)` replaces the selection
  as one undo step, so Replace all selects the whole text and replaces it
  with the new text once. Call the draft update yourself after a
  programmatic replace.
- Enter in an `Input` fires `submit`; Shift-Enter reaches the bar's
  `on_key_down` and may also submit. Record when Shift-Enter was pressed and
  ignore a submit within 100 ms of it.
- All per-file state lives on the tab object. The view's `file`, `code`,
  `original`, `readonly`, `saving` and `fileError` are getters of the shown
  tab, so code written for one open file keeps working, and an assignment to
  one throws: write to the tab instead.
- There is no command to type text into a terminal: `terminal.send_key`
  takes one key, and `terminal.paste` pastes the clipboard into the focused
  terminal. Focus the terminal first, then paste. `read_from_clipboard` is
  `undefined` for an image, which cannot be put back.
- Herdr binds Cmd-W, Ctrl-Tab and Cmd-Alt-arrows globally. Do not take them
  for file tabs.
- Keep drafts on the `globalThis` store, not on the view: the view is made
  again on reload and when the shown folder changes.
- `set_selected_range` on the editor's `EditorState` is what scrolls to the
  line; there is no scroll call.
- The mod's folder name is the constant `MOD` at the top of `main.js` and of
  `link.js`. Icons, `transfer.sh` and the layout block are found through it; change it if
  the folder is renamed.
- The system pickers and drag and drop cannot be driven from a script. Check
  them by hand.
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
- In a row's menu, Rename to a free name renames the item on the machine and
  in the tree; to a taken name shows "That name is already taken" and changes
  nothing.
- New folder from the header makes the folder in the shown folder; from a
  folder's menu, inside that folder.
- Copy relative path on `src/app.js` puts `src/app.js` on the clipboard; Copy
  path puts its full path there.
- With Claude Code running in the tab, Add to chat on a file puts
  `@src/app.js ` in its prompt, the keyboard is in that terminal, and a
  second later the clipboard holds what it held before.
- Delete, then Delete again, removes a folder and what is in it; Cancel or a
  single click removes nothing.
- With the panel closed, a Ctrl-click on `/tmp/x.txt:40` in a terminal on an
  ssh machine opens the panel on that file with line 40 in view; on
  `sub/file.txt`, the file is previewed and "←" shows `sub` opened; on
  `https://example.com`, the browser opens it.
- Opening a text file, typing and pressing Cmd-S (Ctrl-S on Linux) saves it,
  locally and on an ssh machine; `cat` on the machine shows the new text, and
  its mode and owner are unchanged. A file with CRLF endings keeps them.
- Typing, going to another terminal and back: the tab is still there with
  the edits, and the file's row shows ●. Closing its tab asks; Discard closes
  it and the file on disk is unchanged.
- Clicking three files in turn leaves one italic tab; double-clicking one
  leaves it upright and the next click adds a second tab. Switching tabs
  keeps each one's cursor. Editing a file in a terminal, then showing its
  clean tab, shows the new text.
- Changing the file in a terminal after opening it, then saving, asks Keep
  mine or Use the disk's; each does what it says.
- A file with invalid UTF-8 opens read-only with the note under it.
- Cmd-F with "foo" selected finds every "foo" with the right count; Enter
  walks through them and wraps. "Aa", "ab" and ".*" change the count as
  expected; `a(` with ".*" reads "Invalid regular expression".
- Replace with `(\w+)=(\w+)` → `$2=$1` swaps one pair at a time; All swaps
  the rest, and one Cmd-Z brings them back. The file then shows ●.
- Opened with the palette entry, the pane shows the folder of the terminal
  beside it.

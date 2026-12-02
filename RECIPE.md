# File Transfer

Herdr's Files panel with upload and download. The person browses the folder of
the terminal they are in, on this computer or on another machine, and moves
files between their computer and that folder: buttons in the header and on
each row, drag and drop onto the tree, and a strip at the bottom that shows
each transfer's progress.

![File Transfer](preview.png)

## What you see

A card that fills its block: `background` fill, 1px `border`, 10px corners,
13px text. Top to bottom:

- **Header**, 42px, 1px `border` below. Left: "Files" in semibold. Then the
  shown folder's name, 12px `dim`, right-aligned, truncated. Right: two 22px
  icon buttons, upload then download, 13px icons in `muted`, `raised` fill on
  hover, each with a tooltip. While a file is previewed the header starts with
  a "←" back control, shows the file's path instead of the folder's name, and
  keeps only the download button.
- **Tree**, fills the rest and scrolls. Rows are 28px, 7px corners, `hover`
  fill under the pointer, indented 18px per level. A folder row has a chevron
  (12px, `dim`) and a folder icon (14px, `muted`); a file row has a file icon.
  A git mark sits at the right of a changed row: `A` in `ansi2`, `D` and `U`
  in `ansi1`, `M` in `blocked`. The row under the pointer also shows its
  action buttons at the far right: upload (folders only) and download.
- **Preview**, in place of the tree when a file is open: a read-only code view
  with line numbers and syntax colors from the theme.
- **Question bar**, only while there is something to decide. 1px `border`
  above, `surface` fill, 10px padding: one line of 12px text, then
  right-aligned 26px buttons. "Upload into <folder>" has Cancel, Folder… and
  Files… (Files… is the primary button: `solid` fill, `solid_foreground`
  text). "<name> is already in <folder>. Replace?" has Cancel and Replace.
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
- Clicking a folder row opens or closes it. Clicking a file row previews it.
- Header upload, or a folder row's upload: the question bar asks Files… or
  Folder…, then the system picker opens (several files, or one folder).
- Dropping files or folders from the desktop onto a folder row uploads into
  it; onto a file row, beside it; onto the empty part of the tree, into the
  shown folder.
- Row download, header download (the whole shown folder, or the previewed
  file): the system folder picker opens with the button "Download here".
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
- On Windows the buttons and drops are off; the tree and previews still work.

## Built from

One mod, `mods/file-transfer/`, started as a copy of Herdr's shipped `files`
mod (tree, previews, git marks, refresh timing are its code, unchanged).

- `mod.json`: `{ "place": "none", "title": "File Transfer", "palette": [...] }`
  with one palette entry, "File Transfer: open beside this pane", running
  `pane.split { direction: "right", mod: "file-transfer" }`.
- `main.js`: the view. Props: `method` (`"rsync" | "ssh" | "hc"`, optional)
  forces how files travel.
- `transfer.sh`: a POSIX `sh` worker that runs on this computer.
- Icons: `upload.svg`, `download.svg`, `close.svg`, `file.svg`, `folder.svg`,
  `chevron-right.svg`, `chevron-down.svg` (Lucide, 24px viewBox, stroke 2).

To put it in place of the Files panel: `layout.clone { name: "main" }`, then
in the clone give the block with id `files` the content
`{ "mod": "file-transfer" }`. The block keeps its id, so the tab bar's Files
button still opens it.

`herdr` functions: `spaces`, `panes`, `focused`, `window`, `theme`, `settings`,
`props`, `exec`, `hc`, `readTextFile`, `watchFolder`, `home`, `appHome`,
`pickFiles`, `pickFolder`, `notify`. Elements: `div`, `svg`, `h_flex`,
`v_flex`, `Editor`/`EditorState`, with `.on_drop`, `.on_hover`, `.tooltip`,
`.frames`, `.on_size_change`.

Programs: `sh`, `tar`, `cp`, `rsync`, `ssh`, `split`, `hc` on this computer;
`sh`, `tar`, `dd`, `mktemp` and optionally `rsync` on the machine.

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
- The mod's folder name is the constant `MOD` at the top of `main.js`. Icons
  and `transfer.sh` are found through it; change it if the folder is renamed.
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
- Opened with the palette entry, the pane shows the folder of the terminal
  beside it.

# File Transfer for Herdr

Upload, download, file management and text editing for
[Herdr](https://herdr.dev)'s Files panel, and Ctrl+Click on a path in a
terminal to open it there.

Herdr's built-in Files panel browses the folder of the terminal you are in, on
this computer or on a remote machine, but it cannot move files between the two.
This mod is that same panel with transfers added: pick files or folders on your
computer and send them into any folder of the tree, or download any file or
folder of the tree to a folder you pick. It also creates folders, renames and
deletes, edits and saves text files, and opens the files and URLs you
Ctrl+Click in a terminal or an agent's conversation, as an IDE does.

![File Transfer](preview.png)

## What it does

- **Upload** files or a whole folder into the shown folder (header button) or
  into any subfolder (the button on a folder's row).
- **Download** a file, a subfolder, or the whole shown folder to a folder you
  choose with the system picker.
- **Drag and drop** files and folders from your desktop onto the tree: onto a
  folder to upload into it, onto a file to upload beside it.
- **New folder, rename and delete** on any row of the tree, here or on a
  remote machine. Delete always asks first.
- **Copy a path or add it to the chat**: right-click a file or folder (or a
  tab) to copy its relative or full path, or to type `@path` into the agent
  in the current tab.
- **Edit text files** in place, here or on a remote machine: open a file,
  type, find and replace, and save with Cmd+S (Ctrl+S on Linux). Several files
  stay open in tabs. Unsaved changes are kept while
  you look elsewhere, and a file changed on disk is never overwritten without
  asking.
- **Ctrl+Click a path** (Cmd+Click on macOS) in a terminal or an agent's
  conversation to open the file in the panel, at the line the text names
  (`src/app.py:42`). The file can be anywhere on the terminal's machine, such
  as under `/tmp`, not only in the project folder. **Ctrl+Click a URL** to open
  it in your computer's browser.
- **Progress, cancel and errors** in a strip at the bottom of the panel, and a
  notification when a transfer finishes or fails.
- **Asks before replacing** anything that already exists at the destination.
- **Works with every machine Herdr reaches**: local folders, ssh machines
  (including Coder workspaces and other `ProxyCommand` hosts), and machines
  added with `hc machine add --via`.
- Transfers run detached, so they are not cut off by the 10 minute limit on a
  mod's commands, and they keep running if the panel reloads.

Everything else is Herdr's Files panel: lazy tree, git marks, syntax colors.

## Requirements

| Where | Needs |
|---|---|
| Your computer (where the Herdr app runs) | macOS or Linux, with `sh`, `tar` and `ssh`. `rsync` 3.1 or newer is optional and gives the best transfers. |
| The remote machine | A Unix-like system with `sh` and `tar`. `rsync` 3.0 or newer is optional. |

A Herdr app running on **Windows is not supported yet**: the panel still
browses and edits files, but the transfer buttons are hidden.

Tested with Herdr app 0.1.18 and herdr-core 0.1.23 on Linux, against a Coder workspace.

## Install

Ask your coding agent, inside Herdr:

> Add the mod from https://github.com/amirhmoradi/herdr-file-transfer and put it in place of my Files panel.

Or do it by hand:

```sh
git clone https://github.com/amirhmoradi/herdr-file-transfer
cp -R herdr-file-transfer/mods/file-transfer ~/.config/herdr-app/mods/
herdr-app check ~/.config/herdr-app/mods/file-transfer
```

The mod is now installed but not shown anywhere. Pick one of the two ways below.

### Show it beside a terminal

Open the command palette (`Ctrl+Shift+P`) and run **File Transfer: open beside
this pane**. It opens as a pane to the right of the focused terminal and shows
that terminal's folder. Close it like any pane.

### Put it in place of the Files panel

Herdr's own layouts are read-only, so this uses a copy of the layout:

```sh
herdr-app do layout.clone --name main --as main-transfer
```

Then open `~/.config/herdr-app/layouts/main-transfer.json`, find the block with
`"id": "files"` and change its `"mod": "files"` to `"mod": "file-transfer"`.
The **Files** button in the tab bar now opens this panel.

Ctrl+Click needs this way of showing it, or any other layout of your own: see
[Ctrl+Click in terminals](#ctrlclick-in-terminals).

`Ctrl+Shift+L` switches between layouts, so Herdr's original `main` is always
one key away. A cloned layout does not pick up later changes Herdr makes to
`main`; delete the clone and repeat these steps if you want them.

## Use

| To | Do |
|---|---|
| Upload into the shown folder | Click the upload arrow in the panel header, then **Files…** or **Folder…** |
| Upload into a subfolder | Hover the folder's row and click its upload arrow |
| Upload by dragging | Drop files or folders from your desktop onto the tree or onto a row |
| Download a file or folder | Hover its row and click the download arrow, then pick where it goes |
| Download the whole shown folder | Click the download arrow in the panel header |
| Edit a file | Click its row, then type in it |
| Save the file you are editing | Cmd+S (Ctrl+S on Linux), or the save button that appears in the header |
| Find in the file | Cmd+F (Ctrl+F on Linux) |
| Find and replace | Cmd+Option+F (Ctrl+H on Linux), or **›** at the left of the find bar |
| Keep a file open in a tab | Double-click its row or its tab, or start typing in it |
| Switch between open files | Click a tab |
| Go back to the tree | **←** in the header (the tabs stay open) |
| Close a tab | Its **✕**, or middle-click it |
| Drop your changes | Close the tab, then **Discard** |
| Download the file you have open | Click the download arrow in the header (it downloads the saved file, not unsaved changes) |
| Make a folder | Click the folder-plus button in the panel header; or, inside a subfolder, open that folder's menu and click **New folder** |
| Rename or delete | Hover the row and click **⋯**, or right-click the row, then **Rename** or **Delete** |
| Copy a file's or folder's path | Right-click its row or its tab, then **Copy relative path** (from the shown folder) or **Copy path** (the full path) |
| Add a file or folder to the chat | Right-click its row or its tab, then **Add to chat** |
| Open a file named in a terminal | Ctrl+Click the path (Cmd+Click on macOS) |
| Open a URL shown in a terminal | Ctrl+Click it |
| Cancel a running transfer | Click the ✕ on its line in the strip at the bottom |
| Clear a failed transfer | Click the ✕ on its line (finished ones clear themselves after 8 seconds) |

Hover a transfer's name to see where it is going and which method carries it.

If something with the same name is already at the destination, the panel asks
before starting. **Replace** overwrites files with the same path; a folder is
merged into the existing one, and files that exist only at the destination are
left alone.

Typing a name: Enter confirms, Esc cancels. A name that is already taken is
refused, never overwritten. **Delete is permanent**: it runs `rm -rf` on the
item, there is no trash, and a folder goes with everything in it. The panel
always shows what will be deleted and waits for a second click.

## Editing files

Clicking a file opens it in an editor with line numbers, syntax colors and the
file's own indentation (tabs or 2 or 4 spaces, guessed from the file). It works
like a basic code editor: undo, select, copy and paste, Tab to indent.

- **Saving**: Cmd+S (Ctrl+S on Linux and Windows) while the editor has the
  keyboard, or the save button in the header. A ● in the header, and on the
  file's row in the tree, means there are unsaved changes. Line endings stay
  as the file had them (CRLF stays CRLF).
- **Unsaved changes are kept** while Herdr runs: switching to another
  terminal, opening another file or a reload of the mod does not lose them,
  and the file reopens with them. Closing a tab with unsaved changes asks
  **Save**, **Discard** or **Cancel**. Quitting Herdr loses them.
- **Changed on disk**: before writing, the panel checks the file is still as
  it was when you opened it. If something else changed it (a `git pull`, an
  agent, another editor), it asks: **Keep mine** overwrites it with your
  version, **Use the disk's** drops your changes and shows the new file.
- **On a remote machine** the file is written through herdr-core: your text
  goes to a temporary file under the machine's `$TMPDIR` (or `/tmp`), which is
  then copied over the file, so its owner, permissions and links stay as they
  were. The file is read back afterwards to confirm it saved.
- **Read-only files**: files over 400,000 characters and files that are not
  valid UTF-8 open read-only, with a note at the bottom saying why: saving them
  here would cut them off or damage them. Binary files and files over 1 MiB
  have no preview at all.

### Tabs

Every file you open gets a tab in a strip under the header, as in VS Code:

- A single click opens a **preview** tab, in italics. The next file you click
  replaces it, so browsing the tree does not pile up tabs. Double-click the
  row or the tab, or start typing, and the tab stays.
- Each tab keeps its cursor, scroll and undo history while you switch. A tab
  without unsaved changes picks up what changed on disk when you come back
  to it.
- **←** goes back to the tree; the tabs stay open, with none selected.
- **✕** (shown under the pointer and on the selected tab) or a middle click
  closes a tab. A tab with unsaved changes shows ● in place of ✕, and asks
  before closing. Two open files with the same name also show their folder.
- Each folder and machine the panel shows keeps its own tabs. Going to
  another terminal and back brings them back.
- At most 20 tabs: opening one more closes the oldest without unsaved
  changes.

Herdr already uses Cmd+W and Ctrl+Tab for its own tabs, so file tabs have no
keyboard shortcuts.

### Find and replace

Cmd+F (Ctrl+F on Linux and Windows) opens a find bar above the file; text
selected on one line becomes the search. Cmd+Option+F (Ctrl+H on Linux and
Windows), or the **›** at its left, adds the replace row.

| To | Do |
|---|---|
| Go to the next or previous match | Enter or Shift+Enter in the search field; Cmd+G or Cmd+Shift+G (F3 or Shift+F3) anywhere; or the arrows |
| Match case, whole words, regular expressions | **Aa**, **ab** and **.\*** in the search field |
| Replace the selected match | **Replace**, or Enter in the replace field. With no match selected it selects the next one first |
| Replace every match | **All**, or Cmd+Enter in the bar. One Undo puts them all back |
| Close the bar | Esc, or **✕** |

The count reads "3 of 12", "No results", or "Invalid regular expression". The
current match is shown as the editor's selection; other matches are not
highlighted. With regular expressions, the replacement can use `$1`, `$<name>`,
`$&` and `$$`, and `\n`, `\t`; without them it is inserted as typed. Searches
use JavaScript regular expressions, with `^` and `$` matching at each line.
Read-only files can be searched but not replaced.

There are no multiple cursors, autocomplete or new-file action yet.

### Paths and the chat

Right-click a row of the tree, or an open file's tab, for its menu:

- **Copy relative path** copies the path from the shown folder, such as
  `src/app.js`. That folder is the one the terminal beside the panel is in, so
  an agent there reads the path the same way. The shown folder itself is `.`.
- **Copy path** copies the full path. For a folder on a remote machine that
  is the path on that machine.
- **Add to chat** types `@src/app.js ` into the agent in the current tab and
  moves the keyboard there, so you can keep typing your message. Claude Code,
  Codex and most other agents read `@path` as the file or folder to look at. A
  path with spaces is quoted: `@"my notes.md"`. Nothing is sent: the text goes
  where you type, and you press Enter when you are ready.

**Add to chat** picks the agent you focused last in the current tab. With no
agent in the tab, it types into the focused terminal. Herdr cannot type text
into a terminal directly, so the mod pastes it: it puts the text on the
clipboard, pastes, then puts back what the clipboard held half a second later.
An image on the clipboard is not put back.

## Ctrl+Click in terminals

![Ctrl+Click on a path opens it in the panel](link.png)

Herdr finds the paths and URLs in terminal text; this mod decides what a
Ctrl+Click on one does. It works the same in a shell and in an agent's
conversation, on this computer and on remote machines.

- **A file** opens in the panel's editor, and the panel comes
  into view if it was closed. A relative path is read from the terminal's
  current folder, `~` is the home folder on the terminal's machine. With a
  line (`file.py:42`, `file.py:42:7`, `file.py#L42`) the editor opens at that
  line. A file inside the shown folder also opens the folders above it in the
  tree, so **←** shows where it is. A file outside it shows the end of its
  path in the header; hover it for the whole path.
- **A folder** inside the shown folder is opened in the tree. Other folders
  are left to Herdr.
- **An `http` or `https` URL** opens in the default browser of the computer
  the Herdr app runs on (`xdg-open` on Linux, `open` on macOS).
- A path that does not exist is left to Herdr, as is everything else.

Herdr takes link handlers from your own layouts only, not from its shipped
ones. The first time the mod is in one of your layouts (the clone made above
is one), Herdr adds it to that layout's `link_handlers` by itself. To turn
Ctrl+Click handling off and keep the rest, remove `"file-transfer"` from
`link_handlers` at the end of the layout file.

If the mod is not placed in the shown layout, the file opens in a File
Transfer pane beside the terminal.

Herdr does not treat every piece of text as a path: a bare word such as
`README.md` or `src/app` without a `./` in front is usually not a link.

## How files travel

The mod picks the best method each machine supports and remembers it for ten
minutes:

| Method | Used when | Notes |
|---|---|---|
| copy | The folder is on this computer | `cp -Rp` |
| rsync | The machine is an ssh machine and both sides have a recent `rsync` | Shows progress in percent. A cancelled or broken transfer of a large file resumes where it stopped. |
| tar over ssh | ssh works but `rsync` is missing or too old on one side | No percentage, only a spinner. |
| herdr-core | The machine was added with `--via`, or ssh is not usable from a script | Slowest. Sends a tar archive through `hc exec` in 4 MiB pieces, and needs free disk space for one copy of the archive on each side. Shows progress. |

ssh is always run with `BatchMode=yes`: it uses your keys, agent and
`~/.ssh/config`, and never asks for a password. If that is not enough to log
in, the mod falls back to herdr-core.

To force a method, give the mod a `method` prop where your layout places it:

```json
{ "id": "files", "type": "block", "content": { "mod": "file-transfer", "props": { "method": "hc" } } }
```

Values: `"rsync"`, `"ssh"`, `"hc"`.

## What it runs on your machines

A Herdr mod is trusted code. This one:

- runs `sh`, `tar`, `cp`, `rsync` and `ssh` on your computer, and `hc`
  (herdr-core) to reach machines;
- runs `sh`, `tar` and, with rsync, `rsync --server` on the remote machine;
- runs `mkdir`, `mv` and `rm -rf` where the shown folder is, only on the item
  you named and, for delete, only after you confirm;
- writes a file you edit when you save it; on a remote machine through `sh`,
  `mktemp`, `printf` and `cat`, with a temporary file it deletes afterwards;
- runs `xdg-open` or `open` with a URL you Ctrl+Clicked;
- reads the files you choose to upload and writes into the folders you choose;
- keeps a log for each running transfer under
  `~/.cache/herdr-file-transfer/jobs/` and deletes it when the transfer
  succeeds or you dismiss it;
- makes no network connection other than to your own machines.

All of the transfer logic is in one shell script,
[`mods/file-transfer/transfer.sh`](mods/file-transfer/transfer.sh), which you
can read and run by hand. Link handling is in
[`mods/file-transfer/link.js`](mods/file-transfer/link.js).

## Limits

- No move, copy or new-file actions, and no trash: delete is permanent.
- Editing is basic: find and replace in one file, no new file. Find shows
  only the current match, counting up to 10,000. Files over 400,000
  characters or not valid UTF-8 are read-only; files over 1 MiB and binary
  files have no preview.
- Unsaved changes live in memory and are lost when Herdr quits.
- One item per download. Uploads take many files at once.
- The Herdr app on Windows cannot transfer, rename, delete or make folders
  (see Requirements). Copying paths and Add to chat work there.
- Drag and drop is implemented with Herdr's `on_drop` but has not been covered
  by the automated checks that the buttons went through.
- Downloading a huge folder (`node_modules`, build output) takes as long as you
  would expect. There is no size warning before it starts.
- The tree itself keeps the Files panel's limits: 500 entries per folder,
  5,000 in total.

## Troubleshooting

**A transfer fails.** The first lines of the error are shown under the
transfer. The full output is in
`~/.cache/herdr-file-transfer/jobs/<id>/log` until you dismiss the line.

**It is slow or shows no percentage.** Hover the transfer's name to see the
method. Install `rsync` 3.1 or newer on both sides to get the rsync method.
On macOS the bundled `rsync` is too old: `brew install rsync`.

**See which method a machine gets:**

```sh
hc machine ls                      # the machine's target
sh ~/.config/herdr-app/mods/file-transfer/transfer.sh probe <target>
```

**Ctrl+Click does nothing, or opens something else.** Check that the shown
layout is one of yours and that its file ends with
`"link_handlers": ["file-transfer"]`. If several mods are listed, the first
one that accepts the link wins. A program that takes the mouse for itself
(some full-screen terminal programs) receives the click instead of Herdr.

**A URL does not open.** The mod runs `xdg-open <url>` (Linux) or `open <url>`
(macOS) on the computer the Herdr app runs on. If that command does nothing in
a terminal there, set a default browser first.

**You renamed the mod's folder.** Change `const MOD = "file-transfer"` at the
top of `main.js` and of `link.js` to the new name, and the `mod` name in
`mod.json`'s palette entry.

## Uninstall

Delete `~/.config/herdr-app/mods/file-transfer`, and the cloned layout if you
made one (`~/.config/herdr-app/layouts/main-transfer.json`).

## Building it yourself

[`RECIPE.md`](RECIPE.md) is the brief an agent can build this mod from, in the
format Herdr uses for shared mods.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The tree, editor and git marks are derived from the `files` mod that ships
with Herdr. Icons are from [Lucide](https://lucide.dev) (ISC).

This is a community mod. It is not made or endorsed by the makers of Herdr.

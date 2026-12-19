# File Transfer for Herdr

Upload, download, file management, an editor with previews, for
[Herdr](https://herdr.dev)'s Files panel, and Ctrl+Click on a path in a
terminal to open it there.

Herdr's built-in Files panel browses the folder of the terminal you are in, on
this computer or on a remote machine, but it cannot move files between the two.
This mod is that same panel with transfers added: pick files or folders on your
computer and send them into any folder of the tree, or download any file or
folder of the tree to a folder you pick. It also creates, moves, renames,
duplicates and deletes files, edits them in tabs and two sides, previews
Markdown, pictures, PDF and Office files, and opens the files and URLs you
Ctrl+Click in a terminal or an agent's conversation, as an IDE does.

![File Transfer](preview.png)

## What it does

- **Upload** files or a whole folder into the shown folder (header button) or
  into any subfolder (the button on a folder's row, or its menu).
- **Download** a file, a subfolder, several selected rows, or the whole shown
  folder to a folder you choose with the system picker.
- **Drag and drop** files and folders from your desktop onto the tree: onto a
  folder to upload into it, onto a file to upload beside it.
- **Manage files** here or on a remote machine: new file, new folder, rename,
  duplicate, move by dragging rows onto a folder, and delete. **Undo** takes
  back the last move or rename. On macOS and Windows a delete goes to the
  Trash (undo brings it back); elsewhere it asks first, as there is no Trash.
- **A tree that tells you more**: file type icons, files your repository
  ignores faded, a dot on folders with changes inside, the file you are
  editing highlighted. Select several rows with Ctrl+click (Cmd on macOS),
  Shift+click or Shift+↑/↓, and move through the tree with the arrow keys.
- **Go anywhere**: Up one level, Go to /, Show as Root on any folder, and one
  click back to the terminal's folder. Hide hidden files, see file sizes, and
  Calculate Size for a folder.
- **Two trees**: your terminal's folder on top and **this computer** below.
  Copy, Cut and Paste between folders, between the two trees, and between two
  machines (through this computer). Select Files puts a checkbox on every row.
- **Tools**: extract archives (zip, tar, gz, bz2, xz, zst), change
  permissions, open a file in VS Code, Cursor or Zed (also over SSH for a
  machine's file), or edit it in a terminal with vi, nano or helix.
- **Drag a row onto a terminal** to paste its path there.
- **Copy a path or add it to the chat**: right-click a file or folder (or a
  tab) to copy its relative or full path, or to type `@path` into the agent
  in the current tab.
- **Edit files** in place, here or on a remote machine, in an editor inside
  the panel: tabs, find and replace, Markdown shortcuts, line tools, the lines
  changed since the last commit marked beside the text, and two files side by
  side. **Unsaved text survives** closing the panel and restarting Herdr, and
  a file changed on disk is never overwritten without asking.
- **Previews** of Markdown (rendered, with its pictures and Mermaid
  diagrams), pictures (zoom and pan), PDF (also two pages side by side), Word,
  PowerPoint and Excel files, CSV as a grid you can edit, SVG and HTML, and
  any of them in a full tab of its own.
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

The tree and the editor come from the File Explorer and File Editor mods of
[Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools), and the
browsing, the two trees and the tools from
[Filer Pro](https://github.com/Srv-02/herdr-filerpro), made into one panel with
the transfers.

## Requirements

| Where | Needs |
|---|---|
| Your computer (where the Herdr app runs) | macOS or Linux, with `sh`, `tar` and `ssh`. `rsync` 3.1 or newer is optional and gives the best transfers. |
| The remote machine | A Unix-like system with `sh` and `tar`. `rsync` 3.0 or newer is optional. |
| Mermaid diagrams (optional, on your computer) | Node.js |
| Archives (optional, where the archive is) | `tar` and `gzip`, `bzip2`, `xz` or `zstd` for its kind; `unzip` for zip |
| Previews (optional, on your computer) | `python3`. PDF: Poppler (`pdftoppm`, `pdfinfo`) or MuPDF (`mutool`). Word, PowerPoint and Excel: LibreOffice (`soffice`). Pictures: built in on macOS; on Linux ImageMagick, or GNOME's `gdk-pixbuf-thumbnailer` for the common formats. |

A preview whose tool is missing says so; the rest of the panel works without
them.

A Herdr app running on **Windows is not supported yet**: the panel still
browses and edits files, but the transfer buttons are hidden.

Tested with Herdr app 0.1.21 and herdr-core 0.1.23 on Linux, against a Coder workspace.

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

### The tree

![The tree: file type icons, git marks and two transfers under way](tree.png)

| To | Do |
|---|---|
| Open a file | Click its row: it opens in the editor, in the tree's place. A single click opens a preview tab that the next click replaces; double-click to keep it open |
| Open a file beside the one shown | Alt+click its row |
| Go back to the tree | **‹ Files** in the header. The files stay open: the number in the header brings them back |
| Find the edited file in the tree | The reveal button in the header, or **Reveal in Files** on its tab |
| Move through the tree | ↑ ↓; → opens a folder, ← closes it; Enter opens; Space previews a file without leaving the tree |
| Select several rows | Ctrl+click (Cmd+click on macOS), Shift+click, or Shift+↑/↓ |
| Move files or folders | Drag them onto a folder, or under the list for the shown folder |
| Paste a path into a terminal | Drag the row onto the terminal |
| Upload into the shown folder | The upload arrow in the header, or right-click under the list: **Upload Files…** or **Upload Folder…** |
| Upload into a subfolder | Hover the folder's row and click its upload arrow, or right-click it |
| Upload by dragging | Drop files or folders from your desktop onto the tree or onto a row |
| Download | Hover a row and click its download arrow, or right-click: **Download…**. The header's arrow downloads the shown folder, or the open file |
| New file or folder | Right-click a folder (or under the list): **New File…** or **New Folder…**. A new file opens in the editor |
| Rename, duplicate | Right-click: **Rename…** or **Duplicate** |
| Delete | Right-click: **Delete Permanently…** (or **Move to Trash** on macOS and Windows), or the Delete key on the selected rows |
| Undo the last move, rename or Trash | Ctrl+Z (Cmd+Z on macOS) in the tree, within five minutes |
| Go up, to /, or back to the terminal's folder | The buttons at the left of the line under the header |
| Show a folder alone | Double-click it, or **Show as Root** in its menu |
| Copy paths | Right-click: **Copy Path** or **Copy Relative Path**; or Alt+Shift+C and Alt+Shift+R on the selected rows |
| Add files or folders to the chat | Right-click (one row or several): **Add to Chat** |
| Open in an app | Right-click a local file or folder: **Open in VS Code**, **Open with Default App**, **Show in File Manager** (the apps found on this computer) |
| Open a machine's file in your editor | Right-click it: **Open in VS Code over SSH** (or Cursor, Zed) |
| Edit in a terminal | Right-click a file: **Edit in Terminal** (a terminal split under yours, with vi, nano or the editor in Settings) |
| Extract an archive | Right-click it: **Extract Here**, or **Extract to "name/"** |
| Change permissions | Right-click: **Permissions…** |
| Settings | The gear in the header |
| Cancel a running transfer | Click the ✕ on its line in the strip at the bottom |
| Clear a failed transfer | Click the ✕ on its line (finished ones clear themselves after 8 seconds) |

Hover a transfer's name to see where it is going and which method carries it.

If something with the same name is already at the destination, the panel asks
before starting. **Replace** overwrites files with the same path; a folder is
merged into the existing one, and files that exist only at the destination are
left alone.

A name that is already taken is refused, never overwritten. Where there is no
Trash (Linux, and every remote machine), **delete is permanent**: the panel
names what will go and waits for you to confirm, and a folder goes with
everything in it.

### Browsing

The line under the header says where the tree is, with:

- **↰ Up one level** and **/ Go to /**: the tree shows that folder instead of
  the terminal's, and keeps doing so when the terminal changes folder, until
  you go back. Open folders that are still in sight stay open.
- **Back to the terminal's folder** (the folder button, while another is shown).
- **Refresh**: reads the folder again. Folders on other machines are not
  looked at on a timer (nothing runs there while you only look) unless
  **Look for changes on other machines** is on in Settings; your own changes
  and coming back to the window read them again.
- **⋯ Folder actions**: the shown folder's menu: uploads, Paste, Select Files,
  new file and folder, **Hide Hidden Files** / **Show Hidden Files**,
  **Show File Sizes** / **Hide File Sizes**, and **Calculate Size**.

**Show as Root** in a folder's menu, or a double-click on a folder, shows that
folder alone. **Calculate Size** adds up everything in a folder and shows it
on its row, with a `~` (a `+` when some folders could not be read); it stops
after two minutes.

### Two trees and moving

**This computer** (the laptop button in the header, or Settings) adds a tree of
a folder on this computer under the terminal's (your home folder, or the one
set in Settings). Drag the line between them to share the height; ✕ closes it.
Each tree has its own location line, Show as Root and Refresh.

- **Download to This Computer** in a row's menu of a machine's tree copies the
  item into the lower tree's folder; **Upload to *machine*** does the
  opposite from the lower tree. Between two folders of this computer it reads
  **Copy to *folder***.
- **Copy** or **Cut** in a menu (or the selection bar), then **Paste** in any
  folder's menu, of either tree: on one machine with `cp` or `mv`; between
  this computer and a machine as an upload or a download; between two
  machines through a folder of this computer, removed after. What was cut is
  removed only once its copy is in place. Pasted into the folder it is in, a
  copy is a duplicate (`notes copy.md`).
- Names already at the destination are asked about first: **Replace** or
  **Skip Those**.
- **Select Files** (in a menu) puts a checkbox on every row: a click selects,
  and the bar under the tree acts on all of them: Add to Chat, send to the
  other tree, Download…, Copy, Cut, Delete. ✕ ends it.

### Tools

- **Extract Here** puts what is in an archive beside it, and refuses a name
  already there (nothing is overwritten). **Extract to "name/"** puts it in a
  new folder. It runs where the archive is, here or on a machine; the
  archive is never changed, and one with absolute paths or `..` in it is
  refused before anything is written. Links that point outside what came out
  are reported.
- **Permissions…** shows the mode as Owner / Group / Others by Read / Write /
  Execute and as octal, in step. It warns before you make something writable
  by everyone or take away your own access. For a folder, **Also everything
  inside** applies Read and Write to what it holds and Execute to its folders
  and to the files that already had it. Links are never changed; setuid,
  setgid and sticky bits are kept. No `sudo`, no `chown`.
- **Open in VS Code / Cursor / Zed** appear for the editors installed here.
  For a file on another machine they open it over SSH (VS Code and Cursor
  through Remote - SSH, Zed through its `ssh://` paths), using the machine's
  ssh address; a machine reached only through herdr-core has none.
- **Edit in Terminal** opens the file in a terminal split under yours, on its
  machine: the editor set in Settings, else `$VISUAL`, `$EDITOR` or `vi`.

### Editors

To offer another desktop editor, add it to the `editors` list of the panel's
settings, which Herdr keeps in `~/.config/herdr-app/shared.json` under
`file-transfer.settings` (edit it while Herdr is closed):

```json
"editors": [
  { "name": "Sublime Text", "command": "subl", "args": ["{path}"] },
  { "name": "Neovide", "command": "neovide", "args": ["{path}"], "remote": ["--server", "{host}", "{path}"] }
]
```

`remote`, when given, is what opens a machine's file (`{host}` is its ssh
address).

### Settings

The gear in the header: Hide hidden files, Show file sizes, Show this
computer's tree and where it starts, Look for changes on other machines, and
the program Edit in Terminal uses. Every change applies at once.

## Editing files

![The editor, with a Markdown file and its rendered page beside it](editor.png)

Clicking a file opens it in the editor, which takes the tree's place in the
panel: line numbers, syntax colors, the file's own indentation, undo, several
cursors (Alt+click), folding.

- **Saving**: Ctrl+S (Cmd+S on macOS). A ● on the tab, and on the file's row
  in the tree, means unsaved changes. Line endings stay as the file had them.
- **Unsaved text is kept**, in the panel's own storage, as you type: closing
  the panel, a reload of the mod, or quitting and restarting Herdr loses
  nothing, and the files reopen as you left them. Closing a tab with unsaved
  changes asks **Save**, **Discard** or **Cancel**.
- **Changed on disk**: a file without unsaved changes picks up what changed
  on disk. One with unsaved changes says so and offers **Keep my text** or
  **Load the file**; a save never overwrites a file that changed since it was
  read.
- **Changes since the last commit** are marked in a strip beside the text
  (added, changed, deleted lines). Alt+F3 and Alt+Shift+F3 go to the next and
  previous change.
- **On a remote machine** the file is read and written through herdr-core,
  through a temporary file on that machine, so its owner, permissions and
  links stay as they were.
- **Read-only files**: files over 400,000 characters and remote files that are
  not valid UTF-8 open read-only, with a note saying why.

### Tabs and sides

- A single click in the tree opens a **preview tab**, in italics, which the
  next one replaces. Double-click, or start typing, and the tab stays.
- Right-click a tab for **Close**, **Close Others**, **Close to the Right**,
  **Close All**, **Pin**, **Split Right** / **Split Down** (or **Move to Other
  Side**), **Preview to the Side** for Markdown, **Copy Path**, **Copy Relative
  Path**, **Add to Chat**, **Download…** and **Reveal in Files**. A pinned tab
  stays left and is not closed by Close Others or Close All.
- Ctrl+W closes the file shown. Middle-click closes a tab.
- **Two sides**: drag a tab to the other side, or press Ctrl+\\. Each side has
  its own tabs and find bar; drag the line between them to resize it,
  double-click it to share evenly. Ctrl+Shift+\\ moves the keyboard to the
  other side. A side left empty closes.

### Editing tools

| To | Do (Linux and Windows) | macOS |
|---|---|---|
| Find, replace | Ctrl+F, Ctrl+H | Cmd+F, Cmd+Option+F |
| Next, previous match | F3, Shift+F3 (or Enter, Shift+Enter in the field) | Cmd+G, Cmd+Shift+G |
| Bold, italic, code, link (Markdown) | Ctrl+B, Ctrl+I, Ctrl+E, Ctrl+K | Cmd+B, Cmd+I, Cmd+E, Cmd+K |
| Strikethrough | No key by default (Ctrl+Shift+X closes a pane in Herdr): bind `file-transfer.strike` | Cmd+Shift+X |
| Bulleted, numbered, task list | Ctrl+Shift+8, Ctrl+Shift+7, Ctrl+Shift+9 | Cmd+Shift+8, 7, 9 |
| Comment lines | Ctrl+/ | Cmd+/ |
| Move lines up or down | Alt+↑, Alt+↓ | Option+↑, Option+↓ |
| Duplicate lines | Ctrl+Shift+D | Cmd+Shift+D |
| Select the next same text | Ctrl+D | Cmd+D |
| Preview (Markdown, CSV, SVG, HTML) | Ctrl+Shift+V | Cmd+Shift+V |

A Markdown file also has a toolbar for the same (bold, italic, strikethrough,
code, link, lists, tasks). The find bar matches case, whole words or regular
expressions, highlights its matches in a Markdown preview too, and **Replace
all** is undone in one step.
Beside the tabs, **Wrap** toggles long lines, **Preview** shows the file
rendered, **±N** goes to the next change since the last commit, and **Find**
opens the find bar. The strip at the bottom shows the file's size, lines,
characters and line endings, and whether it is unsaved or read-only.

Each key is a command of the mod (`file-transfer.save`, `file-transfer.bold`,
…). To change one, bind it in the section `mod:file-transfer` of
`~/.config/herdr-app/keys.json`: your binding then replaces the default.

### Previews

| File | Shows |
|---|---|
| Markdown | Rendered, with its pictures; Ctrl+Shift+V toggles. **Preview to the Side** keeps a live rendered page beside the text. A ```` ```mermaid ```` block is drawn as a diagram in the theme's colors (with Node.js; without it the block stays as text) |
| Pictures (PNG, JPEG, GIF, WebP, BMP, TIFF, HEIC, AVIF, ICO) | Fit to the panel; zoom with the buttons, +, -, Ctrl+scroll or a pinch, drag to pan, double-click for 1:1 |
| PDF | Its pages, scrolled, with thumbnails and zoom (Fit, Width, 1:1). **Two Pages** shows them side by side, as a book opens |
| Word, PowerPoint, Excel, OpenDocument | Rendered through LibreOffice; Excel sheets as a grid |
| CSV | A grid: double-click a cell to edit it, drag a column edge to resize. The change is saved with the file |
| SVG | Rendered, or its text |
| HTML | A snapshot of the page, or **Open in Browser** |

**Full Tab** beside the tabs shows the file in a Herdr tab of its own, as large
as the window, rendered when it has a preview; it closes with the tab.
**Save a Copy** (in a tab's menu, or Ctrl+Shift+S) writes the text as it is
now into `name copy.ext` beside the file and opens it.

A preview is made on your computer, also for a file on a remote machine (a
temporary copy is fetched). Files over 50 MB are not previewed.

### Paths and the chat

Right-click a row of the tree, or an open file's tab, for its menu:

- **Copy Relative Path** copies the path from the shown folder, such as
  `src/app.js`. That folder is the one the terminal beside the panel is in, so
  an agent there reads the path the same way.
- **Copy Path** copies the full path. For a file on a remote machine that is
  the path on that machine.
- **Add to Chat** types `@src/app.js ` into the agent in the current tab and
  moves the keyboard there, so you can keep typing your message. Claude Code,
  Codex and most other agents read `@path` as the file or folder to look at. A
  path with spaces is quoted: `@"my notes.md"`. Several selected rows are added
  together. Nothing is sent: the text goes where you type, and you press Enter
  when you are ready.

**Add to Chat** picks the agent you focused last in the current tab. With no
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
  line. The header shows the file's path from the shown folder, or its full
  path for a file outside it.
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

A long path the terminal shows over two or more rows works too: Herdr
underlines only the part on one row, and the mod puts the whole path back
together from the rows around it, both where the terminal wrapped it and where
a program such as Claude Code broke it onto an indented next line. Click the
underlined part.

Herdr does not treat every piece of text as a path: a bare word such as
`README.md` or `src/app` without a `./` in front is usually not a link.

## How files travel

The mod picks the best method each machine supports and remembers it for ten
minutes:

| Method | Used when | Notes |
|---|---|---|
| copy | The folder is on this computer | `cp -Rp` |
| rsync | The machine is an ssh machine and both sides have a recent `rsync` | Compressed. Shows progress in percent. A cancelled or broken transfer of a small upload resumes where it stopped. |
| tar over ssh | ssh works but `rsync` is missing or too old on one side | Compressed. Shows progress for large transfers. |
| herdr-core | The machine was added with `--via`, or ssh is not usable from a script | Sends a compressed tar archive through `hc exec` in 4 MiB pieces, several at once, and needs free disk space for one copy of the archive on each side. Shows progress. |

ssh is always run with `BatchMode=yes`: it uses your keys, agent and
`~/.ssh/config`, and never asks for a password. If that is not enough to log
in, the mod falls back to herdr-core.

To force a method, give the mod a `method` prop where your layout places it:

```json
{ "id": "files", "type": "block", "content": { "mod": "file-transfer", "props": { "method": "hc" } } }
```

Values: `"rsync"`, `"ssh"`, `"hc"`.

### Large transfers and slow links

Everything that crosses is compressed with gzip when both sides have it.

An upload of 16 MiB or more, and every download, over rsync or ssh is packed
into one compressed tar archive, cut into byte ranges, and sent over several
ssh connections at once; the other side joins and unpacks it. herdr-core
transfers send their 4 MiB pieces several at a time as well. Many links cap
each connection rather than the total: a Coder workspace reached through a
relay, a VPN, a corporate proxy. On a relayed Coder workspace this made a
random-data upload about three times as fast. Such a transfer needs free disk
space for one copy of the compressed archive on each side, and an interrupted
one starts over.

Set how many connections to use with the `streams` prop (1 to 16, default 4);
`1` turns this off and keeps rsync's resumable, single-connection transfers:

```json
{ "id": "files", "type": "block", "content": { "mod": "file-transfer", "props": { "streams": 1 } } }
```

## What it runs on your machines

A Herdr mod is trusted code. This one:

- runs `sh`, `tar`, `gzip`, `dd`, `cp`, `rsync` and `ssh` on your computer,
  and `hc` (herdr-core) to reach machines;
- runs `sh`, `tar`, `gzip`, `dd` and, with rsync, `rsync --server` on the
  remote machine, with a temporary folder under its `$TMPDIR` (or `/tmp`)
  that it removes when the transfer ends;
- runs `mkdir`, `mv`, `cp` and `rm -rf` where the shown folder is, only on the
  items you named and, for delete, only after you confirm; `git status` to mark
  changes; `stat` for file sizes and `find` and `stat` for Calculate Size;
- runs `chmod` (Permissions…), and `tar`, `unzip`, `gzip`, `bzip2`, `xz` or
  `zstd` (Extract) where the item is, with a temporary folder beside the
  archive that it removes;
- runs `node` on your computer to draw Mermaid diagrams, into
  `~/.config/herdr-app/data/file-transfer-diagrams/`; and `pdftoppm`,
  `soffice`, `python3` and ImageMagick or `gdk-pixbuf-thumbnailer` for
  previews, into `~/.config/herdr-app/data/file-transfer-preview/`;
- runs `code`, `cursor`, `zed` (or the editors you add) when you open a file
  in them, and a terminal with your editor for Edit in Terminal;
- writes a file you edit when you save it; on a remote machine through `sh`,
  `mktemp`, `printf` and `cat`, with a temporary file it deletes afterwards;
- runs `xdg-open` or `open` with a URL you Ctrl+Clicked;
- reads the files you choose to upload and writes into the folders you choose;
- keeps a log for each running transfer under
  `~/.cache/herdr-file-transfer/jobs/` and deletes it when the transfer
  succeeds or you dismiss it;
- passes a copy between two machines through
  `~/.cache/herdr-file-transfer/relay/`, removed after;
- makes no network connection other than to your own machines.

All of the transfer logic is in one shell script,
[`mods/file-transfer/transfer.sh`](mods/file-transfer/transfer.sh), which you
can read and run by hand. Link handling is in
[`mods/file-transfer/link.js`](mods/file-transfer/link.js).

## Limits

- Where there is no Trash (Linux, and every remote machine) delete is
  permanent, and undo cannot bring it back. Undo takes back the last move or
  rename only.
- Copy and paste of files through the system clipboard works on macOS and
  Windows only.
- Files over 400,000 characters, and remote files that are not valid UTF-8,
  open read-only. Files over 50 MB are not previewed.
- The Herdr app on Windows cannot upload or download (see Requirements).
  The tree, the editor, copying paths and Add to Chat work there.
- Pointer drags (moving rows, tabs, dropping from the desktop) are Herdr's
  own events: the automated tests cover everything else, but not those.
- Downloading a huge folder (`node_modules`, build output) takes as long as you
  would expect. There is no size warning before it starts.
- The tree keeps the Files panel's limits: 500 entries per folder, 5,000 in
  total.
- Copying between two machines goes through this computer and needs room for
  it there; it has not been tested against two real machines.
- At most 20 Mermaid diagrams a page, of up to 20,000 characters each.
- Extracting runs as one command, so it stops after 10 minutes. Encrypted zip
  files are not supported.

## Troubleshooting

**A transfer fails.** The first lines of the error are shown under the
transfer. The full output is in
`~/.cache/herdr-file-transfer/jobs/<id>/log` until you dismiss the line.

**It is slow.** Hover the transfer's name to see the method, and compare with
plain ssh (`time ssh <target> 'head -c 50000000 /dev/zero' >/dev/null`): if
that is just as slow, the link is the limit, not the mod. Install `rsync` 3.1
or newer on both sides to get the rsync method; on macOS the bundled `rsync`
is too old: `brew install rsync`.

For a Coder workspace, run `coder ping <workspace>`. If it says *proxied via
DERP*, every byte goes through a relay server, which is far slower than a
direct connection. A common cause is a VPN on your computer that sends all
traffic through an exit node (Coder then reports a `wt0`, `tun0` or similar
interface with a low MTU): leave the Coder server's and the workspace's
addresses out of the VPN's routes, or turn the exit node off, and `coder ping`
should say *p2p*. Otherwise ask your Coder admin to run a relay close to you
and the workspace. Meanwhile raise `streams` (see above) to get more out of
the relay.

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

**You renamed the mod's folder.** Replace every `file-transfer` in the
mod's `.js` and `.mjs` files with the new name (`grep -l file-transfer *.js
*.mjs` lists them), and the `mod` name in `mod.json`'s palette entry. Your
keys in `keys.json` then go in the section `mod:<new name>`.

## Uninstall

Delete `~/.config/herdr-app/mods/file-transfer`, and the cloned layout if you
made one (`~/.config/herdr-app/layouts/main-transfer.json`).

## Building it yourself

[`RECIPE.md`](RECIPE.md) is the brief an agent can build this mod from, in the
format Herdr uses for shared mods.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The tree and git marks are derived from the `files` mod that ships with
Herdr; the tree's tools, the editor and its previews from the File Explorer
and File Editor mods of
[Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools)
(Apache-2.0); the browsing, the two trees, the tools and the Mermaid drawing
from [Filer Pro](https://github.com/Srv-02/herdr-filerpro) (MIT), with
beautiful-mermaid (MIT), elkjs (EPL-2.0) and entities (BSD-2-Clause) bundled
for the diagrams. File type icons are from
[Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
(MIT), the others from [Lucide](https://lucide.dev) (ISC).

## The gallery cover

`preview.png`, the picture Herdr's mod gallery shows, is drawn by
`python3 docs/cover.py` from the screenshots in `docs/cover/` (it needs Pillow
and the Ubuntu Sans font).

## Tests

```sh
node --test 'tests/*.test.mjs'
```

runs the panel and its editor in Node, against stand-ins for Herdr, in a
temporary git repository: the tree, opening, editing and saving files, the
menu's requests, tabs, sides, drafts after a restart, and the previews whose
tools are installed.

This is a community mod. It is not made or endorsed by the makers of Herdr.

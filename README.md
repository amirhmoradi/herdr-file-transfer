# File Transfer for Herdr

Upload and download buttons for [Herdr](https://herdr.dev)'s Files panel.

Herdr's built-in Files panel browses the folder of the terminal you are in, on
this computer or on a remote machine, but it cannot move files between the two.
This mod is that same panel with transfers added: pick files or folders on your
computer and send them into any folder of the tree, or download any file or
folder of the tree to a folder you pick.

![File Transfer](preview.png)

## What it does

- **Upload** files or a whole folder into the shown folder (header button) or
  into any subfolder (the button on a folder's row).
- **Download** a file, a subfolder, or the whole shown folder to a folder you
  choose with the system picker.
- **Drag and drop** files and folders from your desktop onto the tree: onto a
  folder to upload into it, onto a file to upload beside it.
- **Progress, cancel and errors** in a strip at the bottom of the panel, and a
  notification when a transfer finishes or fails.
- **Asks before replacing** anything that already exists at the destination.
- **Works with every machine Herdr reaches**: local folders, ssh machines
  (including Coder workspaces and other `ProxyCommand` hosts), and machines
  added with `hc machine add --via`.
- Transfers run detached, so they are not cut off by the 10 minute limit on a
  mod's commands, and they keep running if the panel reloads.

Everything else is Herdr's Files panel: lazy tree, git marks, read-only previews.

## Requirements

| Where | Needs |
|---|---|
| Your computer (where the Herdr app runs) | macOS or Linux, with `sh`, `tar` and `ssh`. `rsync` 3.1 or newer is optional and gives the best transfers. |
| The remote machine | A Unix-like system with `sh` and `tar`. `rsync` 3.0 or newer is optional. |

A Herdr app running on **Windows is not supported yet**: the panel still
browses and previews, but the transfer buttons are hidden.

Tested with Herdr app and herdr-core 0.1.22 on Linux, against a Coder workspace.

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
| Download the file you are previewing | Click the download arrow in the header of the preview |
| Cancel a running transfer | Click the ✕ on its line in the strip at the bottom |
| Clear a failed transfer | Click the ✕ on its line (finished ones clear themselves after 8 seconds) |

Hover a transfer's name to see where it is going and which method carries it.

If something with the same name is already at the destination, the panel asks
before starting. **Replace** overwrites files with the same path; a folder is
merged into the existing one, and files that exist only at the destination are
left alone.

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
- reads the files you choose to upload and writes into the folders you choose;
- keeps a log for each running transfer under
  `~/.cache/herdr-file-transfer/jobs/` and deletes it when the transfer
  succeeds or you dismiss it;
- makes no network connection other than to your own machines.

All of the transfer logic is in one shell script,
[`mods/file-transfer/transfer.sh`](mods/file-transfer/transfer.sh), which you
can read and run by hand.

## Limits

- No delete, rename, move or new-folder actions. It moves files; it does not
  manage them.
- One item per download. Uploads take many files at once.
- The Herdr app on Windows cannot transfer (see Requirements).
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

**You renamed the mod's folder.** Change `const MOD = "file-transfer"` at the
top of `main.js` to the new name, and the `mod` name in `mod.json`'s palette
entry.

## Uninstall

Delete `~/.config/herdr-app/mods/file-transfer`, and the cloned layout if you
made one (`~/.config/herdr-app/layouts/main-transfer.json`).

## Building it yourself

[`RECIPE.md`](RECIPE.md) is the brief an agent can build this mod from, in the
format Herdr uses for shared mods.

## License

Apache-2.0. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

The tree, previews and git marks are derived from the `files` mod that ships
with Herdr. Icons are from [Lucide](https://lucide.dev) (ISC).

This is a community mod. It is not made or endorsed by the makers of Herdr.

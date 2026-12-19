// Extract Here and Extract to "name/": an archive unpacked beside itself, here or on a machine.
//
// The archive is never changed. It is unpacked into a folder of its own beside it first, after
// its list of entries is checked: an absolute path or a `..` refuses the whole archive. Then what
// came out goes in place: Extract Here puts it beside the archive and refuses a name already
// there (nothing is overwritten); Extract to puts it in a new folder, which must not exist yet.
// Links that point outside what came out are said, not followed.
//
// The idea and the safety rules are Filer Pro's (https://github.com/Srv-02/herdr-filerpro,
// lib/archives.js and bin/extract.sh, MIT): see NOTICE.

// [suffix, kind]: what the name ends with, longest first.
const TYPES = [
  [".tar.gz", "tar"], [".tgz", "tar"], [".tar.bz2", "tar"], [".tbz2", "tar"], [".tbz", "tar"], [".tar.xz", "tar"],
  [".txz", "tar"], [".tar.zst", "tar"], [".tzst", "tar"], [".tar", "tar"], [".zip", "zip"],
  [".gz", "gz"], [".bz2", "bz2"], [".xz", "xz"], [".zst", "zst"],
];

// { kind, stem } for an archive's name, or null. `stem`: the name without the suffix, the
// folder Extract to makes (or the file a single compressed file becomes).
export function archiveOf(name) {
  const lower = name.toLowerCase();
  for (const [suffix, kind] of TYPES) {
    if (lower.endsWith(suffix) && name.length > suffix.length) return { kind, stem: name.slice(0, -suffix.length) };
  }
  return null;
}

// `sh -c EXTRACT extract <archive> <kind> <here|into> <name>` where the archive is: prints the
// names put in place, one a line. <name>: the folder Extract to makes, or for a single compressed
// file the name it becomes. Exit 3: a program is missing; 4: the archive is unsafe; 5: a name
// is taken. Warnings (links outside) go to stderr with exit 0.
export const EXTRACT = `a=$1 kind=$2 mode=$3 name=$4
case $a in -*) a=./$a ;; esac
case $name in ""|.|..|*/*) echo "Not a name: $name" >&2; exit 2 ;; esac
dir=$(cd "$(dirname -- "$a")" && pwd -P) || exit 1
a=$dir/\${a##*/}
have() { command -v "$1" >/dev/null 2>&1 || { echo "$1 is not installed here" >&2; exit 3; }; }
unsafe() { awk '/^\\// || /(^|\\/)\\.\\.(\\/|$)/ { bad = 1 } END { exit bad ? 0 : 1 }'; }
refuse() { echo "The archive has entries with absolute paths or .. in them: nothing was extracted" >&2; exit 4; }
case $kind in
  zip) have unzip; unzip -Z1 -- "$a" >/dev/null 2>&1 || { echo "Not a zip archive, or encrypted" >&2; exit 1; }; unzip -Z1 -- "$a" | unsafe && refuse ;;
  tar) have tar; tar -tf "$a" >/dev/null || exit 1; tar -tf "$a" | unsafe && refuse ;;
  gz) have gzip ;; bz2) have bzip2 ;; xz) have xz ;; zst) have zstd ;;
  *) echo "Not an archive: $kind" >&2; exit 2 ;;
esac
tmp=$(mktemp -d "$dir/.extract.XXXXXX") || exit 1
trap 'rm -rf -- "$tmp"' EXIT
out=$tmp/out; mkdir -- "$out" || exit 1
case $kind in
  zip) unzip -q -- "$a" -d "$out" </dev/null ;;
  tar) tar -xf "$a" -C "$out" --no-same-owner ;;
  gz) gzip -dc -- "$a" >"$out/$name" ;;
  bz2) bzip2 -dc -- "$a" >"$out/$name" ;;
  xz) xz -dc -- "$a" >"$out/$name" ;;
  zst) zstd -dcq -- "$a" >"$out/$name" ;;
esac || { echo "Extracting failed" >&2; exit 1; }
links=$(find "$out" -type l -exec sh -c 'for l; do t=$(readlink -- "$l"); case $t in /*|..|../*|*/../*|*/..) echo x ;; esac; done' sh {} + 2>/dev/null | wc -l | tr -d ' ')
[ "\${links:-0}" -gt 0 ] && echo "Warning: $links link(s) point outside the extracted files" >&2
cd "$out" || exit 1
list() { for e in * .[!.]* ..?*; do [ -e "$e" ] || [ -L "$e" ] || continue; printf '%s\\n' "$e"; done; }
if [ "$mode" = into ] && [ "$kind" != gz ] && [ "$kind" != bz2 ] && [ "$kind" != xz ] && [ "$kind" != zst ]; then
  t=$dir/$name
  if [ -e "$t" ] || [ -L "$t" ]; then echo "“$name” is already there: nothing was extracted" >&2; exit 5; fi
  mkdir -- "$t" || exit 1
  list | while IFS= read -r e; do mv -- "$e" "$t/" || exit 1; done || exit 1
  printf '%s\\n' "$name"
else
  taken=$(list | while IFS= read -r e; do if [ -e "$dir/$e" ] || [ -L "$dir/$e" ]; then printf '%s\\n' "$e"; fi; done)
  if [ -n "$taken" ]; then echo "Already there: $(printf '%s' "$taken" | head -3 | tr '\\n' ' ' | sed 's/ $//') (extract to a folder instead)" >&2; exit 5; fi
  names=$(list)
  list | while IFS= read -r e; do mv -- "$e" "$dir/" || exit 1; done || exit 1
  printf '%s\n' "$names"
fi`;

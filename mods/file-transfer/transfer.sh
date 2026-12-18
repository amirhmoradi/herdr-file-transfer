#!/bin/sh
# herdr-file-transfer: the worker behind the File Transfer mod.
#
# Runs on the computer the Herdr app runs on (macOS or Linux). main.js calls it
# with exec(); nothing here is interactive. Transfers run detached, so they are
# not bound by exec()'s 10 minute limit, and report through files in a job
# folder:  log (output), pid (process group), rc (exit code, when finished).
#
#   transfer.sh probe  <ssh-target|->                      print rsync | ssh | hc, then " gz"
#                                                          when both sides have gzip
#   transfer.sh start  <job> <method> <up|down> <remote> <dest> <src>...
#   transfer.sh status <job>                               "rc=<n|running|dead>" + log tail
#   transfer.sh cancel <job>
#   transfer.sh clean  <job>
#
# method: local  copy on this computer (cp -Rp)
#         rsync  rsync over ssh (progress, resumable), compressed
#         ssh    tar piped through ssh, compressed
#         hc     tar in 4 MiB chunks through herdr-core (any machine hc reaches)
# remote: the ssh target for rsync/ssh, the machine's name for hc, "-" for local.
# dest:   an existing folder (remote for up, local for down).
# src:    absolute paths (local for up, remote for down).
#
# Environment (main.js sets these from the mod's props):
#   HFT_STREAMS  connections used at once for a large transfer (default 4, 1-16).
#                Links that cap each connection, such as a relayed Coder
#                workspace, get faster with more; 1 turns it off.
#   HFT_GZIP=1   the remote machine has gzip (from probe): compress uploads.
#   HFT_PAR_MIN  bytes from which an rsync/ssh transfer is split (default 16 MiB).
#
# A large rsync/ssh transfer is sent as one gzip'd tar archive, cut into
# HFT_STREAMS byte ranges that travel over parallel ssh connections and are
# joined again on the other side. It needs free space for one copy of the
# compressed archive on each side.

CHUNK=4194304
BLOCK=1048576
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=15"

STREAMS=${HFT_STREAMS:-4}
case $STREAMS in ''|*[!0-9]*) STREAMS=4 ;; esac
[ "$STREAMS" -ge 1 ] || STREAMS=1
[ "$STREAMS" -le 16 ] || STREAMS=16
PAR_MIN=${HFT_PAR_MIN:-16777216}
case $PAR_MIN in ''|*[!0-9]*) PAR_MIN=16777216 ;; esac
LGZ=0 # gzip here
command -v gzip >/dev/null 2>&1 && LGZ=1
GZ=0  # gzip on both sides
[ "${HFT_GZIP:-0}" = 1 ] && [ "$LGZ" = 1 ] && GZ=1

# `user@host:2222` (an hc machine target) -> SSH_HOST and SSH_PORT_OPT.
parse_target() {
  SSH_HOST=$1
  SSH_PORT_OPT=
  case $1 in
    *]*|*:*:*) ;; # IPv6 literals: leave as given
    *:*)
      port=${1##*:}
      case $port in
        ''|*[!0-9]*) ;;
        *) SSH_HOST=${1%:*}; SSH_PORT_OPT="-p $port" ;;
      esac ;;
  esac
}

# shellcheck disable=SC2086
rssh() { ssh $SSH_OPTS $SSH_PORT_OPT "$SSH_HOST" "$@"; }

# Single-quote a string for the remote shell.
q() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }

# "major minor" of an `rsync --version` first line; nothing for openrsync.
rsync_version() { sed -n '1s/.*version \([0-9][0-9]*\)\.\([0-9][0-9]*\).*/\1 \2/p'; }

find_hc() {
  HC=$(command -v hc 2>/dev/null || command -v herdr-core 2>/dev/null)
  [ -n "$HC" ] || { echo "hc (herdr-core) is not on PATH" >&2; return 1; }
}

probe() {
  [ "$1" = "-" ] || [ -z "$1" ] && { echo hc; return 0; }
  command -v ssh >/dev/null 2>&1 || { echo hc; return 0; }
  parse_target "$1"
  out=$(rssh 'echo HFT_OK; rsync --version 2>/dev/null | head -n 1; command -v tar >/dev/null 2>&1 && echo HFT_TAR; command -v gzip >/dev/null 2>&1 && echo HFT_GZ' 2>/dev/null </dev/null)
  case $out in *HFT_OK*) ;; *) echo hc; return 0 ;; esac
  gz=
  case $out in *HFT_GZ*) [ "$LGZ" = 1 ] && gz=" gz" ;; esac
  if command -v rsync >/dev/null 2>&1; then
    # --info=progress2 needs a local rsync 3.1; -s needs a remote rsync 3.0.
    # shellcheck disable=SC2046
    set -- $(rsync --version 2>/dev/null | rsync_version) $(printf '%s\n' "$out" | grep 'rsync' | rsync_version)
    if [ $# -eq 4 ] && { [ "$1" -gt 3 ] || { [ "$1" -eq 3 ] && [ "$2" -ge 1 ]; }; } && [ "$3" -ge 3 ]; then
      echo "rsync$gz"; return 0
    fi
  fi
  case $out in *HFT_TAR*) command -v tar >/dev/null 2>&1 && { echo "ssh$gz"; return 0; } ;; esac
  echo hc
}

start() {
  job=$1
  mkdir -p "$job" || exit 1
  # The worker gets its own process group, so cancel can end its whole
  # pipeline (rsync, ssh, tar) and nothing else.
  if command -v setsid >/dev/null 2>&1; then
    nohup setsid sh "$0" run "$@" >"$job/log" 2>&1 </dev/null &
  elif command -v perl >/dev/null 2>&1; then
    nohup perl -MPOSIX -e 'setsid(); exec @ARGV' sh "$0" run "$@" >"$job/log" 2>&1 </dev/null &
  else
    set -m 2>/dev/null
    nohup sh "$0" run "$@" >"$job/log" 2>&1 </dev/null &
  fi
  echo $! >"$job/pid"
  echo $!
}

status() {
  job=$1
  if [ -f "$job/rc" ]; then echo "rc=$(cat "$job/rc")"
  elif [ -f "$job/pid" ] && kill -0 "$(cat "$job/pid")" 2>/dev/null; then echo "rc=running"
  else echo "rc=dead"
  fi
  [ -f "$job/log" ] && tail -c 600 "$job/log" | tr '\r' '\n' | grep -v '^[[:space:]]*$' | tail -n 4
  return 0
}

cancel() {
  job=$1
  [ -f "$job/pid" ] || return 0
  pid=$(cat "$job/pid")
  pgid=$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')
  if [ "$pgid" = "$pid" ]; then
    kill -s TERM -- "-$pid" 2>/dev/null
  else
    pkill -TERM -P "$pid" 2>/dev/null
    kill -s TERM "$pid" 2>/dev/null
  fi
  return 0
}

clean() {
  case $1 in */herdr-file-transfer/jobs/*) rm -rf "$1" ;; esac
}

# ---- the worker -----------------------------------------------------------

REMOTE_TMP= # hc: a temporary folder on the machine
SSH_TMP=    # rsync/ssh: the same, as a quoted path for the remote shell
cleanup() {
  rm -f "$JOB"/chunk.* "$JOB"/archive* "$JOB"/part.* "$JOB"/prog.* "$JOB"/done.* "$JOB"/left.rc "$JOB"/failed 2>/dev/null
  if [ -n "$REMOTE_TMP" ]; then
    "$HC" exec --on "$REMOTE" --timeout 60 -- rm -rf "$REMOTE_TMP" >/dev/null 2>&1
    REMOTE_TMP=
  fi
  if [ -n "$SSH_TMP" ]; then
    rssh "rm -rf $SSH_TMP" </dev/null >/dev/null 2>&1
    SSH_TMP=
  fi
}

finish() {
  cleanup
  echo "$1" >"$JOB/rc.tmp" && mv "$JOB/rc.tmp" "$JOB/rc"
  exit "$1"
}

# A tar archive of the given paths on stdout, each stored as ./<name>, so an
# archive holds only the picked names, whatever folders they are in.
pack() {
  _n=$#
  for _s in "$@"; do set -- "$@" -C "$(dirname -- "$_s")" "./$(basename -- "$_s")"; done
  shift "$_n"
  tar -cf - "$@"
}

# stdin to stdout, gzip'd when $1 is 1.
squeeze() { if [ "$1" = 1 ]; then gzip -1; else cat; fi; }
unsqueeze() { if [ "$1" = 1 ]; then gzip -dc; else cat; fi; }

# Bytes the given local paths take.
size_of() { du -sk "$@" 2>/dev/null | awk '{ s += $1 } END { print s * 1024 }'; }

now() { date +%s; }

# One progress line: <done bytes> <total bytes> <seconds>.
report() {
  awk -v d="$1" -v t="$2" -v s="$3" 'BEGIN {
    m = 1048576; p = t > 0 ? int(d * 100 / t) : 0; if (p > 100) p = 100
    r = 0; if (s > 0) r = d / s / m
    printf "%.1f of %.1f MB  %.2f MB/s  %d%%\n", d / m, t / m, r, p }'
}

# Cuts <size> bytes into PARTS ranges of PER whole BLOCKs (the last may be short).
plan() {
  _blocks=$((($1 + BLOCK - 1) / BLOCK))
  [ "$_blocks" -ge 1 ] || _blocks=1
  PARTS=$STREAMS
  [ "$PARTS" -le "$_blocks" ] || PARTS=$_blocks
  PER=$(((_blocks + PARTS - 1) / PARTS))
  PARTS=$(((_blocks + PER - 1) / PER))
}
part_size() { # <k> <total>
  _left=$(($2 - $1 * PER * BLOCK))
  [ "$_left" -lt $((PER * BLOCK)) ] && echo "$_left" || echo $((PER * BLOCK))
}
pad() { printf '%04d' "$1"; }

# Bytes moved so far by the parallel parts, for watch_parts.
sent_up() { # the machine echoes each part's size
  _s=0 _j=0
  while [ "$_j" -lt "$PARTS" ]; do
    _v=$(tail -n 1 "$JOB/prog.$_j" 2>/dev/null | tr -dc 0-9)
    _s=$((_s + ${_v:-0})); _j=$((_j + 1))
  done
  echo "$_s"
}
got_down() {
  _s=0 _j=0
  while [ "$_j" -lt "$PARTS" ]; do
    [ -f "$JOB/part.$(pad "$_j")" ] && _s=$((_s + $(wc -c <"$JOB/part.$(pad "$_j")")))
    _j=$((_j + 1))
  done
  echo "$_s"
}

# Waits for the PARTS background senders (each writes done.<k> with its exit
# code), printing progress every second. <total bytes> <bytes-so-far function>.
watch_parts() {
  _t0=$(now)
  while :; do
    _all=1 _k=0
    while [ "$_k" -lt "$PARTS" ]; do [ -f "$JOB/done.$_k" ] || _all=0; _k=$((_k + 1)); done
    report "$($2)" "$1" $(($(now) - _t0))
    [ "$_all" = 1 ] && break
    sleep 1
  done
  wait
  _k=0
  while [ "$_k" -lt "$PARTS" ]; do
    [ "$(cat "$JOB/done.$_k")" = 0 ] || { echo "a connection failed (part $((_k + 1)) of $PARTS)" >&2; return 1; }
    _k=$((_k + 1))
  done
}

do_local() {
  cp -Rp "$@" "$DEST"/
}

do_rsync() {
  parse_target "$REMOTE"
  rsh="ssh $SSH_OPTS $SSH_PORT_OPT"
  if [ "$DIR" = up ]; then
    if [ "$STREAMS" -gt 1 ] && [ "$(size_of "$@")" -ge "$PAR_MIN" ]; then par_up "$@"; return; fi
    rsync -a -s -z --partial --no-inc-recursive --info=progress2 -e "$rsh" "$@" "$SSH_HOST:$DEST/"
  else
    [ "$STREAMS" -gt 1 ] && { par_down "$@"; return; }
    n=$#
    for s in "$@"; do set -- "$@" "$SSH_HOST:$s"; done
    shift "$n"
    rsync -a -s -z --partial --no-inc-recursive --info=progress2 -e "$rsh" "$@" "$DEST/"
  fi
}

do_ssh() {
  parse_target "$REMOTE"
  if [ "$DIR" = up ]; then
    if [ "$STREAMS" -gt 1 ] && [ "$(size_of "$@")" -ge "$PAR_MIN" ]; then par_up "$@"; return; fi
    unz=cat; [ "$GZ" = 1 ] && unz="gzip -dc"
    { pack "$@"; echo $? >"$JOB/left.rc"; } | squeeze "$GZ" | rssh "$unz | tar -C $(q "$DEST") -xf -"
    right=$?
    left=$(cat "$JOB/left.rc" 2>/dev/null || echo 1)
    [ "$left" -eq 0 ] || return "$left"
    return "$right"
  fi
  par_down "$@"
}

# rsync/ssh upload in parallel byte ranges of one compressed archive.
par_up() {
  A="$JOB/archive"
  { pack "$@"; echo $? >"$JOB/left.rc"; } | squeeze "$GZ" >"$A" || return 1
  [ "$(cat "$JOB/left.rc" 2>/dev/null)" = 0 ] || { echo "tar failed" >&2; return 1; }
  size=$(wc -c <"$A" | tr -d ' ')
  plan "$size"
  rand=$(od -An -N6 -tx1 /dev/urandom | tr -dc 0-9a-f)
  SSH_TMP="\"\${TMPDIR:-/tmp}/herdr-file-transfer.$rand\""
  # Each connection makes the folder if it is first, writes its part and
  # echoes the part's size every second.
  # shellcheck disable=SC2016
  mk="d=$SSH_TMP; mkdir -m 700 \"\$d\" 2>/dev/null; [ -d \"\$d\" ] && [ ! -h \"\$d\" ] && [ -w \"\$d\" ] || { echo 'cannot make a temporary folder on the machine' >&2; exit 70; };"
  k=0
  while [ "$k" -lt "$PARTS" ]; do
    p=$(pad "$k")
    # shellcheck disable=SC2016
    cmd="$mk p=\"\$d/p.$p\"; { cat >\"\$p\"; echo \$? >\"\$d/r.$p\"; } & while [ ! -f \"\$d/r.$p\" ]; do wc -c <\"\$p\" 2>/dev/null; sleep 1; done; wc -c <\"\$p\"; exit \"\$(cat \"\$d/r.$p\")\""
    (
      dd if="$A" bs="$BLOCK" skip=$((k * PER)) count="$PER" 2>/dev/null | rssh "$cmd" >"$JOB/prog.$k"
      echo $? >"$JOB/done.$k"
    ) &
    k=$((k + 1))
  done
  watch_parts "$size" sent_up || return 1
  rm -f "$A"
  unz=cat; [ "$GZ" = 1 ] && unz="gzip -dc"
  check= k=0
  while [ "$k" -lt "$PARTS" ]; do
    check="$check [ \"\$(wc -c <p.$(pad "$k") | tr -d ' ')\" = $(part_size "$k" "$size") ] || ok=0;"
    k=$((k + 1))
  done
  # shellcheck disable=SC2016
  rssh "d=$SSH_TMP; cd \"\$d\" || exit 1; ok=1; $check [ \$ok = 1 ] || { echo 'a part arrived incomplete' >&2; exit 1; }; cat p.* | $unz | tar -C $(q "$DEST") -xf -; rc=\$?; cd /; rm -rf \"\$d\"; exit \$rc" </dev/null
  rc=$?
  SSH_TMP=
  return "$rc"
}

# rsync/ssh download: one connection packs the items on the machine. A small
# result comes straight back on it; a large one is left in a temporary folder
# and fetched in parallel byte ranges.
par_down() {
  rand=$(od -An -N6 -tx1 /dev/urandom | tr -dc 0-9a-f)
  min=$PAR_MIN
  [ "$STREAMS" -gt 1 ] || min=999999999999999
  # shellcheck disable=SC2016
  script='MIN=$1 Z=$2 R=$3; shift 3
d=${TMPDIR:-/tmp}/herdr-file-transfer.$R
mkdir -m 700 "$d" || exit 70
z=cat zn=raw
[ "$Z" = 1 ] && command -v gzip >/dev/null 2>&1 && z="gzip -1" zn=gz
kb=$(du -sk "$@" 2>/dev/null | awk "{ s += \$1 } END { print s + 0 }")
n=$#
for s in "$@"; do set -- "$@" -C "$(dirname -- "$s")" "./$(basename -- "$s")"; done
shift "$n"
if [ $((kb * 1024)) -lt "$MIN" ]; then
  echo "S $zn"
  { tar -cf - "$@" || echo x >"$d/bad"; } | $z
  [ -f "$d/bad" ]; bad=$?; rm -rf "$d"; [ $bad = 1 ]; exit
fi
{ tar -cf - "$@" || echo x >"$d/bad"; } | $z >"$d/a"
[ -f "$d/bad" ] && { rm -rf "$d"; exit 1; }
echo "P $zn $d $(wc -c <"$d/a" | tr -d " ")"'
  cmd="sh -c $(q "$script") sh $min $LGZ $rand"
  for s in "$@"; do cmd="$cmd $(q "$s")"; done
  SSH_TMP="\"\${TMPDIR:-/tmp}/herdr-file-transfer.$rand\""
  { rssh "$cmd" </dev/null; echo $? >"$JOB/left.rc"; } | {
    IFS= read -r hdr || exit 1
    printf '%s\n' "$hdr" >"$JOB/hdr"
    case $hdr in
      "S gz") gzip -dc | tar -C "$DEST" -xf - ;;
      "S raw") tar -C "$DEST" -xf - ;;
      *) cat >/dev/null ;;
    esac
  }
  right=$?
  left=$(cat "$JOB/left.rc" 2>/dev/null || echo 1)
  [ "$left" -eq 0 ] || return "$left"
  hdr=$(cat "$JOB/hdr" 2>/dev/null)
  case $hdr in
    S*) SSH_TMP=; return "$right" ;;
    P*) ;;
    *) echo "unexpected answer from the machine: $hdr" >&2; return 1 ;;
  esac
  set -- $hdr
  z=0; [ "$2" = gz ] && z=1
  rdir=$3 size=$4
  case $rdir in */herdr-file-transfer."$rand") ;; *) echo "unexpected folder from the machine: $rdir" >&2; return 1 ;; esac
  case $size in ''|*[!0-9]*) echo "unexpected archive size: $size" >&2; return 1 ;; esac
  SSH_TMP=$(q "$rdir")
  plan "$size"
  k=0
  while [ "$k" -lt "$PARTS" ]; do
    (
      rssh "dd if=$(q "$rdir/a") bs=$BLOCK skip=$((k * PER)) count=$PER 2>/dev/null" </dev/null >"$JOB/part.$(pad "$k")"
      echo $? >"$JOB/done.$k"
    ) &
    k=$((k + 1))
  done
  watch_parts "$size" got_down || return 1
  got=$(got_down)
  [ "$got" = "$size" ] || { echo "incomplete download: $got of $size bytes" >&2; return 1; }
  # The machine's copy is no longer needed: drop it while this side unpacks.
  rssh "rm -rf $SSH_TMP" </dev/null >/dev/null 2>&1 &
  SSH_TMP=
  cat "$JOB"/part.* | unsqueeze "$z" | tar -C "$DEST" -xf -
  rc=$?
  wait
  return "$rc"
}

# Runs "$@" up to STREAMS at a time; call hc_wait to collect them. A command
# that fails is tried once more; a second failure is noted in $JOB/failed.
hc_bg() {
  ( "$@" || "$@" || echo x >>"$JOB/failed" ) &
  HC_RUNNING=$((HC_RUNNING + 1))
  [ "$HC_RUNNING" -lt "$STREAMS" ] || hc_wait
}
hc_wait() {
  wait
  HC_RUNNING=0
  [ ! -f "$JOB/failed" ] || { echo "a chunk failed to cross" >&2; return 1; }
}
hc_put() { "$HC" exec --on "$REMOTE" --timeout 600 -i -- sh -c 'cat >"$1"' sh "$REMOTE_TMP/${1##*/}" <"$1"; }
hc_get() { "$HC" exec --on "$REMOTE" --timeout 600 -- sh -c 'dd if="$1" bs="$2" skip="$3" count=1 2>/dev/null' sh "$REMOTE_TMP/archive" "$CHUNK" "$1" >"$JOB/chunk.$(printf '%06d' "$1")"; }

do_hc() {
  find_hc || return 1
  HC_RUNNING=0
  t0=$(now)
  if [ "$DIR" = up ]; then
    # shellcheck disable=SC2016
    out=$("$HC" exec --on "$REMOTE" --timeout 60 -- sh -c 'd=$(mktemp -d "${TMPDIR:-/tmp}/herdr-file-transfer.XXXXXX") || exit 1; echo "$d"; command -v gzip >/dev/null 2>&1 && echo gz') || return 1
    REMOTE_TMP=$(printf '%s\n' "$out" | sed -n 1p)
    case $REMOTE_TMP in */herdr-file-transfer.*) ;; *) echo "unexpected answer from the machine: $out" >&2; REMOTE_TMP=; return 1 ;; esac
    z=0; [ "$(printf '%s\n' "$out" | sed -n 2p)" = gz ] && z=$LGZ
    { pack "$@"; echo $? >"$JOB/left.rc"; } | squeeze "$z" | split -a 4 -b "$CHUNK" - "$JOB/chunk."
    [ "$(cat "$JOB/left.rc" 2>/dev/null)" = 0 ] || { echo "tar failed" >&2; return 1; }
    size=$(cat "$JOB"/chunk.* | wc -c | tr -d ' ')
    total=$(find "$JOB" -name 'chunk.*' | wc -l | tr -d ' ')
    i=0
    for c in "$JOB"/chunk.*; do
      [ -f "$c" ] || continue
      hc_bg hc_put "$c" || return 1
      i=$((i + 1))
      [ "$HC_RUNNING" = 0 ] && report "$(((i * CHUNK) < size ? i * CHUNK : size))" "$size" $(($(now) - t0))
    done
    hc_wait || return 1
    report "$size" "$size" $(($(now) - t0))
    # shellcheck disable=SC2016
    "$HC" exec --on "$REMOTE" --timeout 600 -- sh -c 'if [ "$3" = 1 ]; then cat "$1"/chunk.* | gzip -dc; else cat "$1"/chunk.*; fi | tar -C "$2" -xf -' sh "$REMOTE_TMP" "$DEST" "$z"
  else
    # shellcheck disable=SC2016
    cmd='Z=$1; shift; d=$(mktemp -d "${TMPDIR:-/tmp}/herdr-file-transfer.XXXXXX") || exit 1
z=cat zn=raw
[ "$Z" = 1 ] && command -v gzip >/dev/null 2>&1 && z="gzip -1" zn=gz
{ tar -cf - "$@" || echo x >"$d/bad"; } | $z >"$d/archive"
[ -f "$d/bad" ] && { rm -rf "$d"; exit 1; }
echo "$d"; wc -c <"$d/archive"; echo "$zn"'
    n=$#
    for s in "$@"; do set -- "$@" -C "$(dirname -- "$s")" "./$(basename -- "$s")"; done
    shift "$n"
    out=$("$HC" exec --on "$REMOTE" --timeout 600 -- sh -c "$cmd" sh "$LGZ" "$@") || return 1
    REMOTE_TMP=$(printf '%s\n' "$out" | sed -n 1p)
    size=$(printf '%s\n' "$out" | sed -n 2p | tr -d ' ')
    z=0; [ "$(printf '%s\n' "$out" | sed -n 3p)" = gz ] && z=1
    case $REMOTE_TMP in */herdr-file-transfer.*) ;; *) echo "unexpected answer from the machine: $out" >&2; REMOTE_TMP=; return 1 ;; esac
    case $size in ''|*[!0-9]*) echo "unexpected archive size: $size" >&2; return 1 ;; esac
    total=$(((size + CHUNK - 1) / CHUNK))
    i=0
    while [ "$i" -lt "$total" ]; do
      hc_bg hc_get "$i" || return 1
      i=$((i + 1))
      [ "$HC_RUNNING" = 0 ] && report "$(((i * CHUNK) < size ? i * CHUNK : size))" "$size" $(($(now) - t0))
    done
    hc_wait || return 1
    got=$(cat "$JOB"/chunk.* 2>/dev/null | wc -c | tr -d ' ')
    [ "$got" = "$size" ] || { echo "incomplete download: $got of $size bytes" >&2; return 1; }
    report "$size" "$size" $(($(now) - t0))
    cat "$JOB"/chunk.* | unsqueeze "$z" | tar -C "$DEST" -xf -
  fi
}

run() {
  JOB=$1 METHOD=$2 DIR=$3 REMOTE=$4 DEST=$5
  shift 5
  echo $$ >"$JOB/pid"
  trap 'finish 143' TERM INT
  case $METHOD in
    local) do_local "$@" ;;
    rsync) do_rsync "$@" ;;
    ssh) do_ssh "$@" ;;
    hc) do_hc "$@" ;;
    *) echo "unknown method: $METHOD" >&2; false ;;
  esac
  finish $?
}

command=$1
[ $# -gt 0 ] && shift
case $command in
  probe) probe "$@" ;;
  start) start "$@" ;;
  run) run "$@" ;;
  status) status "$@" ;;
  cancel) cancel "$@" ;;
  clean) clean "$@" ;;
  *) echo "usage: transfer.sh probe|start|status|cancel|clean ..." >&2; exit 2 ;;
esac

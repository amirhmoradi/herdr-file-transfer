#!/bin/sh
# herdr-file-transfer: the worker behind the File Transfer mod.
#
# Runs on the computer the Herdr app runs on (macOS or Linux). main.js calls it
# with exec(); nothing here is interactive. Transfers run detached, so they are
# not bound by exec()'s 10 minute limit, and report through files in a job
# folder:  log (output), pid (process group), rc (exit code, when finished).
#
#   transfer.sh probe  <ssh-target|->                      print rsync | ssh | hc
#   transfer.sh start  <job> <method> <up|down> <remote> <dest> <src>...
#   transfer.sh status <job>                               "rc=<n|running|dead>" + log tail
#   transfer.sh cancel <job>
#   transfer.sh clean  <job>
#
# method: local  copy on this computer (cp -Rp)
#         rsync  rsync over ssh (progress, resumable)
#         ssh    tar piped through ssh
#         hc     tar in 4 MiB chunks through herdr-core (any machine hc reaches)
# remote: the ssh target for rsync/ssh, the machine's name for hc, "-" for local.
# dest:   an existing folder (remote for up, local for down).
# src:    absolute paths (local for up, remote for down).

CHUNK=4194304
SSH_OPTS="-o BatchMode=yes -o ConnectTimeout=15"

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
  # shellcheck disable=SC2086
  out=$(ssh $SSH_OPTS $SSH_PORT_OPT "$SSH_HOST" 'echo HFT_OK; rsync --version 2>/dev/null | head -n 1; command -v tar >/dev/null 2>&1 && echo HFT_TAR' 2>/dev/null </dev/null)
  case $out in *HFT_OK*) ;; *) echo hc; return 0 ;; esac
  if command -v rsync >/dev/null 2>&1; then
    # --info=progress2 needs a local rsync 3.1; -s needs a remote rsync 3.0.
    # shellcheck disable=SC2046
    set -- $(rsync --version 2>/dev/null | rsync_version) $(printf '%s\n' "$out" | grep 'rsync' | rsync_version)
    if [ $# -eq 4 ] && { [ "$1" -gt 3 ] || { [ "$1" -eq 3 ] && [ "$2" -ge 1 ]; }; } && [ "$3" -ge 3 ]; then
      echo rsync; return 0
    fi
  fi
  case $out in *HFT_TAR*) command -v tar >/dev/null 2>&1 && { echo ssh; return 0; } ;; esac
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

REMOTE_TMP=
cleanup() {
  rm -f "$JOB"/chunk.* "$JOB"/archive.tar "$JOB"/left.rc 2>/dev/null
  if [ -n "$REMOTE_TMP" ]; then
    "$HC" exec --on "$REMOTE" --timeout 60 -- rm -rf "$REMOTE_TMP" >/dev/null 2>&1
    REMOTE_TMP=
  fi
}

finish() {
  cleanup
  echo "$1" >"$JOB/rc.tmp" && mv "$JOB/rc.tmp" "$JOB/rc"
  exit "$1"
}

# Callers turn the paths in "$@" into tar arguments, -C <parent> ./<name> for
# each, so an archive holds only the picked names, whatever folders they are in.

do_local() {
  cp -Rp "$@" "$DEST"/
}

do_rsync() {
  parse_target "$REMOTE"
  rsh="ssh $SSH_OPTS $SSH_PORT_OPT"
  if [ "$DIR" = up ]; then
    rsync -a -s --partial --no-inc-recursive --info=progress2 -e "$rsh" "$@" "$SSH_HOST:$DEST/"
  else
    n=$#
    for s in "$@"; do set -- "$@" "$SSH_HOST:$s"; done
    shift "$n"
    rsync -a -s --partial --no-inc-recursive --info=progress2 -e "$rsh" "$@" "$DEST/"
  fi
}

do_ssh() {
  parse_target "$REMOTE"
  if [ "$DIR" = up ]; then
    n=$#
    for s in "$@"; do set -- "$@" -C "$(dirname -- "$s")" "./$(basename -- "$s")"; done
    shift "$n"
    # shellcheck disable=SC2086
    { tar -cf - "$@"; echo $? >"$JOB/left.rc"; } | ssh $SSH_OPTS $SSH_PORT_OPT "$SSH_HOST" "tar -C $(q "$DEST") -xf -"
  else
    cmd="tar -cf -"
    for s in "$@"; do cmd="$cmd -C $(q "$(dirname -- "$s")") $(q "./$(basename -- "$s")")"; done
    # shellcheck disable=SC2086
    { ssh $SSH_OPTS $SSH_PORT_OPT "$SSH_HOST" "$cmd" </dev/null; echo $? >"$JOB/left.rc"; } | tar -C "$DEST" -xf -
  fi
  right=$?
  left=$(cat "$JOB/left.rc" 2>/dev/null || echo 1)
  [ "$left" -eq 0 ] || return "$left"
  return "$right"
}

do_hc() {
  find_hc || return 1
  if [ "$DIR" = up ]; then
    n=$#
    for s in "$@"; do set -- "$@" -C "$(dirname -- "$s")" "./$(basename -- "$s")"; done
    shift "$n"
    { tar -cf - "$@"; echo $? >"$JOB/left.rc"; } | split -b "$CHUNK" - "$JOB/chunk."
    [ "$(cat "$JOB/left.rc" 2>/dev/null)" = 0 ] || { echo "tar failed" >&2; return 1; }
    REMOTE_TMP=$("$HC" exec --on "$REMOTE" --timeout 60 -- sh -c 'mktemp -d "${TMPDIR:-/tmp}/herdr-file-transfer.XXXXXX"') || return 1
    [ -n "$REMOTE_TMP" ] || return 1
    total=$(find "$JOB" -name 'chunk.*' | wc -l | tr -d ' ')
    i=0
    for c in "$JOB"/chunk.*; do
      [ -f "$c" ] || continue
      # shellcheck disable=SC2016
      "$HC" exec --on "$REMOTE" --timeout 600 -i -- sh -c 'cat >>"$1"' sh "$REMOTE_TMP/archive.tar" <"$c" || return 1
      rm -f "$c"
      i=$((i + 1))
      echo "chunk $i/$total $((i * 100 / total))%"
    done
    # shellcheck disable=SC2016
    "$HC" exec --on "$REMOTE" --timeout 600 -- sh -c 'tar -C "$2" -xf "$1"' sh "$REMOTE_TMP/archive.tar" "$DEST"
  else
    cmd='d=$(mktemp -d "${TMPDIR:-/tmp}/herdr-file-transfer.XXXXXX") || exit 1; shift; tar -cf "$d/archive.tar" "$@" || { rm -rf "$d"; exit 1; }; echo "$d"; wc -c <"$d/archive.tar"'
    n=$#
    for s in "$@"; do set -- "$@" -C "$(dirname -- "$s")" "./$(basename -- "$s")"; done
    shift "$n"
    out=$("$HC" exec --on "$REMOTE" --timeout 600 -- sh -c "$cmd" sh x "$@") || return 1
    REMOTE_TMP=$(printf '%s\n' "$out" | sed -n 1p)
    size=$(printf '%s\n' "$out" | sed -n 2p | tr -d ' ')
    case $REMOTE_TMP in */herdr-file-transfer.*) ;; *) echo "unexpected answer from the machine: $out" >&2; REMOTE_TMP=; return 1 ;; esac
    case $size in ''|*[!0-9]*) echo "unexpected archive size: $size" >&2; return 1 ;; esac
    total=$(((size + CHUNK - 1) / CHUNK))
    : >"$JOB/archive.tar"
    i=0
    while [ "$i" -lt "$total" ]; do
      # shellcheck disable=SC2016
      "$HC" exec --on "$REMOTE" --timeout 600 -- sh -c 'dd if="$1" bs="$2" skip="$3" count=1 2>/dev/null' sh "$REMOTE_TMP/archive.tar" "$CHUNK" "$i" >>"$JOB/archive.tar" || return 1
      i=$((i + 1))
      echo "chunk $i/$total $((i * 100 / total))%"
    done
    got=$(wc -c <"$JOB/archive.tar" | tr -d ' ')
    [ "$got" = "$size" ] || { echo "incomplete download: $got of $size bytes" >&2; return 1; }
    tar -C "$DEST" -xf "$JOB/archive.tar"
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

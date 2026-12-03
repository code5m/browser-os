#!/usr/bin/env bash
# Provision only the reviewed dependency. Never stop a listener or touch data.
set -euo pipefail
umask 077
readonly REPO=https://github.com/code5m/bfc-workbench.git
readonly PIN=5a37c20c8089533facbd61d23d3a2b67694d043b
mode=${1:---check}
if [[ $# -gt 1 || ( "$mode" != --check && "$mode" != --install ) ]]; then
  printf 'Usage: %s [--check|--install]\n' "$0" >&2
  exit 2
fi
root=${BROWSEROS_BFC_SERVICE_DIR:-"$HOME/.local/share/BrowserOS/bfc-workbench"}
data=${BILIBILI_FAVORITES_DATA_DIR:-${BROWSEROS_BFC_DATA_DIR:-"$HOME/Documents/Bilibili-Favorites-Review"}}
fail() { printf '%s\n' "$1" >&2; exit 1; }
[[ "$root" = /* && "$data" = /* ]] || fail 'BFC_PATH_NOT_ABSOLUTE'
# Reject symlinks in the path, including intermediate existing directories.
check_path() {
  local path=$1 part
  while [[ "$path" != / ]]; do
    [[ ! -L "$path" ]] || fail 'BFC_PATH_SYMLINK'
    if [[ -e "$path" && ! -d "$path" ]]; then fail 'BFC_PATH_NOT_DIRECTORY'; fi
    part=$(dirname -- "$path")
    [[ "$part" != "$path" ]] || break
    path=$part
  done
}
root=$(realpath -ms -- "$root")
data=$(realpath -ms -- "$data")
[[ "$root" != / && "$data" != / && "$root" != "$data" && "$root/" != "$data/"* && "$data/" != "$root/"* ]] || fail 'BFC_DATA_SOURCE_OVERLAP'
check_path "$root"
check_path "$data"
command -v git >/dev/null || fail 'BFC_GIT_UNAVAILABLE'
if [[ -n "${BROWSEROS_BFC_NODE:-}" ]]; then
  node=$BROWSEROS_BFC_NODE
  [[ "$node" = /* && -x "$node" && -f "$node" ]] || fail 'BFC_SERVICE_NODE_UNAVAILABLE'
elif [[ -x "$HOME/.local/bin/node" && -f "$HOME/.local/bin/node" ]]; then
  node="$HOME/.local/bin/node"
else
  node=$(command -v node) || fail 'BFC_SERVICE_NODE_UNAVAILABLE'
fi
node_version=$("$node" --version)
[[ "$node_version" =~ ^v([0-9]+)\. ]] || fail 'BFC_NODE_VERSION_UNKNOWN'
(( BASH_REMATCH[1] >= 20 )) || fail 'BFC_NODE_VERSION_UNSUPPORTED'
printf 'BFC_NODE=%s\nBFC_REQUIRED_COMMIT=%s\n' "$node_version" "$PIN"
printf 'BFC_SOURCE=%s\nBFC_DATA=%s\n' "$root" "$data"
if command -v ss >/dev/null; then
  if [[ -n "$(ss -H -ltn 'sport = :4198')" ]]; then
    printf '%s\n' 'BFC_PORT_OCCUPIED: existing listener retained; use its owner to resolve the conflict.'
  else
    printf '%s\n' 'BFC_PORT_FREE'
  fi
else
  printf '%s\n' 'BFC_PORT_UNKNOWN: ss unavailable'
fi
if [[ -e "$root" ]]; then
  [[ -d "$root/.git" && ! -L "$root/.git" && -f "$root/server.mjs" && ! -L "$root/server.mjs" ]] || fail 'BFC_EXISTING_SOURCE_UNTRUSTED'
  [[ "$(git -C "$root" rev-parse HEAD)" = "$PIN" ]] || fail 'BFC_EXISTING_VERSION_MISMATCH: move or upgrade the existing checkout explicitly'
  [[ -z "$(git -C "$root" status --porcelain --untracked-files=all)" ]] || fail 'BFC_EXISTING_SOURCE_DIRTY: existing files preserved'
  printf '%s\n' 'BFC_SOURCE_READY: pinned clean checkout; runtime authentication still required'
  exit 0
fi
[[ "$mode" = --install ]] || fail 'BFC_SERVICE_NOT_INSTALLED'
parent=$(dirname -- "$root")
mkdir -p -- "$parent"
check_path "$parent"
stage=$(mktemp -d -- "$parent/.bfc-stage.XXXXXXXX")
trap 'rm -rf -- "$stage"' EXIT
GIT_TERMINAL_PROMPT=0 git clone --no-checkout -- "$REPO" "$stage/service"
git -C "$stage/service" checkout --detach "$PIN"
[[ "$(git -C "$stage/service" rev-parse HEAD)" = "$PIN" && -f "$stage/service/server.mjs" && -z "$(git -C "$stage/service" status --porcelain --untracked-files=all)" ]] || fail 'BFC_PIN_VERIFICATION_FAILED'
# Publish a new checkout only; do not replace an existing installation.
mv -T --no-clobber -- "$stage/service" "$root"
[[ ! -e "$stage/service" ]] || fail 'BFC_INSTALL_CONFLICT: existing directory preserved'
printf '%s\n' 'BFC_SOURCE_INSTALLED: no server started; data untouched; authenticate inside BrowserOS'

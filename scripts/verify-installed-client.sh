#!/usr/bin/env bash
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
APP_NAME="mvp-browser-os"
DEB_DIR="$ROOT/src-tauri/target/release/bundle/deb"
DEB_PATH=""
EXTRACT_DIR=""
LOG_FILE="${TMPDIR:-/tmp}/mvp-browser-os-verify-startup.log"
EXTRACTED_BIN="$EXTRACT_DIR/usr/bin/$APP_NAME"
INSTALLED_BIN="/usr/bin/$APP_NAME"
BUILD=0
INSTALL=0
PREBUILT_FRONTEND=0
START_CLIENT=1
RESOURCE_MINUTES=0
NATIVE_58_REVIEW=0
NATIVE_58_EVIDENCE_DIR="${TMPDIR:-/tmp}/browseros-native-58-evidence"
FAILURES=0
WARNINGS=0
OWN_PID=""
PACKAGE_SHA=""
EXTRACTED_SHA=""
INSTALLED_SHA=""
RUNNING_SHA=""
RUNNING_PID=""
LAUNCH_KIND="not_run"
LAUNCH_STATUS="NOT_RUN"
EVIDENCE_DIR=""

usage() {
  cat <<'EOF'
Usage: bash scripts/verify-installed-client.sh [--build] [--install] [--prebuilt-frontend] [--no-start] [--resource-minutes 5|30] [--native-58-review]

Checks the real packaged Tauri client, not only the Vite browser page.

Options:
  --build     Build the deb package before checking it.
  --install   Build, stop existing app instances, install the deb, then verify it.
  --prebuilt-frontend  Reuse a dist/ tagged with the exact Git SHA. Disables
                       Tauri beforeBuildCommand to avoid a second frontend build.
  --no-start  Skip the GUI cold-start check. Useful on headless machines.
  --resource-minutes 5|30  Measure sustained RSS/PSS/CPU after first paint.
  --native-58-review  Run all 58 legacy Native commands through the installed
                      Tauri GUI under an isolated Xvfb/XDG profile; requires --install.
EOF
}

ok() { printf '[OK] %s\n' "$*"; }
warn() { WARNINGS=$((WARNINGS + 1)); printf '[WARN] %s\n' "$*"; }
fail() { FAILURES=$((FAILURES + 1)); printf '[FAIL] %s\n' "$*"; }
hint() { printf '       -> %s\n' "$*"; }

stop_owned_client() {
  local pid="$OWN_PID" attempt
  [[ -n "$pid" ]] || return 0
  # This is the child launched by this script. Do not retry or escalate TERM.
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM "$pid" 2>/dev/null || true
    for ((attempt = 0; attempt < 20; attempt++)); do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.5
    done
    if kill -0 "$pid" 2>/dev/null; then
      hint "Verification client pid=$pid did not stop within 10 seconds. Check and close it before retrying." >&2
      return 1
    fi
  fi
  wait "$pid" 2>/dev/null || true
  OWN_PID=""
}

cleanup() {
  # Remove only the directory allocated by this invocation, and only after
  # its client has stopped. Never remove a caller-supplied extraction path.
  if stop_owned_client && [[ -n "$EXTRACT_DIR" && -d "$EXTRACT_DIR" ]]; then
    rm -rf -- "$EXTRACT_DIR"
  fi
}
trap cleanup EXIT

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build) BUILD=1 ;;
    --install) BUILD=1; INSTALL=1 ;;
    --prebuilt-frontend) PREBUILT_FRONTEND=1 ;;
    --no-start) START_CLIENT=0 ;;
    --resource-minutes)
      shift
      case "${1:-}" in 5|30) RESOURCE_MINUTES="$1" ;; *) fail "--resource-minutes must be 5 or 30"; usage; exit 2 ;; esac
      ;;
    --native-58-review) NATIVE_58_REVIEW=1 ;;
    -h|--help) usage; exit 0 ;;
    *) fail "Unknown option: $1"; usage; exit 2 ;;
  esac
  shift
done

native_review_preflight() {
  python3 "$ROOT/scripts/native-58-gui-regression.py" \
    --preflight-only --evidence-dir "$NATIVE_58_EVIDENCE_DIR"
}

if [[ "$NATIVE_58_REVIEW" -eq 1 ]]; then
  if [[ "$START_CLIENT" -eq 0 || "$INSTALL" -eq 0 ]]; then
    fail "--native-58-review requires --install and the installed GUI cold-start check."
    exit 2
  fi
  if ! native_review_preflight; then
    fail "Native 58 preflight failed before building or installing."
    hint "If the evidence directory is already in use, set TMPDIR to a fresh directory and retry."
    exit 2
  fi
fi

printf '== mvp-browser-os installed client verification ==\n'
printf 'Project: %s\n\n' "$ROOT"

if [[ ! -f "$ROOT/package.json" ]] || ! grep -q '"name": "mvp-browser-os"' "$ROOT/package.json"; then
  fail "This does not look like the mvp-browser-os frontend package."
  hint "Run this script from /home/ainfinit/Documents/极智简单/V3/mvp-browser-os-v3, not from a different project."
else
  ok "package.json identifies mvp-browser-os."
fi

if [[ ! -f "$ROOT/src-tauri/Cargo.toml" ]] || ! grep -q '^name = "mvp-browser-os"' "$ROOT/src-tauri/Cargo.toml"; then
  fail "src-tauri/Cargo.toml does not identify the Tauri client package."
  hint "Check whether AGENTS.md or the working directory points to the wrong repository."
else
  ok "src-tauri/Cargo.toml identifies the Tauri client."
fi

if [[ -f "$ROOT/AGENTS.md" ]]; then
  if grep -q '后端 Java 支付中台\|phantom-payment' "$ROOT/AGENTS.md"; then
    fail "AGENTS.md still contains Java payment-center instructions in this Tauri client project."
    hint "Treat that block as polluted scope and fix AGENTS.md before making project decisions."
  elif grep -q 'Tauri\|Vue\|mvp-browser-os' "$ROOT/AGENTS.md"; then
    ok "AGENTS.md contains current client-project guidance."
  else
    warn "AGENTS.md exists but does not clearly mention this Tauri/Vue client."
    hint "Add a project identity section so future agents do not apply unrelated rules."
  fi
else
  warn "AGENTS.md is missing."
  hint "Add project-scoped startup and install verification rules."
fi

if [[ -f "$ROOT/scripts/check-workspace-startup.mjs" ]]; then
  if (cd "$ROOT" && node scripts/check-workspace-startup.mjs >/tmp/mvp-browser-os-workspace-startup.out 2>&1); then
    ok "Workspace store startup regression passed."
  else
    fail "Workspace store startup regression failed."
    sed 's/^/       /' /tmp/mvp-browser-os-workspace-startup.out >&2
    hint "Fix frontend runtime initialization before building; TypeScript build can miss TDZ/order bugs."
  fi
else
  fail "scripts/check-workspace-startup.mjs is missing."
  hint "Add a Pinia store construction test so blank-screen startup regressions are caught."
fi

if [[ -f "$ROOT/scripts/check-image-preview-lazy-loading.mjs" ]]; then
  if (cd "$ROOT" && node scripts/check-image-preview-lazy-loading.mjs >/tmp/mvp-browser-os-image-preview.out 2>&1); then
    ok "Image preview lazy-loading regression passed."
  else
    fail "Image preview lazy-loading regression failed."
    sed 's/^/       /' /tmp/mvp-browser-os-image-preview.out >&2
    hint "Directory preview must not batch-read images. Keep image loading visible-area driven with bounded concurrency."
  fi
else
  warn "scripts/check-image-preview-lazy-loading.mjs is missing."
  hint "Add a regression so large image directories cannot reintroduce eager data URL loading."
fi

# A branch switch can leave node_modules at a version newer than package-lock.
# Validate every direct dependency, not merely the presence of terser.
if [[ "$BUILD" -eq 1 ]]; then
  if ! (cd "$ROOT" && node scripts/check-locked-npm-deps.mjs); then
    printf '\n== Restoring locked frontend dependencies ==\n'
    if ! (cd "$ROOT" && npm ci --no-audit --no-fund); then
      fail "npm ci failed; refusing to build or install a stale release."
      exit 1
    fi
    if ! (cd "$ROOT" && node scripts/check-locked-npm-deps.mjs); then
      fail "Frontend dependencies still differ from package-lock.json after npm ci."
      exit 1
    fi
    ok "Locked frontend dependencies restored."
  fi
fi

if [[ "$RESOURCE_MINUTES" -gt 0 && ( "$START_CLIENT" -eq 0 || "$INSTALL" -eq 0 ) ]]; then
  fail "--resource-minutes requires --install and the packaged client cold-start check."
  exit 2
fi

if [[ "$PREBUILT_FRONTEND" -eq 1 ]]; then
  if [[ "$BUILD" -ne 1 ]]; then
    fail "--prebuilt-frontend requires --build or --install."
    exit 2
  fi
  SOURCE_SHA="$(git -C "$ROOT" rev-parse HEAD)" || exit 1
  if [[ ! -s "$ROOT/dist/index.html" ||
        ! -f "$ROOT/browseros-ci-source-sha.txt" ||
        "$(cat "$ROOT/browseros-ci-source-sha.txt")" != "$SOURCE_SHA" ]]; then
    fail "Prebuilt frontend has no matching source SHA; refusing stale dist and native packaging."
    exit 1
  fi
  ok "Prebuilt frontend source SHA matches checked out source."
fi

if [[ "$BUILD" -eq 1 ]]; then
  printf '\n== Building deb package ==\n'
  if [[ "$PREBUILT_FRONTEND" -eq 1 ]]; then
    # Only CI with exact-SHA verified dist may disable beforeBuildCommand.
    # The Rust release binary is still compiled ONCE by Tauri.
    BUILD_COMMAND=(npm run tauri -- build --bundles deb --config '{"build":{"beforeBuildCommand":""}}')
  else
    BUILD_COMMAND=(npm run tauri -- build --bundles deb)
  fi
  if (cd "$ROOT" && "${BUILD_COMMAND[@]}"); then
    ok "Deb package build completed."
  else
    fail "Deb package build failed."
    hint "Fix the build first; do not validate an old package after a failed build."
    # A previous deb may exist, but it is not evidence of this source revision.
    # Stop immediately rather than inspecting and cold-starting that stale artifact.
    exit 1
  fi
fi

# Refuse stale or ambiguous package versions rather than silently choosing one.
resolve_deb_path() {
  local packages=()
  shopt -s nullglob
  packages=("$DEB_DIR"/mvp-browser-os_*.deb)
  shopt -u nullglob
  if [[ "${#packages[@]}" -ne 1 ]]; then
    fail "Expected exactly one BrowserOS Debian package in $DEB_DIR; found ${#packages[@]}."
    return 1
  fi
  if [[ "$(dpkg-deb --field "${packages[0]}" Package 2>/dev/null || true)" != "$APP_NAME" ]]; then
    fail "Debian package identity does not match $APP_NAME."
    return 1
  fi
  DEB_PATH="${packages[0]}"
  ok "Selected unambiguous Debian package: $DEB_PATH"
}
if ! resolve_deb_path; then
  exit 1
fi

stop_existing_instances() {
  local process_list
  process_list="$(pgrep -a -x "$APP_NAME" || true)"
  if [[ -z "$process_list" ]]; then
    ok "No existing $APP_NAME process needs to be stopped."
    return 0
  fi
  printf '%s\n' "$process_list" | while read -r pid rest; do
    [[ -z "$pid" ]] && continue
    local exe
    exe="$(readlink "/proc/$pid/exe" 2>/dev/null || printf '<unreadable>')"
    if [[ "$exe" == "$INSTALLED_BIN" || "$exe" == "$ROOT/src-tauri/target/release/$APP_NAME" || "$rest" == *"$APP_NAME"* ]]; then
      printf '[INFO] Stopping existing instance pid=%s exe=%s\n' "$pid" "$exe"
      kill "$pid" 2>/dev/null || true
    else
      warn "Found $APP_NAME-like process but skipped it because its executable is unexpected: pid=$pid exe=$exe"
    fi
  done
  for _ in $(seq 1 20); do
    [[ -z "$(pgrep -a -x "$APP_NAME" || true)" ]] && break
    sleep 0.2
  done
  if [[ -n "$(pgrep -a -x "$APP_NAME" || true)" ]]; then
    fail "Existing $APP_NAME process is still running after stop request."
    hint "Close it from the UI or run: pkill -x $APP_NAME"
    return 1
  fi
  ok "Existing $APP_NAME instances stopped."
}

if [[ "$INSTALL" -eq 1 ]]; then
  printf '\n== Install deb package ==\n'
  if [[ ! -f "$DEB_PATH" ]]; then
    fail "Cannot install because deb package is missing: $DEB_PATH"
  elif [[ "$FAILURES" -gt 0 ]]; then
    fail "Install skipped because earlier checks already failed."
  else
    if [[ "$NATIVE_58_REVIEW" -eq 1 ]]; then
      # An isolated display does not authorize closing another BrowserOS session.
      if ! native_review_preflight; then
        fail "Native 58 preflight failed; stopping before package installation."
        exit 2
      fi
    else
      stop_existing_instances
    fi
    if [[ "$FAILURES" -eq 0 ]]; then
      if sudo apt install --reinstall -y "$DEB_PATH"; then
        ok "Deb package installed."
      else
        fail "Deb package install failed."
        hint "If sudo asked for a password, run the same command in a terminal: sudo apt install --reinstall -y '$DEB_PATH'"
      fi
    fi
  fi
fi

if [[ ! -f "$DEB_PATH" ]]; then
  fail "Deb package not found: $DEB_PATH"
  hint "Run: npm run tauri -- build --bundles deb"
  exit 1
else
  ok "Deb package exists: $DEB_PATH"
fi

if [[ -f "$DEB_PATH" ]]; then
  PACKAGE_SHA="$(sha256sum "$DEB_PATH" | awk '{print $1}')"
  # An extraction failure must never leave a previous executable available.
  EXTRACT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/browseros-verify-deb.XXXXXXXX")" || exit 1
  EXTRACTED_BIN="$EXTRACT_DIR/usr/bin/$APP_NAME"
  if dpkg-deb -x "$DEB_PATH" "$EXTRACT_DIR"; then
    ok "Deb package extracted for inspection."
  else
    fail "Cannot extract deb package."
    hint "The package is corrupt or dpkg-deb is unavailable. Rebuild the deb."
    exit 1
  fi
fi

if [[ -x "$EXTRACTED_BIN" ]]; then
  EXTRACTED_SHA="$(sha256sum "$EXTRACTED_BIN" | awk '{print $1}')"
  ok "Package contains executable: $EXTRACTED_BIN"
else
  fail "Package does not contain executable usr/bin/$APP_NAME."
  hint "Check src-tauri/tauri.conf.json productName/identifier and bundler output."
fi

if [[ -x "$INSTALLED_BIN" && -x "$EXTRACTED_BIN" ]]; then
  INSTALLED_SHA="$(sha256sum "$INSTALLED_BIN" | awk '{print $1}')"
  EXTRACTED_SHA="$(sha256sum "$EXTRACTED_BIN" | awk '{print $1}')"
  if [[ "$INSTALLED_SHA" =~ ^[a-f0-9]{64}$ && "$INSTALLED_SHA" == "$EXTRACTED_SHA" ]]; then
    ok "Installed /usr/bin binary matches the deb package."
  else
    if [[ "$INSTALL" -eq 1 ]]; then
      fail "Installed /usr/bin binary still does not match the deb package after install."
    else
      fail "Installed /usr/bin binary does not match the deb package."
      hint "Install the new package: sudo apt install --reinstall -y '$DEB_PATH'"
    fi
    hint "The apt '_apt sandbox' warning for a local deb is usually not an install failure; compare hashes after install."
  fi
elif [[ -x "$EXTRACTED_BIN" ]]; then
  warn "Installed binary is not present at $INSTALLED_BIN."
  hint "Install it with: sudo apt install --reinstall -y '$DEB_PATH'"
fi

DESKTOP_FILE="/usr/share/applications/$APP_NAME.desktop"
if [[ -f "$DESKTOP_FILE" ]]; then
  EXEC_LINE="$(grep -E '^Exec=' "$DESKTOP_FILE" | tail -n 1 || true)"
  ICON_LINE="$(grep -E '^Icon=' "$DESKTOP_FILE" | tail -n 1 || true)"
  WM_LINE="$(grep -E '^StartupWMClass=' "$DESKTOP_FILE" | tail -n 1 || true)"
  if [[ "$EXEC_LINE" == "Exec=$APP_NAME" || "$EXEC_LINE" == "Exec=/usr/bin/$APP_NAME" ]]; then
    ok "Desktop Exec points to $APP_NAME."
  else
    fail "Desktop Exec is suspicious: ${EXEC_LINE:-<missing>}"
    hint "Reinstall the deb and refresh desktop database: sudo update-desktop-database /usr/share/applications"
  fi
  [[ -n "$ICON_LINE" ]] && ok "Desktop icon is set: $ICON_LINE" || warn "Desktop Icon is missing."
  [[ -n "$WM_LINE" ]] && ok "StartupWMClass is set: $WM_LINE" || warn "StartupWMClass is missing."
else
  warn "Desktop file is not installed: $DESKTOP_FILE"
  hint "Install the package, then verify the launcher again."
fi

printf '\n== Existing process check ==\n'
PROCESS_LIST="$(pgrep -a -x "$APP_NAME" || true)"
if [[ -n "$PROCESS_LIST" ]]; then
  warn "Existing $APP_NAME process found; Tauri single-instance can route a new launch to this old process."
  printf '%s\n' "$PROCESS_LIST" | while read -r pid rest; do
    [[ -z "$pid" ]] && continue
    EXE="$(readlink "/proc/$pid/exe" 2>/dev/null || printf '<unreadable>')"
    printf '       pid=%s exe=%s\n' "$pid" "$EXE"
  done
  hint "Close the app from the UI, or run: kill <pid>"
  hint "Then rerun this script so the cold-start check is not hijacked by an old instance."
else
  ok "No existing $APP_NAME process is running."
fi

if [[ "$START_CLIENT" -eq 1 ]]; then
  CLIENT_BIN="$EXTRACTED_BIN"
  LAUNCH_KIND="extracted"
  if [[ "$INSTALLED_SHA" =~ ^[a-f0-9]{64}$ && "$INSTALLED_SHA" == "$EXTRACTED_SHA" ]]; then
    CLIENT_BIN="$INSTALLED_BIN"
    LAUNCH_KIND="installed"
  fi
  if [[ "$NATIVE_58_REVIEW" -eq 1 ]]; then
    # Native 58 is installed-binary evidence; never fall back to the extracted client.
    if [[ ! -x "$INSTALLED_BIN" || ! -x "$EXTRACTED_BIN" ]] || ! cmp -s -- "$INSTALLED_BIN" "$EXTRACTED_BIN"; then
      fail "Native 58 installed-GUI review requires an installed executable matching the built deb."
      exit 1
    fi
    CLIENT_BIN="$INSTALLED_BIN"
    LAUNCH_KIND="installed"
  elif [[ "$INSTALL" -eq 1 && -x "$INSTALLED_BIN" && -x "$EXTRACTED_BIN" ]]; then
    INSTALLED_SHA="$(sha256sum "$INSTALLED_BIN" | awk '{print $1}')"
    EXTRACTED_SHA="$(sha256sum "$EXTRACTED_BIN" | awk '{print $1}')"
    if [[ "$INSTALLED_SHA" =~ ^[a-f0-9]{64}$ && "$INSTALLED_SHA" == "$EXTRACTED_SHA" ]]; then
      CLIENT_BIN="$INSTALLED_BIN"
      LAUNCH_KIND="installed"
    else
      fail "Refusing to substitute an extracted binary for the requested installed client."
      exit 1
    fi
  elif [[ "$INSTALL" -eq 1 || "$RESOURCE_MINUTES" -gt 0 ]]; then
    fail "Requested installed-client executable is missing; extracted launch cannot substitute."
    exit 1
  fi
  printf '\n== Cold-start check (%s) from %s ==\n' "$LAUNCH_KIND" "$CLIENT_BIN"
  if [[ -n "$PROCESS_LIST" ]]; then
    fail "Cold-start check skipped because an existing single-instance process is running."
    hint "Stop the listed process, install the new deb if needed, then rerun: bash scripts/verify-installed-client.sh"
  elif [[ -z "${DISPLAY:-}" && -z "${WAYLAND_DISPLAY:-}" ]]; then
    if [[ "$RESOURCE_MINUTES" -gt 0 ]]; then
      fail "Sustained-resource acceptance requires an actual GUI display and first paint."
    else
      warn "No DISPLAY/WAYLAND_DISPLAY is available; GUI cold-start check skipped."
    fi
    hint "Run this on the desktop session, or use --no-start in CI/headless shells."
  elif [[ ! -x "$CLIENT_BIN" ]]; then
    fail "Cannot cold-start because packaged executable is missing."
  else
    : > "$LOG_FILE"
    WEBKIT_DISABLE_DMABUF_RENDERER=1 GDK_BACKEND="${GDK_BACKEND:-x11}" GTK_USE_PORTAL=0 "$CLIENT_BIN" >"$LOG_FILE" 2>&1 &
    OWN_PID=$!
    RUNNING_PID="$OWN_PID"
    ok "Started $LAUNCH_KIND package pid=$OWN_PID."
    FOUND=0
    for _ in $(seq 1 24); do
      if grep -q '\[FE\].*vue mounted' "$LOG_FILE" && grep -q 'first-paint probe.*root=ok' "$LOG_FILE"; then
        FOUND=1
        break
      fi
      if ! kill -0 "$OWN_PID" 2>/dev/null; then
        break
      fi
      sleep 0.5
    done
    if [[ "$FOUND" -eq 1 ]]; then
      # /proc/PID/exe identifies the actual running executable inode, not
      # just the file now installed at the launcher path. Reject old/deleted
      # executables and unexpected process routes even if startup logs match.
      RUNNING_EXE="$(readlink "/proc/$OWN_PID/exe" 2>/dev/null || true)"
      EXPECTED_EXE="$(readlink -f "$CLIENT_BIN" 2>/dev/null || true)"
      RUNNING_SHA="$(sha256sum "/proc/$OWN_PID/exe" 2>/dev/null | awk '{print $1}')"
      if [[ -z "$EXPECTED_EXE" || "$RUNNING_EXE" != "$EXPECTED_EXE" || ! "$RUNNING_SHA" =~ ^[a-f0-9]{64}$ || "$RUNNING_SHA" != "$EXTRACTED_SHA" ]] || ! kill -0 "$OWN_PID" 2>/dev/null; then
        LAUNCH_STATUS="PROCESS_IDENTITY_MISMATCH"
        fail "Cold-start process identity/hash does not match the selected package."
        FOUND=0
      else
        LAUNCH_STATUS="FIRST_PAINT_PROBE_GUI_PENDING"
        ok "$LAUNCH_KIND package process identity and first-paint probe matched; GUI_PENDING."
      fi
    fi
    if [[ "$FOUND" -eq 1 ]]; then
      # Real process-tree one-shot evidence after first paint, no additional daemon.
      # Optional evidence must never turn a missing /proc permission into a fake zero.
      if command -v node >/dev/null 2>&1; then
        if ! node "$ROOT/scripts/measure-app-resources.mjs" --pid "$OWN_PID" --interval-ms 1000 > "${TMPDIR:-/tmp}/browseros-native-resource.json"; then
          if [[ "$RESOURCE_MINUTES" -gt 0 ]]; then
            fail "Required native process-resource evidence could not be collected."
          else
            warn "原生资源指标不可用（不报告伪测量）"
          fi
        fi
        if [[ "$RESOURCE_MINUTES" -gt 0 ]]; then
          BROWSEROS_APP_SHA="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || printf 'unknown')" \
            node "$ROOT/scripts/benchmark-resource-scenarios.mjs" --pid "$OWN_PID" \
              --minutes "$RESOURCE_MINUTES" --interval-ms 1000 \
              --out "${TMPDIR:-/tmp}/browseros-installed-resource.json" || fail "Installed client sustained resource benchmark did not complete."
        fi
      elif [[ "$RESOURCE_MINUTES" -gt 0 ]]; then
        fail "Required resource measurement cannot proceed without Node.js."
      fi
      grep -E '\[main\] main window url=|\[FE\].*vue mounted|first-paint probe|\[M0\] m0_ready' "$LOG_FILE" | tail -n 8 | sed 's/^/       /'
      if [[ "$NATIVE_58_REVIEW" -eq 1 ]]; then
        # End the cold-start process before the isolated effect runner launches
        # its own instance; never route the review to a pre-existing singleton.
        if stop_owned_client; then
          printf '\n== Native 58 installed-GUI side-effect review ==\n'
          if ! python3 "$ROOT/scripts/native-58-gui-regression.py" \
            --binary "$CLIENT_BIN" \
            --evidence-dir "$NATIVE_58_EVIDENCE_DIR"; then
            fail "Native 58 installed-GUI side-effect review did not pass."
          else
            ok "All 58 legacy Native commands produced installed-GUI side-effect evidence."
          fi
        else
          fail "Native 58 installed-GUI side-effect review skipped because the cold-start client did not stop."
        fi
      fi
    else
      if [[ "$LAUNCH_STATUS" == "NOT_RUN" ]]; then LAUNCH_STATUS="STARTUP_PROBE_FAILED"; fi
      fail "Selected package did not establish process identity + Vue mount + first-paint."
      sed -n '1,160p' "$LOG_FILE" | sed 's/^/       /'
      hint "If logs show ReferenceError/TypeError, fix frontend startup before packaging."
      hint "If logs show an old dev URL or no tauri://localhost, inspect tauri config and single-instance routing."
      hint "If screenshots are black on Wayland, first verify the screenshot tool; black scrot output alone is not proof of blank UI."
    fi
  fi
fi

stop_owned_client || fail "Cold-start client did not stop after verification."

# Record bounded metadata separately from GUI evidence; a checkout SHA is
# not a proof that an existing package was built from it.
EVIDENCE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/browseros-package-evidence.XXXXXXXX")" || exit 1
CHECKOUT_SHA="$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || true)"
if python3 - "$EVIDENCE_DIR/package-process.json" "$CHECKOUT_SHA" "$PACKAGE_SHA" "$EXTRACTED_SHA" "$INSTALLED_SHA" "$RUNNING_SHA" "$RUNNING_PID" "$LAUNCH_KIND" "$LAUNCH_STATUS" "$FAILURES" "$BUILD" <<'PY'
import json, re, sys
from datetime import datetime, timezone
path, checkout, package, extracted, installed, running, pid, kind, status, failures, built = sys.argv[1:]
def digest(value):
    return value if re.fullmatch(r"[0-9a-f]{64}", value) else None
report = {
    "schema": 1, "platform": "linux",
    "observed_at": datetime.now(timezone.utc).isoformat(),
    "checkout_sha": checkout if re.fullmatch(r"[0-9a-f]{40,64}", checkout) else None,
    "build_requested": built == "1",
    "package_sha256": digest(package),
    "extracted_sha256": digest(extracted),
    "installed_sha256": digest(installed),
    "running_executable_sha256": digest(running),
    "pid": int(pid) if pid.isdecimal() else None,
    "launch_kind": kind, "launch_status": status,
    "installed_payload_match": bool(digest(installed) and installed == extracted),
    "failure_count": int(failures), "gui_pass": False,
}
with open(path, "x", encoding="utf-8") as handle:
    json.dump(report, handle, indent=2)
    handle.write("\n")
PY
then
  ok "Package/process evidence: $EVIDENCE_DIR/package-process.json"
else
  fail "Could not write package/process evidence."
fi

printf '\n== Result ==\n'
if [[ "$FAILURES" -gt 0 ]]; then
  printf 'FAILED: %s failure(s), %s warning(s).\n' "$FAILURES" "$WARNINGS"
  exit 1
fi
printf 'PASSED: 0 failure(s), %s warning(s).\n' "$WARNINGS"
exit 0

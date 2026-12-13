#!/usr/bin/env bash
# Zero-dependency macOS/Linux quick probe for Antigravity Desktop ConnectRPC Language Server.
set -euo pipefail

echo "=== Antigravity POSIX ConnectRPC Quick Probe ($(uname -s)) ==="

SERVICE="exa.language_server_pb.LanguageServerService"
METHODS=("GetAllCascadeTrajectories" "Heartbeat" "RetrieveUserQuotaSummary")

test_endpoint() {
  local proto="$1"
  local port="$2"
  local token="$3"
  for method in "${METHODS[@]}"; do
    local url="${proto}://127.0.0.1:${port}/${SERVICE}/${method}"
    local resp
    if resp="$(curl -skf -m 2 -X POST "$url" \
      -H "Content-Type: application/json" \
      -H "Connect-Protocol-Version: 1" \
      -H "x-antigravity-csrf-token: ${token}" \
      -H "x-codeium-csrf-token: ${token}" \
      -d '{}' 2>/dev/null)"; then
      echo "  [OK] ${url} responded!"
      return 0
    fi
  done
  return 1
}

# 1. Antigravity 2.x daemon discovery files (~/.gemini/antigravity/daemon/*.json)
DAEMON_DIR="${LS_DAEMON_DIR:-${HOME}/.gemini/antigravity/daemon}"
if [[ -d "$DAEMON_DIR" ]]; then
  while IFS= read -r file; do
    [[ -f "$file" ]] || continue
    pid="$(sed -n 's/.*"pid"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$file" | head -n1 || true)"
    token="$(sed -n 's/.*"csrfToken"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -n1 || true)"
    http_port="$(sed -n 's/.*"httpPort"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$file" | head -n1 || true)"
    https_port="$(sed -n 's/.*"httpsPort"[[:space:]]*:[[:space:]]*\([0-9][0-9]*\).*/\1/p' "$file" | head -n1 || true)"
    ls_ver="$(sed -n 's/.*"lsVersion"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$file" | head -n1 || true)"

    [[ -n "$token" && -n "$pid" ]] || continue
    if ! kill -0 "$pid" 2>/dev/null; then
      continue
    fi

    echo ""
    echo "Daemon file: $(basename "$file") (PID ${pid}, v${ls_ver:-unknown})"
    if [[ -n "$http_port" ]] && test_endpoint "http" "$http_port" "$token"; then
      exit 0
    fi
    if [[ -n "$https_port" ]] && test_endpoint "https" "$https_port" "$token"; then
      exit 0
    fi
  done < <(ls -1t "${DAEMON_DIR}"/*.json 2>/dev/null || true)
fi

# 2. Fallback: scan ps + lsof/ss for legacy --csrf_token CLI builds
found_any=0
while IFS= read -r line; do
  pid="$(awk '{print $1}' <<<"$line")"
  [[ "$pid" =~ ^[0-9]+$ ]] || continue
  [[ "$line" =~ (language_server|agy|antigravity) ]] || continue
  [[ "$line" =~ (--csrf_token|--extension_server_port|--lsp_port|--server_port|--hub) ]] || continue
  found_any=1

  token="$(sed -nE 's/.*--csrf_token(=|[[:space:]]+)("([^"]+)"|'\''([^'\'']+)'\''|([^[:space:]"'\'']+)).*/\3\4\5/p' <<<"$line" | head -n1 || true)"
  ports=""
  if command -v lsof >/dev/null 2>&1; then
    ports="$(lsof -nP -a -p "$pid" -iTCP -sTCP:LISTEN -F n 2>/dev/null | sed -n 's/^n.*:\([0-9][0-9]*\)$/\1/p' | sort -u || true)"
  elif command -v ss >/dev/null 2>&1; then
    ports="$(ss -tlnp 2>/dev/null | grep "pid=${pid}," | sed -nE 's/.*:([0-9]+)[[:space:]].*/\1/p' | sort -u || true)"
  fi

  echo ""
  echo "Process PID ${pid} | token=$([[ -n "$token" ]] && echo YES || echo NO) | ports=[${ports//$'\n'/, }]"
  [[ -n "$token" && -n "$ports" ]] || continue

  for port in $ports; do
    for proto in https http; do
      if test_endpoint "$proto" "$port" "$token"; then
        exit 0
      fi
    done
  done
done < <(ps -eo pid=,args= 2>/dev/null || true)

if [[ "$found_any" -eq 0 ]]; then
  echo "[FAIL] No running Antigravity Language Server processes or active daemon files found. Is Antigravity Desktop open?" >&2
else
  echo "[FAIL] Candidate processes found, but none responded to ConnectRPC probe." >&2
fi
exit 1

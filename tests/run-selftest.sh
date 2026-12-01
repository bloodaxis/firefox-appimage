#!/usr/bin/env bash
# Runs tests/selftest.js in a headless Firefox with a throwaway profile.
# Usage: tests/run-selftest.sh APPDIR|APPIMAGE [RESULT_JSON]
set -euo pipefail

target=$(realpath "$1")
if [ -d "$target" ]; then
  launcher="$target/AppRun"
else
  launcher="$target"
fi
here=$(dirname "$(realpath "$0")")
work=$(mktemp -d)
result=${2:-$work/result.json}
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/profile"
cat > "$work/profile/user.js" <<'EOF'
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.aboutwelcome.enabled", false);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("browser.dom.window.dump.enabled", true);
user_pref("browser.preonboarding.enabled", false);
user_pref("termsofuse.bypassNotification", true);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("browser.startup.page", 0);
user_pref("datareporting.policy.firstRunURL", "");
user_pref("app.normandy.enabled", false);
user_pref("messaging-system.rsexperimentloader.enabled", false);
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.features", false);
user_pref("browser.newtabpage.activity-stream.asrouter.userprefs.cfr.addons", false);
EOF

rm -f "$result"
BX_SELFTEST_SCRIPT="$here/selftest.js" BX_SELFTEST_OUT="$result" \
  timeout 180 "$launcher" --headless --no-remote --profile "$work/profile" \
  > "$work/firefox.log" 2>&1 || true

if [ ! -s "$result" ]; then
  echo "Self-test produced no result. Firefox output:" >&2
  grep -i -E 'bloodaxis|selftest|error' "$work/firefox.log" | tail -40 >&2 || true
  exit 1
fi

python3 - "$result" <<'EOF'
import json, sys
data = json.load(open(sys.argv[1]))
print(f"Firefox {data['firefox']}: {data['passed']} passed, {data['failed']} failed")
for r in data["results"]:
    mark = "PASS" if r["pass"] else "FAIL"
    detail = f"  ({r['detail']})" if r["detail"] and not r["pass"] else ""
    print(f"  {mark}  {r['name']}{detail}")
sys.exit(1 if data["failed"] else 0)
EOF

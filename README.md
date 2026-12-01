# Firefox AppImage (Bloodaxis)

Private build of Mozilla's official Firefox stable release, packed as an
AppImage with my own customizations added to the install folder. Nothing is
compiled: the build downloads Mozilla's Linux archive, checks it against
Mozilla's SHA512SUMS, adds `appdir/`, runs a headless self-test and packs it.

GitHub Actions checks daily and publishes a release when Firefox has a new
version or this repo changed. The 5 newest releases are kept.

## Customizations

- **Pinned tab guard** (`appdir/bloodaxis/scripts/10-pinned-tab-guard.js`):
  pinned tabs ignore Ctrl+W/Ctrl+F4, middle click, "Close Tab" in the tab
  context menu, the File menu, the all-tabs list and extensions. A blocked
  close shows a short outline pulse on the tab, with no dialog.
  - To close one on purpose: unpin it first, then close it normally.
  - Closing a window or quitting Firefox works normally, without prompts.
- **Tab context menu** (`appdir/bloodaxis/scripts/20-tab-context-menu.js`):
  "Close Tab", "Close Duplicate Tabs" and "Close Multiple Tabs" are hidden;
  "Reopen Closed Tab" stays.
- **No tab tear-off**: dragging a tab out of the tab bar does not open it in
  its own window (`browser.tabs.allowTabDetach` defaults to false in
  `appdir/bloodaxis.cfg`). Dropping a tab onto another Firefox window and
  "Move Tab > Move to New Window" still work.

## How it works

- `appdir/defaults/pref/autoconfig.js` makes Firefox run `appdir/bloodaxis.cfg`
  at startup (privileged autoconfig, sandbox off).
- `bloodaxis.cfg` sets default preferences and loads every
  `bloodaxis/scripts/*.js` (name order) into each browser window. A script runs
  with the window as its global (`gBrowser`, `document`, `TabContextMenu`, ...).
  Wrap each script in an IIFE.
- New customization: add a script there, or a `defaultPref(...)` line in the
  cfg, add a check to `tests/selftest.js`, push.
- Firefox internals change between versions. The self-test runs every build;
  a failing test stops the release, so a broken build is never published.

## Files

| Path | Purpose |
| --- | --- |
| `build.sh` | Download, verify, assemble, self-test, pack (`dist/`) |
| `tests/run-selftest.sh` | Headless self-test of an AppDir or AppImage |
| `tests/selftest.js` | The checks (loaded only when `BX_SELFTEST_SCRIPT` is set) |
| `.github/workflows/build.yml` | Daily/push build and release |
| `local/update-firefox.sh` | Installs the newest release to `~/AppImages/firefox.appimage` (run by hand) |

## Updating

Updates are installed by hand. Either download the newest release from GitHub
and replace `~/AppImages/firefox.appimage`, or run:

```sh
local/update-firefox.sh
```

It downloads the newest release with the `gh` login (the repo is private),
checks SHA256SUMS and replaces the file with an atomic rename (a running
Firefox keeps going; the new one starts on the next launch). The replaced
AppImage is kept in `~/.local/share/firefox-appimage/backup/` (3 newest).

Gear Lever's Firefox entry points to this repo (GithubUpdater), so it never
falls back to the ivan-hc builds. It cannot download from a private repo,
so its update check finds nothing.

Build locally: `./build.sh` (`SKIP_SELFTEST=1` to skip the test,
`FIREFOX_VERSION=x.y` for a specific release).

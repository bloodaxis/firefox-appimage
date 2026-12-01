#!/usr/bin/env bash
# Builds a Firefox stable AppImage from Mozilla's official Linux build plus the
# customizations in appdir/ (pinned tab guard, default preferences, ...).
#
#   ./build.sh                 build the latest stable release
#   FIREFOX_VERSION=161.0 ./build.sh
#   SKIP_SELFTEST=1 ./build.sh
#
# Output: dist/Firefox-<version>-<revision>-x86_64.AppImage (+ .zsync, SHA256SUMS)
set -euo pipefail

here=$(dirname "$(realpath "$0")")
cd "$here"

arch=x86_64
work="$here/work"
dist="$here/dist"
tools="$work/tools"
mkdir -p "$work" "$dist" "$tools"

# Mozilla's own version feed.
version=${FIREFOX_VERSION:-$(curl -fsSL https://product-details.mozilla.org/1.0/firefox_versions.json |
  python3 -c 'import json,sys; print(json.load(sys.stdin)["LATEST_FIREFOX_VERSION"])')}
revision=${BUILD_REVISION:-$(git log -1 --format=%h --abbrev=7 -- appdir tests build.sh .github/workflows/build.yml 2>/dev/null || true)}
revision=${revision:-local}
name="Firefox-$version-$revision-$arch.AppImage"
echo "Firefox $version, build revision $revision"

# Official release archive, checked against Mozilla's SHA512SUMS.
base="https://archive.mozilla.org/pub/firefox/releases/$version"
archive=""
for ext in tar.xz tar.bz2; do
  candidate="firefox-$version.$ext"
  if [ -f "$work/$candidate" ] || curl -fsSL -o "$work/$candidate" "$base/linux-$arch/en-US/$candidate"; then
    archive=$candidate
    break
  fi
done
[ -n "$archive" ] || { echo "No Linux archive found for Firefox $version" >&2; exit 1; }
curl -fsSL -o "$work/SHA512SUMS" "$base/SHA512SUMS"
expected=$(grep " linux-$arch/en-US/$archive\$" "$work/SHA512SUMS" | cut -d' ' -f1)
actual=$(sha512sum "$work/$archive" | cut -d' ' -f1)
[ -n "$expected" ] && [ "$expected" = "$actual" ] || { echo "SHA512 mismatch for $archive" >&2; exit 1; }

# AppDir: Mozilla's files + ours.
appdir="$work/AppDir"
rm -rf "$appdir" "$work/firefox"
tar -xf "$work/$archive" -C "$work"
mv "$work/firefox" "$appdir"
touch "$appdir/is_packaged_app"   # Firefox's own updater stays off; updates come as new AppImages
cp -r "$here/appdir/." "$appdir/"

cat > "$appdir/AppRun" <<'EOF'
#!/bin/sh
HERE="$(cd "${0%/*}" && echo "$PWD")"
export MOZ_LEGACY_PROFILES=1
export MOZ_APP_LAUNCHER="${APPIMAGE}"
export PATH="${HERE}:${PATH}"
exec "${HERE}"/firefox-bin "$@"
EOF
chmod +x "$appdir/AppRun"

cat > "$appdir/firefox.desktop" <<'EOF'
[Desktop Entry]
Version=1.0
Name=Firefox
GenericName=Web Browser
Comment=Browse the World Wide Web
Keywords=Internet;WWW;Browser;Web;Explorer;
Exec=firefox %u
Icon=firefox
Terminal=false
X-MultipleArgs=false
Type=Application
MimeType=text/html;text/xml;application/xhtml+xml;x-scheme-handler/http;x-scheme-handler/https;application/x-xpinstall;application/pdf;application/json;
StartupNotify=true
StartupWMClass=firefox
Categories=Network;WebBrowser;
Actions=new-window;new-private-window;

[Desktop Action new-window]
Name=New Window
Exec=firefox --new-window %u

[Desktop Action new-private-window]
Name=New Private Window
Exec=firefox --private-window %u
EOF
cp "$appdir/browser/chrome/icons/default/default128.png" "$appdir/firefox.png"
cp "$appdir/firefox.png" "$appdir/.DirIcon"

if [ "${SKIP_SELFTEST:-0}" != 1 ]; then
  "$here/tests/run-selftest.sh" "$appdir" "$work/selftest.json"
fi

# Same packer the upstream Firefox AppImages use.
if [ ! -x "$tools/appimagetool" ]; then
  curl -fsSL -o "$tools/appimagetool" \
    https://github.com/pkgforge-dev/appimagetool/releases/latest/download/appimagetool-x86_64-linux
  chmod +x "$tools/appimagetool"
fi
if [ ! -x "$tools/mkdwarfs" ]; then
  curl -fsSL -o "$tools/mkdwarfs" \
    https://github.com/mhx/dwarfs/releases/download/v0.15.6/dwarfs-universal-0.15.6-Linux-x86_64
  chmod +x "$tools/mkdwarfs"
fi

rm -f "$dist"/*
owner=${GITHUB_REPOSITORY_OWNER:-bloodaxis}
repo=${GITHUB_REPOSITORY:-}; repo=${repo#*/}
repo=${repo:-firefox-appimage}
(
  cd "$dist"
  PATH="$tools:$PATH" APPIMAGE_ARCH="$arch" VERSION="$version" \
    "$tools/appimagetool" \
    -u "gh-releases-zsync|$owner|$repo|latest|Firefox-*-$arch.AppImage.zsync" \
    -n "$name" "$appdir"
  sha256sum Firefox-*.AppImage > SHA256SUMS
)
echo "version=$version" > "$dist/build-info"
echo "revision=$revision" >> "$dist/build-info"
ls -l "$dist"

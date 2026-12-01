#!/usr/bin/env bash
# Installs the newest release of the private bloodaxis/firefox-appimage repo
# as ~/AppImages/firefox.appimage, run by hand. Uses the gh login (private repo).
#
# The file is replaced with an atomic rename: a running Firefox keeps using
# the old one, the new one starts on the next launch. The replaced AppImage is
# kept in ~/.local/share/firefox-appimage/backup (the 3 newest).
set -euo pipefail

repo=bloodaxis/firefox-appimage
target="$HOME/AppImages/firefox.appimage"
state="$HOME/.local/share/firefox-appimage"
backup="$state/backup"
mkdir -p "$backup"

tag=$(gh release view --repo "$repo" --json tagName --jq .tagName)
installed=$(cat "$state/installed-tag" 2>/dev/null || true)
if [ "$tag" = "$installed" ] && [ -f "$target" ]; then
  echo "Firefox AppImage $tag is already installed."
  exit 0
fi

tmp=$(mktemp -d "$HOME/AppImages/.firefox-update.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
gh release download "$tag" --repo "$repo" --dir "$tmp" \
  --pattern 'Firefox-*-x86_64.AppImage' --pattern SHA256SUMS
(cd "$tmp" && sha256sum --check --quiet SHA256SUMS)
new=$(ls "$tmp"/Firefox-*-x86_64.AppImage)
chmod 755 "$new"

if [ -f "$target" ]; then
  previous=${installed:-original}
  cp --reflink=auto -p "$target" "$backup/firefox-$previous.appimage"
  ls -1t "$backup"/firefox-*.appimage | tail -n +4 | xargs -r rm -f
fi
mv -f "$new" "$target"
echo "$tag" > "$state/installed-tag"
echo "Installed Firefox AppImage $tag (starts with the next Firefox launch)."

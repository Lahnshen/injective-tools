#!/bin/sh
# Puts the committed code on a server by hand:   deploy/deploy.sh root@host
#
# For the first time, and for a change to install.sh, receive.sh or the service's settings: those never come from GitHub.
# Every other version does, with a push to main (.github/workflows/deploy.yml).
#
# Builds here and uploads only the result (about 4 MB), so the server needs no repo, no build tools and no spare memory
# to build with. install.sh then switches the server over, or back when the new version doesn't answer.
set -eu

host=${1:?usage: deploy/deploy.sh root@host}
cd "$(dirname "$0")/.."

commit=$(git rev-parse --short HEAD)
[ -z "$(git status --porcelain)" ] || echo "Uncommitted changes stay here: the server gets commit $commit."

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
sh deploy/build.sh "$work/release"

# Named by time, then commit: install.sh sorts them.
release=/opt/injective-tools/releases/$(date -u +%Y%m%d-%H%M%S)-$commit
COPYFILE_DISABLE=1 tar --no-xattrs -czf - -C "$work/release" . |
	ssh "$host" "mkdir -p $release && tar -xzf - --no-same-owner -C $release && sh $release/install.sh"

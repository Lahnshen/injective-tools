#!/bin/sh
# Runs on the server, as root, when GitHub delivers a version (.github/workflows/deploy.yml): the release comes in as a
# .tar.gz, its commit as the command. GitHub's key can start this and nothing else (README, "From GitHub").
#
# It takes only the app's files. What runs as root here (install.sh, this file) and the service's settings come from the
# version that is running, which deploy.sh put here by hand. So whoever gets into the repo, or gets hold of its key, can
# change the app but not reach anything else on the server.
set -eu
umask 022

root=/opt/injective-tools
now=$(readlink -e $root/current)

commit=${SSH_ORIGINAL_COMMAND:-}
case $commit in
	'' | *[!0-9a-f]*)
		echo "Send a commit's hash as the command, and the release as the input." >&2
		exit 1
		;;
esac

in=$(mktemp -d $root/incoming.XXXXXX)
trap 'rm -rf "$in"' EXIT
mkdir "$in/release"

# A release has about 4 MB. A bigger one than this is cut off here, and then it can't be unpacked.
head -c 50000000 > "$in/release.tar.gz"

# Plain files and folders only, since a link could lead out of here, and no more than the disk has room for.
if ! tar -tvzf "$in/release.tar.gz" > "$in/list" ||
	! awk '!/^[-d]/ { bad = 1 } { size += $3 } END { exit bad || size > 200000000 }' "$in/list"; then
	echo "This isn't a release." >&2
	exit 1
fi
tar -xzf "$in/release.tar.gz" --no-same-owner --no-same-permissions -C "$in/release" ./server.js ./web

for file in install.sh receive.sh injective-tools.service; do
	cp "$now/$file" "$in/release"
	# GitHub shows a line like this as a warning on the deploy.
	tar -xOzf "$in/release.tar.gz" ./$file | cmp -s - "$now/$file" ||
		echo "::warning::deploy/$file has changed, but the server keeps the old one until you run deploy/deploy.sh by hand."
done

new=$root/releases/$(date -u +%Y%m%d-%H%M%S)-$commit
mv "$in/release" "$new"
sh "$new/install.sh"

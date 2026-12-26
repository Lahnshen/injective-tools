#!/bin/sh
# Runs on the server as root, from a release that deploy.sh or receive.sh put there: switches to it, or back to the one
# before when it doesn't answer.
set -eu

root=/opt/injective-tools

# One at a time: GitHub may deliver a version while another one is put here by hand.
exec 9> $root/lock
flock -w 120 9

new=$(cd "$(dirname "$0")" && pwd)
old=$(readlink -e $root/current || true)

# The Bun this app is tested with (x86-64), checked against the checksum in that release's SHASUMS256.txt.
bun_version=1.3.14
bun_sha256=951ee2aee855f08595aeec6225226a298d3fea83a3dcd6465c09cbccdf7e848f
bun=$root/bun-$bun_version
if [ ! -x $bun ]; then
	tmp=$(mktemp -d)
	curl -fsSL -o "$tmp/bun.zip" https://github.com/oven-sh/bun/releases/download/bun-v$bun_version/bun-linux-x64.zip
	echo "$bun_sha256  $tmp/bun.zip" | sha256sum -c --quiet
	unzip -q "$tmp/bun.zip" -d "$tmp"
	install -m 755 "$tmp/bun-linux-x64/bun" $bun
	rm -rf "$tmp"
fi
ln -sfn $bun "$new/bun"

# Tabs opened before this update still load files of the build they started with: keep those for two weeks.
if [ -n "$old" ]; then
	tar -cf - -C "$old/web/_app/immutable" . | tar -xf - --skip-old-files -C "$new/web/_app/immutable"
	find "$new/web/_app/immutable" -type f -mtime +14 -delete
fi

# Makes a release the one that runs. Succeeds once it answers.
activate() {
	install -m 644 "$1/injective-tools.service" /etc/systemd/system/
	ln -sfn "$1" $root/current.new
	mv -T $root/current.new $root/current
	systemctl daemon-reload
	systemctl enable --quiet injective-tools
	systemctl restart injective-tools
	for _ in $(seq 30); do
		sleep 1
		if curl -fs -m 2 -o /dev/null http://127.0.0.1:8790/api/health; then return 0; fi
	done
	return 1
}

if ! activate "$new"; then
	echo "The new version doesn't answer. Its last log lines:" >&2
	journalctl -u injective-tools -n 30 --no-pager -o cat >&2
	if [ -n "$old" ]; then
		activate "$old" && echo "Went back to $(basename "$old")." >&2
	else
		systemctl disable --now --quiet injective-tools
	fi
	rm -rf "$new"
	exit 1
fi
echo "Running $(basename "$new")."

# Keep this release and the two before it.
ls -d $root/releases/* | sort | head -n -3 | xargs -r rm -rf

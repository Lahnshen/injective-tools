#!/bin/sh
# Builds the committed code into a new folder, ready for a server:   deploy/build.sh <folder>
#
# From a clean copy of the commit: nothing local can get in, such as an .env file with a key or a half-done edit.
set -eu

mkdir "${1:?usage: deploy/build.sh <folder>}"
out=$(cd "$1" && pwd)
cd "$(dirname "$0")/.."

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
git archive HEAD | tar -xf - -C "$work"

(cd "$work/apps/web" && bun install --frozen-lockfile && bun run build && mv build "$out/web")
(cd "$work/apps/api" && bun install --frozen-lockfile --production && bun build src/index.ts --target=bun --outfile="$out/server.js")
cp "$work/deploy/install.sh" "$work/deploy/receive.sh" "$work/deploy/injective-tools.service" "$out"

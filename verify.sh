#!/bin/sh
# Check that the program the Osina server hands out is built from this source.
#
#   ./verify.sh                      # checks https://app.osina.ai
#   ./verify.sh https://other.host  # another Osina server
#
# The script downloads the served program and its version record, rebuilds the
# program from this checkout with the same release time (and the same public
# release key, if the build is signed), and compares the bytes. Needs Node.js
# 22+, pnpm and curl. It changes nothing outside a temporary folder and
# this checkout's node_modules and dist folders.
set -eu

BASE="${1:-https://app.osina.ai}"
BASE="${BASE%/}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT INT TERM

fail() { printf 'verify: %s\n' "$1" >&2; exit 1; }

curl -fsSL "$BASE/cli/version.json" -o "$TMP/version.json" || fail "could not download $BASE/cli/version.json"
curl -fsSL "$BASE/cli/osina.mjs" -o "$TMP/served.mjs" || fail "could not download $BASE/cli/osina.mjs"
curl -fsSL "$BASE/cli/install.sh" -o "$TMP/install.sh" || fail "could not download $BASE/cli/install.sh"

field() { node -e 'const v = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const x = v[process.argv[2]]; process.stdout.write(x == null ? "" : String(x))' "$TMP/version.json" "$1"; }
sha() { node -e 'process.stdout.write(require("crypto").createHash("sha256").update(require("fs").readFileSync(process.argv[1])).digest("hex"))' "$1"; }

VERSION="$(field version)"
BUILD="$(field build)"
RELEASED="$(field released)"
SHA_RECORD="$(field sha256)"
SHA_SERVED="$(sha "$TMP/served.mjs")"
RELEASE_KEY="$(sed -n "s/^RELEASE_KEY='\([A-Za-z0-9+/=]*\)'\$/\1/p" "$TMP/install.sh" | head -n 1)"

echo "Server:        $BASE"
echo "Served:        osina $VERSION, build ${BUILD:-none}, released ${RELEASED:-unknown}"
[ "$SHA_SERVED" = "$SHA_RECORD" ] || fail "the served file does not match the checksum the server reports ($SHA_SERVED vs $SHA_RECORD)"

LOCAL_VERSION="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).version)' "$ROOT/packages/cli/package.json")"
[ "$LOCAL_VERSION" = "$VERSION" ] || fail "this checkout is osina $LOCAL_VERSION, the server has $VERSION: check out the commit that says \"osina $VERSION, build $BUILD\" (git log --grep \"build $BUILD\") and run again"

cd "$ROOT"
pnpm install --frozen-lockfile >/dev/null
pnpm --filter @self/shared build >/dev/null 2>&1
OSINA_CLI_BUNDLE_OUT="$TMP/build" OSINA_CLI_RELEASED="$RELEASED" OSINA_CLI_RELEASE_PUBKEY="$RELEASE_KEY" \
  OSINA_CLI_SIGNING_KEY= OSINA_CLI_SIGNING_KEY_FILE= node packages/cli/scripts/bundle.mjs >/dev/null
LOCAL_BUILD="$(node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).build)' "$TMP/build/meta.json")"
SHA_LOCAL="$(sha "$TMP/build/osina.mjs")"

echo "This checkout: osina $LOCAL_VERSION, build $LOCAL_BUILD"
[ "$LOCAL_BUILD" = "$BUILD" ] || fail "different build: this checkout gives $LOCAL_BUILD, the server has $BUILD; check out the commit that says \"build $BUILD\" (git log --grep \"build $BUILD\") and run again"
[ "$SHA_LOCAL" = "$SHA_SERVED" ] || fail "same build, but the bytes differ ($SHA_LOCAL vs $SHA_SERVED)"
echo "OK: the served program is byte-for-byte the build of this source (sha256 $SHA_SERVED)."

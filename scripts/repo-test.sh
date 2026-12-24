#!/usr/bin/env bash
# Clean-copy test of repo/twolocks: copy to an empty temp folder, npm ci, build, unit tests, contract tests.
set -uo pipefail
SRC="$(pwd)/repo/twolocks"; T="$(mktemp -d)"; cp -r "$SRC" "$T/"; cd "$T/twolocks"
echo "clean copy: $(find . -type f | wc -l) files, node_modules present: $([ -d node_modules ] && echo yes || echo no)"
npm ci --no-audit --no-fund 2>&1 | tail -2
npm run build 2>&1 | tail -1
npm test 2>&1 | grep -E "^ℹ (tests|pass|fail)"
(cd contracts && forge test 2>&1 | grep -E "Suite result|Ran [0-9]+ test suites|FAIL")
cd /; rm -rf "$T"
echo "REPO CLEAN-COPY TEST DONE"

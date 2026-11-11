#!/usr/bin/env bash
# Owner-operated setup for the Version Packages release workflow.
# Owner-operated entrypoint. Keep shell responsible only for locating the checkout;
# typed, offline-tested setup logic validates readiness before any service writes.
set -euo pipefail
root="$(git rev-parse --show-toplevel)"
cd "$root"
exec node scripts/setup-trusted-publishing.ts

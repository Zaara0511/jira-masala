#!/usr/bin/env bash
# Exports the E2E environment from tests/e2e/e2e-env.ts, then runs "$@".
set -euo pipefail
eval "$(npx tsx -e 'import("./tests/e2e/e2e-env.ts").then((m) => { const env = m.e2eEnv ?? m.default?.e2eEnv; for (const [k, v] of Object.entries(env)) console.log(`export ${k}=${JSON.stringify(v)}`); })')"
exec "$@"

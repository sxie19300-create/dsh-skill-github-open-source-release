# Contributing

Small, zero-dependency, single-maintainer project. The rules below keep it reviewable.

## Ground rules

1. **Never commit real credentials, home paths or personal data.** Test fixtures build fake values at
   runtime (`'ghp_' + 'a'.repeat(30)`), never as literals. This repository scans itself in CI, so a
   literal would fail the build — and would be indistinguishable from a real leak.
2. **Zero runtime dependencies.** The scripts use `node:fs/promises` and the global `fetch`. Adding a
   package needs a justification in the pull request.
3. **Keep the CLI importable.** Both scripts guard their entry point with an `import.meta.url` check
   so tests can import them without spawning a process. Do not run side effects at import time.
4. **Errors are contract.** `UsageError` means caller mistake (exit `2`); anything else is a failure
   (exit `1`). Keep that mapping when adding commands.

## Workflow

```bash
npm run check    # node --check on both entry points
npm test         # node --test
npm run verify   # both, what CI runs
node scripts/scan-tree.mjs .
```

## Pull requests

- One logical change per pull request.
- New detection rules need a positive test (something is found) **and** a negative test (the
  documented placeholder stays quiet) — otherwise the scanner either misses secrets or cries wolf.
- New `gh-api.mjs` commands need a pure payload builder that a test can assert on, plus a `--dry-run`
  path so the command can be inspected without a token.
- If you change what the scan does, update `SECURITY.md` in the same pull request.

## Reporting security issues

Please do not open a public issue. See [SECURITY.md](SECURITY.md).

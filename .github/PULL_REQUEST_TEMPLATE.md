## What and why

<!-- One paragraph. If this changes what the scan detects, say which class of data it protects. -->

## Checklist

- [ ] `npm run verify` passes
- [ ] No real credential, home path, or personal identifier was added — fixtures are built at runtime
- [ ] A new detection rule has both a positive test and a placeholder that stays quiet
- [ ] A new `gh-api` command has a pure payload builder, a `--dry-run` path, and a test
- [ ] `SECURITY.md` updated if the scan's scope or the token handling changed

# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.1] — 2026-12-10

### Fixed

- **`watch-ci --sha` was rejected as an unknown option.** The flag was documented in the help text
  and used by the CI watch loop, but `--sha` was missing from the parser's known-option table, so the
  command exited `2` before doing anything. Found by using the published release on a live repository
  — the smoke test in CI never exercised that flag.
- Added a regression test that walks every `--option` printed by the help text and asserts the parser
  accepts it, so a documented flag can no longer be unreachable.

## [1.0.0] — 2026-12-10

First public release. Extracted from a real end-to-end publishing session, including the failures
that shaped the checklist.

### Added

- **`SKILL.md`** — the eight-step procedure: three preflight checks (token scopes, existing repo,
  concurrent writers), licence and ownership review, sanitization of the working tree *and* the full
  history, open-source packaging, an orphan release branch that leaves the development history intact,
  a local rehearsal of every CI step, repo creation over REST, push with sandbox-safe TLS, tag,
  Release, and a CI watch that stays until green.
- **`scripts/scan-tree.mjs`** — sanitization scan for GitHub tokens, provider keys, AWS key ids,
  private-key headers, bearer tokens, assigned secrets, Windows and POSIX home paths, e-mail
  addresses and caller-supplied private names. `--stdin` scans `git log -p --all` output. Placeholders
  and runtime-built test fixtures are allowed, so a repository shipping this scanner passes it.
- **`scripts/gh-api.mjs`** — dependency-free REST helper: `whoami`, `repo-info`, `create-repo`
  (with topics and conservative merge settings), `set-topics`, `create-release`, `patch-release`
  (including commit-SHA replacement), `watch-ci` (prints the failing step and assertion), and
  `verify` (rendered README, tag, Release, badge reachability). `--dry-run` prints payloads.
- **`templates/release-body.md`** — Release body skeleton with a mandatory "Verify" section.

### Design notes

- The token is read from `GH_TOKEN` only: never persisted, never placed in a remote URL, never
  printed. Git authentication goes through `http.extraHeader` so it cannot leak into `.git/config`.
- Both scripts guard their CLI behind an `import.meta.url` check, so they are importable and testable
  without spawning processes — which also avoids the sandbox restriction on piped child stdio.
- The repository runs its own scanner in CI, over the working tree and over every commit. The scanner
  is dogfooded rather than trusted.

### Known limits

- The scan is heuristic: a clean result means nothing matched the rules, not that the tree is
  provably secret-free.
- `gh-api.mjs` implements the operations in the checklist, not the whole GitHub API.

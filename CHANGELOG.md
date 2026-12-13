# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] — 2026-12-14

Version 1.1.0 comes from a real two-day publish: a completed Windows app had to reach an existing
private repository, get CI, a tag and a Release, and its development branch had to be sanitized before
it could be synced. Every item below is a step that cost a retry, a rewrite or a wrong diagnosis in
that run.

### Added

- **`scripts/push.mjs`** — push without `gh`, with the four things that broke by hand: TLS for the
  Windows sandbox (`http.sslBackend=openssl` + Git's ca-bundle), the token in an `http.extraHeader`
  (never in a URL), an exponential-backoff retry classifier for `Could not connect` /
  `unexpected disconnect` / `RPC failed`, and a read-back check that compares the remote ref to the
  local SHA. `--lease` maps to `--force-with-lease`; `--tag`, `--dry-run`, `--cwd`, `--no-probe`.
- **`scripts/sanitize-tree.mjs`** + **`scripts/history-rewrite.mjs`** — reproducible history
  sanitization. Rules are literal `old=new` maps applied by a tree-filter; author/committer e-mail can
  be rewritten with `--author-email`. The rewrite only touches `<base>..<branch>`, so shared scaffold
  commits keep their SHAs, and it refuses to run without `--yes` after a dry run on a scratch worktree
  that scans the sanitized result before anything is rewritten.
- **`scripts/compare-trees.mjs`** — compares two working trees after BOM/CRLF normalization. Raw
  SHA-256 comparison made every file of a curated mirror look different; normalization leaves only the
  files whose content actually differs.
- **`gh-api.mjs branches` and `delete-branch`** — list branches with SHAs and delete typo/stale
  branches, refusing the default/trunk branch, protected branches, and any call without `--yes`.
- Tests for all four scripts (61 total).

### Changed

- **`gh-api.mjs verify` reads the README through REST `/readme`.** The old version fetched
  `raw.githubusercontent.com`, which on a restricted network answered `404` while the repository was
  perfectly fine — a false alarm that cost a debugging detour.
- `verify` now prints `tag@commit` pairs, and each Release's body length plus first line, so a tag
  pointing at the wrong commit or a mojibake body is visible in one command.
- **`scan-tree.mjs` no longer reports assignments from references as secrets.** `apiKey =
  this.apiKeyProvider` was a HIGH finding; the workaround in product code was renaming a local
  variable to satisfy the scanner. Dotted chains, calls and well-known environment prefixes are now
  treated as code, while literal values are still reported.
- **`scan-tree.mjs` judges its allowlist per match, not per line.** A line that documented `<user>` in
  one place used to silence a real home path later on the same line; the regression test now pins the
  strict behavior. A linked worktree's `.git` *file* (which contains an absolute path) is skipped too.
- SKILL.md restructured around the lessons of the run: existing-repository snapshots (§6.5), history
  rewriting with dry-run (§2.1), `push.mjs` as the only push path (§6), CI rehearsal that includes
  `pnpm install --frozen-lockfile` (§5), encoding verification after scripted document edits, and a
  much longer pitfall table.
- README documents the new scripts, the placeholder rule and the mirror workflow.

### Fixed

- `pnpm 12` ignores the `pnpm.onlyBuiltDependencies` field in `package.json`; build approvals live in
  `pnpm-workspace.yaml` as `allowBuilds`. The skill now records the exact CI failure
  (`ERR_PNPM_IGNORED_BUILDS`) and the fix, so the next run does not spend three pushes on it.
- The pitfall table records that copying a directory into an existing same-named directory nests it
  (`assets/assets`), that PowerShell encoding/BOM handling can corrupt UTF-8 documents and even break a
  skill's frontmatter, and that a bare `git ls-remote` without credentials hangs in the GCM browser
  flow and leaves stray processes.

## [1.0.3] — 2026-12-10

### Fixed

- **The release-branch procedure could publish files the whitelist excluded.** `git checkout --orphan
  <branch> <start-point>` first moves the index and working tree to the start point, so the index is
  already populated with that commit's entire tree. Adding a whitelist with `git add <paths>` does not
  unstage the rest, and the following `git commit` publishes the whole index. Reproduced: a base commit
  containing `README.md`, `INTERNAL.md` and `.env`, with only `README.md` whitelisted, committed all
  three. The procedure now clears the index first (`git read-tree --empty`, equivalent to
  `git rm -r --cached .`) and keeps the working tree intact.

### Added

- **`scripts/staged-check.mjs`** — turns the whitelist from a promise into a gate. Compares
  `git diff --cached --name-only` against a `.publish-allow` file (comments, `!` exclusions, `dir/`
  prefixes), fails on staged files outside the whitelist, and also fails on whitelist entries that match
  nothing (a typo would silently under-publish). Tolerates a UTF-8 BOM, which PowerShell's
  `Out-File -Encoding utf8` writes by default.
- 8 tests covering parsing, prefix matching, exclusions, the exact orphan leak, unused entries and
  argument parsing.

## [1.0.2] — 2026-12-10

### Fixed

- **The scanner skipped dotfiles, which is exactly where credentials live.** The walker skipped every
  entry whose name starts with `.` (with `.github` as the only exception), so `.env`, `.env.local`,
  `.npmrc`, `.pypirc`, `.netrc` and `.git-credentials` were never read — while the same secret in a
  `.js` file next to them was reported. The skip now applies to an explicit noise-directory list
  (`.git`, `node_modules`, build outputs, caches, virtualenvs) and never to a file for being hidden.
  Credential-bearing hidden directories (`.aws`, `.ssh`, `.docker`, `.kube`) are scanned as well.
- **Unreadable and oversized entries were skipped silently**, so a permission problem or a large file
  could still yield `clean`. They are now reported as `not-scanned` findings with a non-zero exit.
- Added the `npm-token` rule for `_authToken=` lines, plus `.pem`, `.key`, `.crt` and `.conf` to the
  text extensions so PEM blocks and config files are actually read.

### Changed

- A clean result now prints what it means: "read every scannable file, found no secrets, local paths
  or personal identifiers". The report distinguishes findings from unscanned entries.
- Seven new tests cover dotfiles, `.npmrc` tokens, `.aws/credentials`, `.git` remaining skipped,
  oversized files, binary files staying quiet, and the file-selection predicate.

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

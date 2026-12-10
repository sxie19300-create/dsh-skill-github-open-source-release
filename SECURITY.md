# Security policy

## What this skill touches

It is a local workflow plus two Node.js scripts. There is no server, no daemon, no telemetry, and no
dependency tree.

| Operation | Network | Notes |
| --- | --- | --- |
| `scripts/scan-tree.mjs` | none | Reads local files, or stdin when given `--stdin` |
| `scripts/gh-api.mjs` | `api.github.com` only | Only when a command is invoked, only with your token |

## The token

- Read from `GH_TOKEN` (or `GITHUB_TOKEN`) at call time. It is never written to disk, never cached,
  never placed in a git remote URL, and never printed — including in error messages.
- Git authentication is passed as an `http.extraHeader` for the duration of the process, so the token
  cannot end up in `.git/config` or `.git/credentials`.
- If a token ever reaches a transcript, chat log, or CI output, treat it as compromised: revoke it and
  issue a new one. A token pasted into a chat message is exposed even if nothing else leaked.

## What the scanner does and does not promise

The scan is heuristic and pattern-based. A clean result means *nothing matched the rules*, not
*provably free of secrets*. Use it as a gate before publishing; do not use it as justification for
skipping rotation of a key you know leaked.

Known blind spots: secrets split across string concatenation, secrets encoded or base64'd, credentials
inside binary files (binary extensions are skipped), and private identifiers that were not passed with
`--extra`.

## Filesystem behaviour

- Reads text files up to 2 MiB, skips `.git`, `node_modules`, `dist`, `build`, `.next`, `.cache`,
  `coverage`, and skips dot-directories except `.github`.
- Never writes, moves, or deletes anything. It only reads and reports.
- Exit codes are meaningful for automation: `0` clean, `1` findings, `2` usage error.

## Reporting a vulnerability

Open a private security advisory on this repository. Please do not file a public issue for anything
that could leak credentials or defeat the scan.

# dsh-skill-github-open-source-release

> **Not affiliated with DeepSeek.** This is an independent community skill for DeepSeek Harness (DSH).
> DeepSeek and DeepSeek Harness are names of their respective owners; this project claims no trademark rights over them.

Take a local repository to a public GitHub release — without `gh`, and without accidentally publishing a token, a home directory, or a colleague's name.

[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![tests](https://img.shields.io/badge/tests-36%20passing-brightgreen.svg)](#development)
[![node](https://img.shields.io/badge/node-%3E%3D22-informational.svg)](#requirements)
[![CI](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml/badge.svg)](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml)

A **DSH skill** — an instruction bundle the agent loads on demand — plus two small zero-dependency
scripts. The skill is the checklist; the scripts are the parts that are easy to get wrong by hand.

## Why

Publishing a repository is a sequence of one-way doors. Creating the public repo, pushing, tagging,
cutting a Release and watching CI each cost more to undo than to prepare for. The failure modes are
boring and expensive: a PAT pasted into a remote URL, a `C:\Users\<name>\…` left in a spec file, a README
that promises a feature the source does not have, a `reset --hard` that wipes a parallel session's
work, or a tag that points at a commit CI never passed.

This skill turns that sequence into an explicit order — audit, sanitize, rehearse, then push — and
gives you the two operations you cannot do with `git` alone: calling the GitHub REST API, and
proving the working tree is clean of secrets and personal data.

## What is in the box

| Path | Purpose |
| --- | --- |
| `SKILL.md` | The eight-step procedure the agent follows, with the hard-won pitfalls |
| `scripts/scan-tree.mjs` | Sanitization scan: secrets, home paths, personal e-mail, private provider names |
| `scripts/staged-check.mjs` | Verifies a release branch's staged list against a publishing whitelist, so an orphan branch cannot leak files staged by its start point |
| `scripts/gh-api.mjs` | REST helper: create repo, set topics, create/patch a Release, watch CI, verify |
| `templates/release-body.md` | Release body skeleton with `{{placeholders}}` |

## Install

DSH discovers skills from `$DSH_HOME/skills` (`~/.dsh` by default). Copy or link this directory there:

```bash
git clone https://github.com/sxie19300-create/dsh-skill-github-open-source-release.git \
  ~/.dsh/skills/github-open-source-release
```

Or, to keep the checkout elsewhere:

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.dsh\skills\github-open-source-release" `
  -Target "D:\path\to\checkout"
```

The directory name decides nothing — the frontmatter `name:` in `SKILL.md` does. Keep the folder name
matching it (`github-open-source-release`) so the script paths in the instructions resolve.

Then ask the agent for an open-source release and it loads the skill, or load it explicitly.

## Requirements

- Node.js ≥ 22 (the scripts use the global `fetch`; there are no dependencies)
- A GitHub token with `repo` and `workflow` scopes — `workflow` is required to push `.github/workflows/`
- `git`

## Usage

Set the token in the environment. It is read from `GH_TOKEN` only, never written to disk, never
embedded in a remote URL, and never printed.

```bash
export GH_TOKEN=...          # bash
$env:GH_TOKEN = '...'        # PowerShell

node scripts/gh-api.mjs whoami
node scripts/gh-api.mjs repo-info --repo owner/name
node scripts/gh-api.mjs create-repo --name my-tool --description "one line" --topics dsh,cli
node scripts/gh-api.mjs create-release --repo owner/name --tag v1.0.0 --body-file body.md
node scripts/gh-api.mjs watch-ci --repo owner/name --sha 1234abc
node scripts/gh-api.mjs verify --repo owner/name --badges https://img.shields.io/...
```

Sanitization, including the whole history:

```bash
node scripts/scan-tree.mjs .
git log -p --all | node scripts/scan-tree.mjs --stdin
node scripts/scan-tree.mjs . --extra "internal-provider-name"
```

Staged-list gate, before committing a release branch:

```bash
git diff --cached --name-only > staged.txt
node scripts/staged-check.mjs --staged staged.txt --allow .publish-allow
```

`git checkout --orphan <branch> <start-point>` leaves the index populated with the start point's tree,
so every file of the base commit is already staged. Adding a whitelist does not unstage the rest, and
the next commit publishes everything. Clear the index first (`git read-tree --empty`), then let
`staged-check` prove the staged list matches the whitelist exactly — extras and typo'd entries both
fail the run.

Exit codes: `0` clean, `1` findings, `2` usage error.

`create-repo` and `create-release` accept `--dry-run` to print the JSON payload without calling the API.

## What the scan looks for

| Class | Examples |
| --- | --- |
| Credentials | GitHub tokens, `github_pat_…`, provider-style `sk-…` keys, AWS key ids, private key headers, bearer tokens, `password: …` assignments |
| Local identity | `C:\\Users\\<name>\\…`, `/home/<name>/…`, Windows workspace paths |
| Credential homes | `.env`, `.env.*`, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`, `.aws/credentials`, `.ssh/*` |
| Personal data | e-mail addresses, except `users.noreply.github.com` and `example.com` |
| Private names | anything passed with `--extra` |

Documented placeholders (`<DSH_HOME>`, `<repo>`, `C:/Users/<user>`, `127.0.0.1`) are allowed, and test
fixtures built at runtime (`'ghp_' + 'a'.repeat(30)`) do not trip the rules. That matters: a repository
that ships this scanner should stay clean under its own scan, and the CI job enforces exactly that.

Anything the scanner could not read — an unreadable file, an unreadable directory, or a file over the
2 MiB cap — is reported as a `not-scanned` finding with a non-zero exit. A `clean` result means
*read everything and found nothing*, not *did not look*. Dotfiles are in scope: `.env`, `.npmrc`,
`.pypirc` and `.git-credentials` are usually where the leak actually is.

## Development

```bash
npm run check    # node --check on both scripts
npm test         # node --test, 21 tests, no network
npm run verify   # both
```

The tests import the scripts as modules; both entry points guard their CLI with an
`import.meta.url` check, so nothing runs on import and no test needs to spawn a process.

## Limits

- The scanner is heuristic. A clean run means "nothing matched the rules", not "provably no secrets".
  Treat it as a gate before publishing, not as a reason to skip rotation of a leaked key.
- `gh-api.mjs` covers the operations in the checklist, not the whole GitHub API.
- The procedure assumes a git repository; it does not create one.

## License

MIT — see [LICENSE](LICENSE).

## 中文摘要

DSH 技能 `github-open-source-release`：把一个本地仓库发布成 GitHub 公开开源项目的**有序清单**——
先做许可与权属审查，再做全工作区与全历史的脱敏扫描，然后本地预演 CI，最后才建仓、推送、打 tag、
发 Release、盯 CI 到绿。

两个零依赖脚本解决手工最容易出错的环节：`scan-tree.mjs` 扫密钥/本机路径/个人邮箱/私有 provider 名
（支持 `--stdin` 扫 `git log -p`）；`gh-api.mjs` 免 `gh` 调用 REST，完成建仓、设 topics、建与改
Release、盯 CI、发布后核验。token 只从 `GH_TOKEN` 读取，不落盘、不回显、不进 remote URL。

安装：把本目录放到 `~/.dsh/skills/github-open-source-release`（clone 或目录联接均可），DSH 会自动发现。
`SKILL.md` 里写了八步流程和七个真实踩过的坑（`reset --hard` 误伤并发会话、`git add -A` 卷进别人改动、
沙箱内需 `--test-isolation=none`、沙箱内 TLS 需 openssl 后端、token 进 URL、README 先于代码、产物漂移）。

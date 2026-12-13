# dsh-skill-github-open-source-release

> **Not affiliated with DeepSeek.** This is an independent community skill for DeepSeek Harness (DSH).
> DeepSeek and DeepSeek Harness are names of their respective owners; this project claims no trademark rights over them.

Take a local repository to a GitHub release — without `gh`, and without accidentally publishing a token, a home directory, or a colleague's name.

[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![tests](https://img.shields.io/badge/tests-61%20passing-brightgreen.svg)](#development)
[![node](https://img.shields.io/badge/node-%3E%3D22-informational.svg)](#requirements)
[![CI](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml/badge.svg)](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml)

A **DSH skill** — an instruction bundle the agent loads on demand — plus seven small zero-dependency
scripts. The skill is the checklist; the scripts are the parts that are easy to get wrong by hand.

## Why

Publishing a repository is a sequence of one-way doors. Creating the public repo, pushing, tagging,
cutting a Release and watching CI each cost more to undo than to prepare for. The failure modes are
boring and expensive: a PAT pasted into a remote URL, a `C:\Users\<name>\…` left in a spec file, a README
that promises a feature the source does not have, a `reset --hard` that wipes a parallel session's
work, or a tag that points at a commit CI never passed.

This skill turns that sequence into an explicit order — audit, sanitize, rehearse, then push — and
gives you the operations you cannot do with `git` alone: calling the GitHub REST API, proving the tree
is clean of secrets, rewriting history reproducibly, comparing a development tree with a curated
mirror, and pushing through a network that keeps resetting the connection.

## What is in the box

| Path | Purpose |
| --- | --- |
| `SKILL.md` | The eight-step procedure the agent follows, with the hard-won pitfalls |
| `scripts/scan-tree.mjs` | Sanitization scan: secrets, home paths, personal e-mail, private provider names |
| `scripts/staged-check.mjs` | Verifies a release branch's staged list against a publishing whitelist, so an orphan branch cannot leak files staged by its start point |
| `scripts/sanitize-tree.mjs` | Applies literal maps to every text file of a tree; also the tree-filter used by the history rewrite |
| `scripts/history-rewrite.mjs` | Rewrites only `<base>..<branch>` after validating the rules on a scratch worktree; optional author-e-mail mapping |
| `scripts/compare-trees.mjs` | Compares two working trees after EOL/BOM normalization (the mirror case) |
| `scripts/push.mjs` | Pushes with TLS config, token header, connectivity probe, exponential-backoff retry and a remote-ref read-back check |
| `scripts/gh-api.mjs` | REST helper: create repo, set topics, create/patch a Release, list/delete branches, watch CI, verify |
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
node scripts/gh-api.mjs branches --repo owner/name
node scripts/gh-api.mjs delete-branch --repo owner/name --branch phase- --yes
node scripts/gh-api.mjs create-repo --name my-tool --description "one line" --topics dsh,cli
node scripts/gh-api.mjs create-release --repo owner/name --tag v1.0.0 --body-file body.md
node scripts/gh-api.mjs watch-ci --repo owner/name --sha 1234abc
node scripts/gh-api.mjs verify --repo owner/name --badges https://img.shields.io/...
```

Push (TLS for the sandbox, token in a header, retries for reset connections, read-back verification):

```bash
node scripts/push.mjs --repo owner/name --ref main:main
node scripts/push.mjs --repo owner/name --ref phase-0:phase-0 --lease phase-0=<old-remote-sha>
node scripts/push.mjs --repo owner/name --tag v1.0.0
node scripts/push.mjs --repo owner/name --ref main:main --dry-run
```

Sanitization, including the whole history:

```bash
node scripts/scan-tree.mjs .
git log -p --all | node scripts/scan-tree.mjs --stdin
node scripts/scan-tree.mjs . --extra "internal-provider-name"
```

History rewrite (only `<base>..<branch>`, validated on a scratch worktree first):

```bash
cat > rules.json <<'JSON'
{ "maps": [["C:\\\\Users\\\\me", "C:\\\\Users\\\\<user>"], ["D:\\\\work\\\\repo", "<repo>"]] }
JSON
node scripts/history-rewrite.mjs --repo . --base <shared-sha> --branch phase-0 --rules rules.json
node scripts/history-rewrite.mjs --repo . --base <shared-sha> --branch phase-0 --rules rules.json \
  --author-email "old@example.com=<user>@users.noreply.github.com" --yes
```

Placeholders must be the ones the scanner allows (`<repo>`, `<workspace>`, `<user>`); swapping one
plain account name for another still matches the home-path rule, which is exactly the mistake the dry
run is there to catch.

Mirror reconciliation before pushing an existing repository:

```bash
node scripts/compare-trees.mjs <dev-tree> <mirror> --exclude node_modules,dist,local-data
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

Exit codes: `0` clean, `1` findings/failure, `2` usage error.

`create-repo` and `create-release` accept `--dry-run` to print the JSON payload without calling the API;
`push.mjs` accepts `--dry-run` to print the git command and environment keys without pushing.

## What the scan looks for

| Class | Examples |
| --- | --- |
| Credentials | GitHub tokens, `github_pat_…`, provider-style `sk-…` keys, AWS key ids, private key headers, bearer tokens, `password: …` assignments |
| Local identity | `C:\\Users\\<name>\\…`, `/home/<name>/…`, Windows workspace paths |
| Credential homes | `.env`, `.env.*`, `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials`, `.aws/credentials`, `.ssh/*` |
| Personal data | e-mail addresses, except `users.noreply.github.com` and `example.com` |
| Private names | anything passed with `--extra` |

Documented placeholders (`<DSH_HOME>`, `<repo>`, `<workspace>`, `C:/Users/<user>`, `127.0.0.1`) are
allowed, and test fixtures built at runtime (`'ghp_' + 'a'.repeat(30)`) do not trip the rules. That
matters: a repository that ships this scanner should stay clean under its own scan, and the CI job
enforces exactly that.

An assignment whose value is a reference rather than a literal (`apiKey = this.apiKeyProvider`) is not
reported: the rule is for leaked literals, and flagging variable names once forced a rename in product
source to satisfy the scanner.

Anything the scanner could not read — an unreadable file, an unreadable directory, or a file over the
2 MiB cap — is reported as a `not-scanned` finding with a non-zero exit. A `clean` result means
*read everything and found nothing*, not *did not look*. Dotfiles are in scope: `.env`, `.npmrc`,
`.pypirc` and `.git-credentials` are usually where the leak actually is.

## Development

```bash
npm run check    # node --check on every script
npm test         # node --test, 61 tests, no network
npm run verify   # both
```

The tests import the scripts as modules; every entry point guards its CLI with an
`import.meta.url` check, so nothing runs on import and no test needs to spawn a process.

## Limits

- The scanner is heuristic. A clean run means "nothing matched the rules", not "provably no secrets".
  Treat it as a gate before publishing, not as a reason to skip rotation of a leaked key.
- `history-rewrite.mjs` is a thin, auditable wrapper around `git filter-branch`; it rewrites only the
  range you name and keeps `refs/original/*`, but it does rewrite commit SHAs — only run it with the
  user's explicit consent, and push with `--force-with-lease`, never blind `--force`.
- `gh-api.mjs` covers the operations in the checklist, not the whole GitHub API.
- The procedure assumes a git repository; it does not create one.

## License

MIT — see [LICENSE](LICENSE).

## 中文摘要

DSH 技能 `github-open-source-release`：把一个本地仓库发布成 GitHub 项目（新开源项目，或已有仓库的快照更新）的**有序清单**——
先做许可与权属审查，再做全工作区与全历史的脱敏扫描，然后本地预演 CI（含 frozen-lockfile 安装），最后才建仓/推送/打 tag/发 Release/盯 CI 到绿。

七个零依赖脚本覆盖手工最容易出错的环节：`scan-tree.mjs` 扫密钥/本机路径/个人邮箱/私有 provider 名；
`staged-check.mjs` 卡住发布分支的暂存白名单；`sanitize-tree.mjs` + `history-rewrite.mjs` 在 dry-run 验证规则后只重写
`<base>..<branch>` 做历史脱敏；`compare-trees.mjs` 归一化行尾后对比开发树与整理镜像；`push.mjs` 带 TLS、token 头、
连通性探测、指数退避与远端正向校验地推送；`gh-api.mjs` 免 gh 调用 REST。token 只从 `GH_TOKEN` 读取，不落盘、不回显、不进 remote URL。

安装：把本目录放到 `~/.dsh/skills/github-open-source-release`（clone 或目录联接均可），DSH 会自动发现。
`SKILL.md` 里写了完整流程与真实踩过的坑（历史重写占位符必须通过扫描器、pnpm 12 的 `allowBuilds`、
`raw.githubusercontent.com` 假 404、裸 `ls-remote` 触发 GCM 挂起、镜像复制产生嵌套目录、PowerShell 改 UTF-8 文档导致乱码与 BOM 等）。

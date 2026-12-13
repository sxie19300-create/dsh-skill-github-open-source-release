# dsh-skill-github-open-source-release

> **Not affiliated with DeepSeek.** This is an independent community skill for DeepSeek Harness (DSH).
> DeepSeek and DeepSeek Harness are names of their respective owners; this project claims no trademark rights over them.

Take a local repository to a GitHub release 閳?without `gh`, and without accidentally publishing a token, a home directory, or a colleague's name.

[![license](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![tests](https://img.shields.io/badge/tests-61%20passing-brightgreen.svg)](#development)
[![node](https://img.shields.io/badge/node-%3E%3D22-informational.svg)](#requirements)
[![CI](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml/badge.svg)](https://github.com/sxie19300-create/dsh-skill-github-open-source-release/actions/workflows/ci.yml)

A **DSH skill** 閳?an instruction bundle the agent loads on demand 閳?plus seven small zero-dependency
scripts. The skill is the checklist; the scripts are the parts that are easy to get wrong by hand.

## Why

Publishing a repository is a sequence of one-way doors. Creating the public repo, pushing, tagging,
cutting a Release and watching CI each cost more to undo than to prepare for. The failure modes are
boring and expensive: a PAT pasted into a remote URL, a `C:\Users\<name>\閳ヮ泦 left in a spec file, a README
that promises a feature the source does not have, a `reset --hard` that wipes a parallel session's
work, or a tag that points at a commit CI never passed.

This skill turns that sequence into an explicit order 閳?audit, sanitize, rehearse, then push 閳?and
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

The directory name decides nothing 閳?the frontmatter `name:` in `SKILL.md` does. Keep the folder name
matching it (`github-open-source-release`) so the script paths in the instructions resolve.

## Requirements

- Node.js 閳?22 (the scripts use the global `fetch`; there are no dependencies)
- A GitHub token with `repo` and `workflow` scopes 閳?`workflow` is required to push `.github/workflows/`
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
{ "maps": [["C:\\Users\\me", "C:\\Users\\<user>"], ["D:\\work\\repo", "<repo>"]] }
JSON
node scripts/history-rewrite.mjs --repo . --base <shared-sha> --branch phase-0 --rules rules.json
node scripts/history-rewrite.mjs --repo . --base <shared-sha> --branch phase-0 --rules rules.json \
  --author-email "me@example.com=<user>@users.noreply.github.com" --yes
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
`staged-check` prove the staged list matches the whitelist exactly 閳?extras and typo'd entries both
fail the run.

Exit codes: `0` clean, `1` findings/failure, `2` usage error.

`create-repo` and `create-release` accept `--dry-run` to print the JSON payload without calling the API;
`push.mjs` accepts `--dry-run` to print the git command and environment keys without pushing.

## What the scan looks for

| Class | Examples |
| --- | --- |
| Credentials | GitHub tokens, `github_pat_閳ヮ泦, provider-style `sk-閳ヮ泦 keys, AWS key ids, private key headers, bearer tokens, `password: 閳ヮ泦 assignments |
| Local identity | `C:\\Users\\<name>\\閳ヮ泦, `/home/<name>/閳ヮ泦, Windows workspace paths |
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

Anything the scanner could not read 閳?an unreadable file, an unreadable directory, or a file over the
2 MiB cap 閳?is reported as a `not-scanned` finding with a non-zero exit. A `clean` result means
*read everything and found nothing*, not *did not look*. Dotfiles are in scope: `.env`, `.npmrc`,
`.pypirc` and `.git-credentials` are usually where the leak actually is.

## Development

```bash
npm run check    # node --check on every script
npm test         # node --test, 58 tests, no network
npm run verify   # both
```

The tests import the scripts as modules; every entry point guards its CLI with an
`import.meta.url` check, so nothing runs on import and no test needs to spawn a process.

## Limits

- The scanner is heuristic. A clean run means "nothing matched the rules", not "provably no secrets".
  Treat it as a gate before publishing, not as a reason to skip rotation of a leaked key.
- `history-rewrite.mjs` is a thin, auditable wrapper around `git filter-branch`; it rewrites only the
  range you name and keeps `refs/original/*`, but it does rewrite commit SHAs 閳?only run it with the
  user's explicit consent, and push with `--force-with-lease`, never blind `--force`.
- `gh-api.mjs` covers the operations in the checklist, not the whole GitHub API.
- The procedure assumes a git repository; it does not create one.

## License

MIT 閳?see [LICENSE](LICENSE).

## 娑擃厽鏋冮幗妯款洣

DSH 閹垛偓閼?`github-open-source-release`閿涙碍濡告稉鈧稉顏呮拱閸﹂绮ㄦ惔鎾冲絺鐢啯鍨?GitHub 妞ゅ湱娲伴敍鍫熸煀瀵偓濠ф劙銆嶉惄顕嗙礉閹存牕鍑￠張澶夌波鎼存挾娈戣箛顐ゅ弾閺囧瓨鏌婇敍澶屾畱**閺堝绨〒鍛礋**閳ユ柡鈧?閸忓牆浠涚拋绋垮讲娑撳孩娼堢仦鐐差吀閺屻儻绱濋崘宥呬粵閸忋劌浼愭担婊冨隘娑撳骸鍙忛崢鍡楀蕉閻ㄥ嫯鍔氶弫蹇斿閹诲骏绱濋悞璺烘倵閺堫剙婀存０鍕川 CI閿涘牆鎯?frozen-lockfile 鐎瑰顥婇敍澶涚礉閺堚偓閸氬孩澧犲杞扮波/閹恒劑鈧?閹?tag/閸?Release/閻?CI 閸掓壆璞㈤妴?
娑撳啩閲滈梿鏈电贩鐠ф牞鍓奸張顒冾洬閻╂牗澧滃銉︽付鐎硅妲楅崙娲晩閻ㄥ嫮骞嗛懞鍌︾窗`scan-tree.mjs` 閹殿偄鐦戦柦?閺堫剚婧€鐠侯垰绶?娑擃亙姹夐柇顔绢唸/缁変焦婀?provider 閸氬稄绱?`staged-check.mjs` 閸椻€茬秶閸欐垵绔烽崚鍡樻暜閻ㄥ嫭娈忕€涙娅ч崥宥呭礋閿涙矖sanitize-tree.mjs` + `history-rewrite.mjs` 閸?dry-run 妤犲矁鐦夌憴鍕灟閸氬骸褰ч柌宥呭晸
`<base>..<branch>` 閸嬫艾宸婚崣鑼跺姎閺佸骏绱盽compare-trees.mjs` 瑜版帊绔撮崠鏍攽鐏忔儳鎮楃€佃鐦鈧崣鎴炵埐娑撳孩鏆ｉ悶鍡涙殔閸嶅骏绱盽push.mjs` 鐢?TLS閵嗕辜oken 婢舵番鈧?鏉╃偤鈧碍鈧勫赴濞村鈧焦瀵氶弫浼粹偓鈧柆澶哥瑢鏉╂粎顏锝呮倻閺嶏繝鐛欓崷鐗堝腹闁緤绱盽gh-api.mjs` 閸?gh 鐠嬪啰鏁?REST閵嗗€€oken 閸欘亙绮?`GH_TOKEN` 鐠囪褰囬敍灞肩瑝閽€鐣屾磸閵嗕椒绗夐崶鐐存▔閵嗕椒绗夋潻?remote URL閵?
鐎瑰顥婇敍姘Ω閺堫剛娲拌ぐ鏇熸杹閸?`~/.dsh/skills/github-open-source-release`閿涘潏lone 閹存牜娲拌ぐ鏇′粓閹恒儱娼庨崣顖ょ礆閿涘瓕SH 娴兼俺鍤滈崝銊ュ絺閻滆埇鈧?`SKILL.md` 闁插苯鍟撴禍鍡楃暚閺佸瓨绁︾粙瀣╃瑢閻喎鐤勯煪鈺勭箖閻ㄥ嫬娼欓敍鍫濆坊閸欐煡鍣搁崘娆忓窗娴ｅ秶顑佽箛鍛淬€忛柅姘崇箖閹殿偅寮块崳銊ｂ偓涔竛pm 12 閻?`allowBuilds`閵?`raw.githubusercontent.com` 閸?404閵嗕浇锛?`ls-remote` 鐟欙箑褰?GCM 閹稿倽鎹ｉ妴渚€鏆呴崓蹇擃槻閸掓湹楠囬悽鐔风サ婵傛娲拌ぐ鏇犵搼閿涘鈧?

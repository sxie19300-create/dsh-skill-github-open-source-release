---
name: github-open-source-release
description: Use when a local git repository must be published to GitHub as a new public open-source project without the gh CLI — covering the license/ownership check, secret and local-path sanitization across the whole history, open-source packaging (LICENSE, README badges, CHANGELOG, SECURITY, CONTRIBUTING, issue forms, CI), a clean single-commit release branch, a local rehearsal of the CI steps, creating the repo over the REST API, pushing with TLS configured for the sandbox, tagging vX.Y.Z, publishing a Release with a written body, and watching CI to green. Triggers - "开源发布", "发布到 GitHub", "推到 GitHub", "建仓库", "publish to GitHub", "create a release", "open source this repo".
whenToUse: 用户要求把一个本地仓库作为公开开源项目发布到 GitHub，或要求补齐全套开源物料后再推送时；不适用于已有远端仓库的日常提交、私有仓库、或仅需修改 CI 配置。
---

# GitHub 开源发布

把一个本地 git 仓库发布成 GitHub 公开开源项目。**顺序不可颠倒**：先审校与脱敏，再本地预演，最后才推送。推送前任何一步失败都可以零成本回退；推送后回退要动 tag 和 Release。

本技能自带脚本，路径相对本技能目录：

| 脚本 | 作用 |
| --- | --- |
| `scripts/scan-tree.mjs` | 扫密钥、本机路径、个人邮箱、私有 provider 名；支持 `--stdin` 扫 `git log -p` |
| `scripts/staged-check.mjs` | 核对发布分支的暂存清单是否与白名单完全一致，防止白名单外文件被一起提交 |
| `scripts/gh-api.mjs` | 免 gh 的 REST 助手：建仓/设 topics/建 Release/改 Release/盯 CI/发布后核验 |
| `templates/release-body.md` | Release 正文骨架，替换 `{{...}}` 后 `--body-file` 喂给 `create-release` |

需要 `GH_TOKEN`（scope 含 `repo` + `workflow`）；token 只从环境变量读，不落盘、不回显、不进 remote URL。

## 0. 先确认三件事

| 检查 | 做法 | 不满足时 |
| --- | --- | --- |
| 凭据 | `node scripts/gh-api.mjs whoami`；scope 必须含 `repo` + `workflow`（没有 `workflow` 推不了 `.github/workflows/`） | 向用户要 PAT，不要在聊天里回显 |
| 仓库是否已存在 | `node scripts/gh-api.mjs repo-info --repo owner/name`；404 才需要建仓 | 已存在则先问用户是新建 Release 还是推送已有仓库 |
| 并发写入 | 看仓库近几分钟的 `mtime` 与 `.dsh/sessions` 活动 | 有别的会话在改，先停它，否则 `git add -A` 会卷进别人的未提交改动 |

## 1. 法律与权属审查（出结论，不靠感觉）

1. **宿主许可**：宿主本身是 MIT 则第三方插件风险极低；查 `GET /repos/{owner}/{repo}` 的 `license.spdx_id`。
2. **依赖许可**：逐个读 `node_modules/<dep>/package.json` 的 `license`；MIT/Apache-2.0/BSD 与 MIT 发布兼容，GPL/AGPL 需警惕。只作为 npm 依赖引用（不把代码内联进产物）时无需 NOTICE。
3. **代码相似度**：抽 `src/**` 中长度 ≥40 与 ≥80 字符的行，与宿主源码做哈希交集；重合率 0% 说明无搬运，非 0 也不必然侵权（MIT 允许），但要在发布说明里保留原版权声明。
4. **商标**：用 `dsh-` 前缀、写明"for X"属指明兼容对象的合理使用；README 顶部加一行"Not affiliated with X"免责声明，不使用官方 logo。
5. **AI 生成代码的权属**：可开源，但不排除职务作品归雇主，这点只能由用户确认。

## 2. 脱敏（工作区 + 全历史）

```bash
node scripts/scan-tree.mjs <repo>
git log -p --all | node scripts/scan-tree.mjs --stdin
node scripts/scan-tree.mjs <repo> --extra "my-provider-name,other-private-name"
```

命中必须处理：真实密钥、`C:\Users\<name>` / `/home/<name>` 本机路径、私人 provider/model 名、个人邮箱、个人 profile 拷贝。处置方式：密钥作废重发；路径与 provider 名替换为占位符（`<DSH_HOME>`、`<repo>`、`<custom-provider>`）。

扫描范围包括 dotfile 与凭据目录（`.env*`、`.npmrc`、`.pypirc`、`.git-credentials`、`.aws`、`.ssh`）；读不到或超过 2 MiB 的条目会作为 `not-scanned` 报出来并让退出码非 0。所以 `clean` 的含义是"读完了、没发现"，不是"没看"——它也不能替代对被泄露密钥的轮换。

测试夹具要**在运行时拼出来**（如 `'ghp_' + 'a'.repeat(30)`），不要写完整字面量，否则扫描器每次都报、也容易被真实密钥扫描器误伤。

**用户不接受重写历史时**：保留 `master` 完整开发历史，另建干净的单提交 `public` 分支用于发布（见 §4），历史里的旧路径就不会出现在默认分支上。

## 3. 开源物料（对照高 star 项目的形态，只学形式）

必备：`LICENSE`（MIT 全文，`package.json` 的 `license` 与之一致）、`package.json`（description/author/license/repository/homepage/bugs/keywords/engines/files）、README（一句话定位 + 4 枚徽章 + 安装 + 配置表 + 用法 + 状态 + 文档索引 + License）、`.gitignore`、CI（typecheck → build → 产物新鲜度 → test）。

加分：`CHANGELOG.md`（Keep a Changelog）、`SECURITY.md`、`CONTRIBUTING.md`、`.github/ISSUE_TEMPLATE/bug_report.yml`、`.github/PULL_REQUEST_TEMPLATE.md`、`.editorconfig`、`.nvmrc`。

个人项目不要做：CODE_OF_CONDUCT、CODEOWNERS、GOVERNANCE、`dependabot` 全家桶。

**README 与代码必须一致**：文档声称"已实现/已接线"的功能，要在源码里搜得到对应 import 与命令注册；否则改文档，不要改说法去糊。

## 4. 干净发布分支（不碰 master）

```powershell
# 1) 建孤儿分支。注意：带起点时 git 会先把索引与工作区切到该提交，
#    所以基线提交里的**所有文件都已经在索引里待提交**。
git checkout --orphan public <可发布的基线提交>

# 2) 清空索引、保留工作区（漏掉这步 = 白名单形同虚设）
git read-tree --empty            # 等价写法：git rm -r --cached .

# 3) 只加白名单里的路径（绝不 git add -A / git commit -a）
git add README.md LICENSE .github scripts tests package.json

# 4) 核对暂存清单必须与白名单完全一致，不一致就拒绝提交
git diff --cached --name-only > staged.txt
node scripts/staged-check.mjs --staged staged.txt --allow .publish-allow

git commit -m "chore: prepare public release"
```

`.publish-allow` 是允许公开的路径清单（`#` 注释、`!` 排除、结尾 `/` 表示整个目录）：

```
README.md
LICENSE
package.json
.github/
scripts/
tests/
!docs/internal.md
```

**为什么必须先 `git read-tree --empty`**：`git checkout --orphan <branch> <start-point>` 的语义是"先切到起点提交、再切到未出生分支"，索引里因此装满了起点的全部文件。此时 `git add <白名单>` 只做加法、不会取消其余文件的暂存，紧接着的 `git commit` 会把**整个索引**提交出去——白名单之外的内部文件、`.env`、草稿全部随之上线。`staged-check` 把这条纪律变成可执行的门禁：暂存清单里出现白名单之外的路径就直接判失败。

清空索引后那些文件在工作区仍是未跟踪状态，属于正常现象；提交完成后按需删除或加入 `.gitignore`。

不允许在共享工作区执行 `git reset --hard`：会连带回滚其他会话未提交的改动。需要干净副本时用：

```powershell
git worktree add --detach <tmp> public
cmd /c mklink /J "<tmp>\node_modules" "<repo>\node_modules"
```

（`git clone` 在沙箱里会因 `sh.exe` 无法建管道而失败，用 worktree。）

## 5. 推送前本地预演 CI

严格按 workflow 的步骤跑一遍，任何一步红就停下：

```powershell
pnpm install --frozen-lockfile
pnpm run check      # 或 tsc -p tsconfig.json --noEmit && tsc -p tsconfig.test.json --noEmit
pnpm run build
git status --porcelain -- lib   # 产物入库时必须为空，否则补提交
node --test --test-isolation=none   # 沙箱内必须加该参数，否则 spawn EPERM
```

再查文档内链（相对链接全部 `Test-Path` 为真）与 `npm pack --dry-run` 的文件清单（`--cache <工作区内路径>` 可绕过沙箱缓存限制）。

## 6. 建仓 → 推送 → 打 tag → 发 Release

```bash
node scripts/gh-api.mjs create-repo --name <repo> --description "<一句话>" --topics dsh,dsh-plugin
```

推送（沙箱内 TLS + 认证，token 不进 URL）：

```powershell
$b64=[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("x-access-token:$env:GH_TOKEN"))
$env:GIT_CONFIG_COUNT=3
$env:GIT_CONFIG_KEY_0="http.sslBackend"; $env:GIT_CONFIG_VALUE_0="openssl"
$env:GIT_CONFIG_KEY_1="http.sslCAInfo";  $env:GIT_CONFIG_VALUE_1="C:\Program Files\Git\ucrt64\etc\ssl\certs\ca-bundle.crt"
$env:GIT_CONFIG_KEY_2="http.extraHeader";$env:GIT_CONFIG_VALUE_2="Authorization: Basic $b64"
git push https://github.com/<owner>/<repo>.git public:main
git tag -a v1.0.0 -m "<repo> v1.0.0 — initial public release"
git push https://github.com/<owner>/<repo>.git refs/tags/v1.0.0
```

网络抖动会 `unexpected disconnect`：重试 3–5 次、指数退避即可，不要重建仓库。

Release 正文结构（用 REST 建，不依赖 gh）：一句话定位 → 安装命令 → 分之有重点的 Highlights → Privacy 摘要 → 兼容性表 → 校验（tag 指向的 commit SHA + `git ls-remote --tags` 命令）→ 文档索引 → 免责声明。

骨架见 `templates/release-body.md`；`create-release` 与 `create-repo` 都支持 `--dry-run` 先看 payload。

## 7. 盯 CI 到绿

```bash
node scripts/gh-api.mjs watch-ci --repo <owner>/<repo> --sha <7位短SHA>
```

失败时脚本会直接打印失败步骤与断言摘要（内部走 `GET /actions/jobs/{id}/logs`）。**CI 失败不一定是测试写错**：真实案例是靠 Linux 上的 `chmod` 断言抓到"`appendFile` 的 mode 只在创建时生效、已存在文件权限不会收紧"的产品缺陷。判断原则：测试断言的是文档承诺 ⇒ 改实现。

修复后的两种收尾：

- **仓库还没人 clone** ⇒ 补一个提交、推送，`git tag -f` 后 `git push --force refs/tags/vX.Y.Z`，并用 `patch-release --replace-sha "<旧> <新>"` 同步正文；
- **tag 已被别人拉取/引用** ⇒ 不动旧 tag，改发 `vX.Y.Z+1`。

## 8. 收尾

- `node scripts/gh-api.mjs verify --repo <owner>/<repo> --badges <url>` 一次看完默认分支、README 首行与 mojibake、tag、Release 正文长度、徽章状态。
- 提醒用户**撤销并重发 PAT**（它进过聊天记录），下次发布再取。
- 清理临时 worktree、npm 缓存、扫描告警的输出文件。

## 常见坑

| 坑 | 后果 | 做法 |
| --- | --- | --- |
| `git commit` 不带路径 | 卷进其他会话已 `git add` 的文件 | 提交前必看 `git diff --cached --name-only` |
| `git reset --hard` | 回滚别人未提交改动，不可恢复 | 只允许 `--mixed`，或另开 worktree |
| 沙箱内 `node --test` | `spawn EPERM` | 加 `--test-isolation=none` |
| 沙箱内 HTTPS 访问 GitHub | `SEC_E_NO_CREDENTIALS` | `http.sslBackend=openssl` + Git 自带 ca-bundle |
| 把 token 写进 remote URL | 泄露在 `.git/config` 与日志 | 用 `http.extraHeader` 或 credential helper |
| README 先于代码写完 | 公开仓库声称的功能实际不存在 | 发布前逐条在源码里核对 |
| 产物目录（lib/dist）入库但 CI 不校验 | 源码与产物漂移，用户装到旧逻辑 | CI 加 `git status --porcelain -- <dir>` 断言 |

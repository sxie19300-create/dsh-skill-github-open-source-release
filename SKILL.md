---
name: github-open-source-release
description: Use when a local git repository must be published to GitHub — as a new public open-source project or as a snapshot update to an existing repository — without the gh CLI. Covers the license/ownership check, secret and local-path sanitization across the working tree and the whole history (including a reproducible history rewrite), open-source packaging, CI that actually passes, a clean release branch, a local rehearsal of the CI steps, pushing with TLS + retry on a restricted network, tagging, publishing a Release with a written body, and watching CI to green. Triggers - "开源发布", "发布到 GitHub", "推到 GitHub", "建仓库", "publish to GitHub", "create a release", "open source this repo", "同步到远端仓库".
whenToUse: 用户要求把一个本地仓库作为公开开源项目发布到 GitHub、把已完成项目快照推送到已有仓库、或要求补齐全套开源物料/CI 后再推送时；不适用于纯私有仓库的日常小提交、或只需修改 CI 配置。
---

# GitHub 开源发布

把一个本地 git 仓库发布成 GitHub 项目。**顺序不可颠倒**：先审校与脱敏，再本地预演，最后才推送。推送前任何一步失败都可以零成本回退；推送后回退要动 tag 与 Release。

本技能自带零依赖脚本，路径相对本技能目录：

| 脚本 | 作用 |
| --- | --- |
| `scripts/scan-tree.mjs` | 扫密钥、本机路径、个人邮箱、私有 provider 名；支持 `--stdin` 扫 `git log -p` |
| `scripts/staged-check.mjs` | 核对发布分支的暂存清单是否与白名单完全一致，防止白名单外文件被一起提交 |
| `scripts/gh-api.mjs` | 免 gh 的 REST 助手：建仓/设 topics/建 Release/改 Release/盯 CI/列分支/删分支/发布后核验 |
| `scripts/push.mjs` | 带 TLS、token 头、连通性探测、指数退避重试与远端正向校验的推送器 |
| `scripts/sanitize-tree.mjs` | 按 `--map old=new` 改写一棵树里的文本；也是历史重写用的 tree-filter |
| `scripts/history-rewrite.mjs` | 只重写 `<base>..<branch>`：先 dry-run 在临时 worktree 上验规则，再 filter-branch 真正重写并复查历史 |
| `scripts/compare-trees.mjs` | 归一化 EOL/BOM 后对比两棵树，供"开发树 vs 整理镜像"对账 |
| `templates/release-body.md` | Release 正文骨架，替换 `{{...}}` 后 `--body-file` 喂给 `create-release` |

需要 `GH_TOKEN`（scope 含 `repo` + `workflow`）。token 只从环境变量读，不落盘、不回显、不进 remote URL。**不要去翻会话缓存、CI 日志或系统的凭据库找 token**——那既不可靠也把凭据多复制了一份；找不到就向用户要，用完提醒轮换。

## 快速路径（下次直接照这个顺序，避免重复试错）

```bash
# 0) 凭据与远端现状（不要用裸 git ls-remote）
node scripts/gh-api.mjs whoami
node scripts/gh-api.mjs branches --repo owner/name

# 1) 脱敏：工作区 + 全历史
node scripts/scan-tree.mjs .
git log -p --all | node scripts/scan-tree.mjs --stdin

# 2) 要改历史：先 dry-run（临时 worktree 扫码），干净后再 --yes
node scripts/history-rewrite.mjs --repo . --base <shared-sha> --branch <branch> --rules rules.json

# 3) 本地预演 CI 的第一条命令（最常被漏掉的一条）
pnpm install --frozen-lockfile && node --run check && node --run test

# 4) 推送：TLS、token 头、重试、回读校验都在脚本里
node scripts/push.mjs --repo owner/name --ref main:main
node scripts/push.mjs --repo owner/name --ref <branch>:<branch> --lease <branch>=<old-sha>

# 5) CI 绿了再打 tag 与 Release
node scripts/push.mjs --repo owner/name --tag vX.Y.Z
node scripts/gh-api.mjs create-release --repo owner/name --tag vX.Y.Z --body-file body.md

# 6) 收尾核验：README/tag→commit/Release 首行/徽章
node scripts/gh-api.mjs verify --repo owner/name --badges <url>
```

三条硬规则：**tag 只在 CI 绿后打；历史重写先 dry-run；token 只从 `GH_TOKEN` 读。**

## 0. 先确认五件事

| 检查 | 做法 | 不满足时 |
| --- | --- | --- |
| 凭据 | `node scripts/gh-api.mjs whoami`；scope 必须含 `repo` + `workflow`（没有 `workflow` 推不了 `.github/workflows/`） | 向用户要 PAT，不要在聊天里回显 |
| 仓库是否已存在 | `node scripts/gh-api.mjs repo-info --repo owner/name`；404 才需要建仓 | 已存在则先问用户：更新快照、新建 Release，还是继续开发分支 |
| 远端分支与标签卫生 | `node scripts/gh-api.mjs branches --repo owner/name`；看有没有拼写残留（如 `phase-`、`phase-3`）、陈旧分支 | 先和用户确认清理清单，再 `delete-branch --branch <name> --yes` |
| 并发写入 | 看仓库近几分钟的 `mtime` 与 `.dsh/sessions` 活动 | 有别的会话在改，先停它，否则 `git add -A` 会卷进别人的未提交改动 |
| 网络 | `node scripts/push.mjs ... --dry-run` 会打印命令；正式推送自带 TCP 探测与重试 | 连接被重置是常态，重试即可，不要因此重建仓库 |

## 1. 法律与权属审查（出结论，不靠感觉）

1. **宿主许可**：宿主本身是 MIT 则第三方插件风险极低；查 `GET /repos/{owner}/{repo}` 的 `license.spdx_id`。
2. **依赖许可**：逐个读 `node_modules/<dep>/package.json` 的 `license`；MIT/Apache-2.0/BSD 与 MIT 发布兼容，GPL/AGPL 需警惕。只作为 npm 依赖引用（不把代码内联进产物）时无需 NOTICE。
3. **代码相似度**：抽 `src/**` 中长度 ≥40 与 ≥80 字符的行，与宿主源码做哈希交集；重合率 0% 说明无搬运，非 0 也不必然侵权（MIT 允许），但要在发布说明里保留原版权声明。
4. **商标**：用 `dsh-` 前缀、写明"for X"属指明兼容对象的合理使用；README 顶部加一行"Not affiliated with X"免责声明，不使用官方 logo。
5. **AI 生成代码的权属**：可开源，但不排除职务作品归雇主，这点只能由用户确认。
6. **第三方素材**：角色立绘/字体/音效往往不是 MIT。许可证要分开写（代码 MIT、素材 CC BY-NC-SA 等），README 与发布页各写一遍，不要用代码许可证覆盖素材。

## 2. 脱敏（工作区 + 全历史）

```bash
node scripts/scan-tree.mjs <repo>
git log -p --all | node scripts/scan-tree.mjs --stdin
node scripts/scan-tree.mjs <repo> --extra "my-provider-name,other-private-name"
```

命中必须处理：真实密钥、`C:\Users\<name>` / `/home/<name>` 本机路径、私人 provider/model 名、个人邮箱、个人 profile 拷贝。处置方式：密钥作废重发；路径与 provider 名替换为占位符。**占位符必须是扫描器认识的写法**（`<repo>`、`<workspace>`、`<user>`、`<DSH_HOME>`）；把一个本机账户名换成另一个普通账户名仍然命中 `windows-user-path`，扫描照样红——必须换成尖括号占位符。

扫描范围包括 dotfile 与凭据目录（`.env*`、`.npmrc`、`.pypirc`、`.git-credentials`、`.aws`、`.ssh`）；读不到或超过 2 MiB 的条目会作为 `not-scanned` 报出来并让退出码非 0。所以 `clean` 的含义是"读完了、没发现"，不是"没看"——它也不能替代对被泄露密钥的轮换。

测试夹具要**在运行时拼出来**（如 `'ghp_' + 'a'.repeat(30)`），不要写完整字面量，否则扫描器每次都报、也容易被真实密钥扫描器误伤。

### 2.1 用户接受改写历史时

只在**用户明确同意**时做，并且只重写新增区间：`--base` 用与远端共享的那个提交，`<base>..<branch>` 之外不动，共享的脚手架 SHA 保持不变。

```bash
# 1) 规则文件：长路径在前，覆盖四种写法（单反斜杠、双反斜杠、正斜杠、正则转义斜杠）
cat > rules.json <<'JSON'
{ "maps": [
  ["D:\\\\work\\\\my-repo\\\\app", "<app>"],
  ["D:/work/my-repo/app", "<app>"],
  ["D:\\work\\my-repo", "<repo>"],
  ["D:/work/my-repo", "<repo>"],
  ["C:\\Users\\me", "C:\\Users\\<user>"]
] }
JSON

# 2) dry-run：在临时 worktree 上套规则并扫码，不碰历史
node scripts/history-rewrite.mjs --repo <path> --base <shared-sha> --branch phase-0 --rules rules.json

# 3) 干跑 clean 后重写（作者邮箱可选改成 noreply）
node scripts/history-rewrite.mjs --repo <path> --base <shared-sha> --branch phase-0 \
  --rules rules.json --author-email "old@example.com=<user>@users.noreply.github.com" --yes

# 4) 复核后带 lease 推送（远端旧值写进 --lease，防止盲推）
node scripts/push.mjs --repo owner/name --ref phase-0:phase-0 --lease phase-0=<old-remote-sha>
```

真实教训：第一次重写把账户名换成普通账户名而不是占位符，扫描仍红，整个历史重写白做一遍；dry-run 就是为这种错误准备的一分钟成本。重写后 `refs/original/*` 保留旧引用，确认推送成功后删除。本地开发仓库若保留旧历史，会与远端脱敏历史分叉——把这件事明确告诉用户，由用户决定是否重置本地。

## 3. 开源物料（对照高 star 项目的形态，只学形式）

必备：`LICENSE`（MIT 全文，`package.json` 的 `license` 与之一致）、`package.json`（description/author/license/repository/homepage/bugs/keywords/engines/files）、README（一句话定位 + 徽章 + 安装 + 配置表 + 用法 + 状态 + 文档索引 + License）、`.gitignore`、CI（typecheck → build → 产物新鲜度 → test → 脱敏扫描）。

加分：`CHANGELOG.md`（Keep a Changelog）、`SECURITY.md`、`CONTRIBUTING.md`、`.github/ISSUE_TEMPLATE/bug_report.yml`、`.github/PULL_REQUEST_TEMPLATE.md`、`.editorconfig`、`.nvmrc`。

个人项目不要做：CODE_OF_CONDUCT、CODEOWNERS、GOVERNANCE、`dependabot` 全家桶。

**README 与代码必须一致**：文档声称"已实现/已接线"的功能，要在源码里搜得到对应 import 与命令注册；否则改文档，不要改说法去糊。**CI 与首批内容一起提交**：先推内容、后补 CI 会多一轮推送和等待，而且第一版 main 会短暂没有门禁。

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

（`git clone` 在沙箱里会因 `sh.exe` 无法建管道而失败，用 worktree；`history-rewrite` 内部也是用 worktree 做 dry-run。）

## 5. 推送前本地预演 CI

严格按 workflow 的步骤跑一遍，任何一步红就停下。**`pnpm install --frozen-lockfile` 是第一项，必须在干净副本里真跑**——只跑 typecheck/test 会漏掉依赖层的问题：

```powershell
pnpm install --frozen-lockfile
node --run app:check           # 或 tsc -p ... --noEmit
node --run app:build
git status --porcelain -- lib  # 产物入库时必须为空，否则补提交
node --test --test-isolation=none   # 沙箱内必须加该参数，否则 spawn EPERM
```

三个真实教训：

1. **pnpm 12 的安装审批**：`ERR_PNPM_IGNORED_BUILDS` 只在 CI 出现。审批写在 `pnpm-workspace.yaml` 的 `allowBuilds`（`{ electron: true, esbuild: true }`），不是 package.json 的 `pnpm.onlyBuiltDependencies`（pnpm 12 已不读该字段，会打印 warning 后失败）。改完用干净目录验证 `pnpm install --frozen-lockfile` 退出码为 0。
2. **Electron 不必下载**：无头 runner 设 `ELECTRON_SKIP_BINARY_DOWNLOAD=1`，单测不需要二进制。
3. **runner 的 shell 与本地不同**：windows-latest 用 PowerShell，行尾/引号与 bash 不同；workflow 里每条命令都要能本地原样跑通，YAML 语法错误只有推上去才暴露，所以宁可少写复杂内联脚本、多用 `node --run <script>`。

再查文档内链（相对链接全部 `Test-Path` 为真）与 `npm pack --dry-run` 的文件清单（`--cache <工作区内路径>` 可绕过沙箱缓存限制）。

**脚本化改写文档后必须验编码**：PowerShell 的 `Set-Content -Encoding utf8` 在 Windows PowerShell 5.1 下会写 BOM，且 `Get-Content` 默认按 ANSI 解码，UTF-8 文档会被"二次编码"成乱码。检出手法：改完用 `grep` 搜一个已知中文子串（如"占位符"），搜不到就是坏文件；同时确认首字节不是 `EF BB BF`。修法：用 Node（`fs.readFileSync(p,'utf8')` / `fs.writeFileSync(p,t,'utf8')`）或编辑器重写，不要用 PowerShell 管道改 UTF-8 文本。

## 6. 建仓 / 推送 / 打 tag / 发 Release

```bash
node scripts/gh-api.mjs create-repo --name <repo> --description "<一句话>" --topics dsh,dsh-plugin
```

推送统一走 `push.mjs`（TLS、token 头、探测、重试、回读校验都在里面；token 不进 URL）：

```bash
node scripts/push.mjs --repo <owner>/<repo> --ref main:main
node scripts/push.mjs --repo <owner>/<repo> --ref phase-0:phase-0 --lease phase-0=<old-sha>
node scripts/push.mjs --repo <owner>/<repo> --tag v1.0.0
```

- 网络受限环境（如 github.com 间歇性被重置）下，**不要用裸 `git ls-remote` 读远端**：没有认证配置时会唤起 GCM 浏览器登录并挂起，留下僵进程。读远端一律用 `gh-api.mjs repo-info / branches`；推送后的回读由 `push.mjs` 用同一套认证 env 完成。
- 只有远端是本地历史的祖先时才允许快进推送；历史被重写或与远端无关时用 `--lease`（等价于 `--force-with-lease`），不要盲推。
- **tag 必须在 CI 绿之后打**。提前打 tag 再红，就得移动 tag 或补发版本；`vX.Y.Z` 发出后不改。

Release 正文结构（用 REST 建，不依赖 gh）：一句话定位 → 安装命令 → 突出重点的 Highlights → Privacy 摘要 → 兼容性表 → 校验（tag 指向的 commit SHA + `git ls-remote --tags` 命令）→ 文档索引 → 免责声明。

骨架见 `templates/release-body.md`；`create-release` 与 `create-repo` 都支持 `--dry-run` 先看 payload。Release 正文里的 commit 短 SHA 要与 tag 实际指向一致，发布后核对。

## 6.5 发布到已有仓库（快照 / 镜像对账）

已有仓库更新快照时，先读再改：

1. 读远端现状：`repo-info` + `branches` + 远端 README/tree，确认主线内容与分支清单。
2. 若本地有"整理镜像"目录（发布版文档 + 开发树代码），先用 `compare-trees` 归一化对比，**不要用 SHA-256 直接比**——CRLF/LF 会让所有文件都显示不同：

   ```bash
   node scripts/compare-trees.mjs <dev-tree> <mirror> --exclude node_modules,dist,local-data
   ```

   结果里 `only in a/b` 是集合差异，`text differs` 才是内容差异。决定哪一侧是权威：通常代码用开发树最新版，文档用镜像里的整理版（可能已脱敏/修正）。
3. 合并时**复制子项而不是复制目录**：`Copy-Item <src>\assets <dst>\assets -Recurse` 会生成 `dst\assets\assets`；先 `mkdir` 再逐个复制子项，或直接 `robocopy <src> <dst> /E /XD ...`。合并后跑一次 `compare-trees` 确认没有嵌套目录和意外覆盖。
4. 推送策略：远端是祖先 → 快进（`--ref main:main`）；否则 `--lease`。
5. 顺手清理拼写残留分支；public/private 可见性属于用户决策，不要顺手改。

## 7. 盯 CI 到绿

```bash
node scripts/gh-api.mjs watch-ci --repo <owner>/<repo> --sha <7位短SHA>
```

失败时脚本会直接打印失败步骤与断言摘要（内部走 `GET /actions/jobs/{id}/logs`）。**CI 失败不一定是测试写错**：真实案例是靠 Linux 上的 `chmod` 断言抓到"`appendFile` 的 mode 只在创建时生效"的产品缺陷，以及靠 CI 的 frozen-lockfile 安装抓到 pnpm 12 审批缺失。判断原则：测试断言的是文档承诺 ⇒ 改实现；安装/环境类失败 ⇒ 改配置并本地复现。

修复后的两种收尾：

- **仓库还没人 clone** ⇒ 补一个提交、推送，`git tag -f` 后 `git push --force refs/tags/vX.Y.Z`，并用 `patch-release --replace-sha "<旧> <新>"` 同步正文；
- **tag 已被别人拉取/引用** ⇒ 不动旧 tag，改发 `vX.Y.Z+1`。

CI 等待期间可以并行做独立工作（例如另一条分支的历史脱敏），但每条推送仍要单独核对。

## 8. 收尾

- `node scripts/gh-api.mjs verify --repo <owner>/<repo> --badges <url>` 一次看完默认分支、README 首行与 mojibake、tag→commit 映射、Release 正文长度与首行、徽章状态。README 走 REST `/readme` 读取；`raw.githubusercontent.com` 在受限网络下可能返回 404，不能当作仓库问题。
- 提醒用户**撤销并重发 PAT**（如果它进过聊天记录），下次发布再取。
- 清理临时 worktree、`refs/original/*`、扫描告警输出、`rules.json` 草稿。

## 常见坑

| 坑 | 后果 | 做法 |
| --- | --- | --- |
| 把 token 写进 remote URL | 泄露在 `.git/config` 与日志 | 用 `push.mjs` 的 `http.extraHeader`，token 只从 `GH_TOKEN` 读 |
| 去会话缓存/凭据库翻 token | 凭据多复制一份，且来源不可控 | 直接向用户要，用完轮换 |
| 裸 `git ls-remote` 读远端 | GCM 唤起浏览器登录并挂起，留僵进程 | 远端读取走 `gh-api.mjs`；推送后回读由 `push.mjs` 完成 |
| `git add -A` 或 `git commit` 不带路径 | 卷进其他会话已暂存的文件 | 提交前看 `git diff --cached --name-only`，发布分支用 `staged-check` |
| `git reset --hard` | 回滚别人未提交改动，不可恢复 | 只允许 `--mixed`，或另开 worktree |
| 把目录复制进已存在的同名目录 | `<dst>\assets\assets`、`src\src` 嵌套，白名单与扫描都失真 | 复制子项（`Get-ChildItem <src>\dir \| Copy-Item -Destination <dst>\dir`）或 robocopy |
| 用 SHA-256 直接对比两棵树 | 行尾差异让所有文件都"不同"，误判镜像 | 用 `compare-trees.mjs`（归一化 EOL/BOM） |
| 脱敏占位符仍是本机形态 | 扫描照样红，历史重写返工 | 用 `<repo>`/`<workspace>`/`<user>`，先 dry-run 扫码 |
| PowerShell 读写 UTF-8 文档 | `Get-Content` 按 ANSI 解码导致"二次编码"乱码，`Set-Content -Encoding utf8` 写 BOM；SKILL 的 frontmatter 若被 BOM 破坏，DSH 会直接把技能从目录里摘掉 | 改文档用 Node/编辑器重写；改完 `grep` 一个已知中文子串并检查首字节不是 `EF BB BF` |
| `$PID`、`$HOME` 等自动变量 | 赋值报"只读变量" | 换个变量名（`$procId`） |
| 沙箱内 `node --test` | `spawn EPERM` | 加 `--test-isolation=none` |
| 沙箱内 HTTPS 访问 GitHub | `SEC_E_NO_CREDENTIALS` | `push.mjs` 自动用 `http.sslBackend=openssl` + Git 自带 ca-bundle |
| 先推 CI 再验证命令 | CI 连红多轮，白白等待 | 本地跑 `pnpm install --frozen-lockfile` + 全部 job 命令 |
| pnpm 12 忽略 build 审批 | `ERR_PNPM_IGNORED_BUILDS` | `pnpm-workspace.yaml` 的 `allowBuilds`，不是 package.json 的 `pnpm` 字段 |
| tag 先于 CI | 要移动 tag 或补版本 | 绿了再打 tag，tag 发布后不改 |
| README 先于代码写完 | 公开仓库声称的功能实际不存在 | 发布前逐条在源码里核对 |
| 产物目录（lib/dist）入库但 CI 不校验 | 源码与产物漂移 | CI 加 `git status --porcelain -- <dir>` 断言 |

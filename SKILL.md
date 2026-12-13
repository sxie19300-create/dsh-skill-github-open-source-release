---
name: github-open-source-release
description: Use when a local git repository must be published to GitHub 鈥?as a new public open-source project or as a snapshot update to an existing repository 鈥?without the gh CLI. Covers the license/ownership check, secret and local-path sanitization across the working tree and the whole history (including a reproducible history rewrite), open-source packaging, CI that actually passes, a clean release branch, a local rehearsal of the CI steps, pushing with TLS + retry on a restricted network, tagging, publishing a Release with a written body, and watching CI to green. Triggers - "寮€婧愬彂甯?, "鍙戝竷鍒?GitHub", "鎺ㄥ埌 GitHub", "寤轰粨搴?, "publish to GitHub", "create a release", "open source this repo", "鍚屾鍒拌繙绔粨搴?.
whenToUse: 鐢ㄦ埛瑕佹眰鎶婁竴涓湰鍦颁粨搴撲綔涓哄叕寮€寮€婧愰」鐩彂甯冨埌 GitHub銆佹妸宸插畬鎴愰」鐩揩鐓ф帹閫佸埌宸叉湁浠撳簱銆佹垨瑕佹眰琛ラ綈鍏ㄥ寮€婧愮墿鏂?CI 鍚庡啀鎺ㄩ€佹椂锛涗笉閫傜敤浜庣函绉佹湁浠撳簱鐨勬棩甯稿皬鎻愪氦銆佹垨鍙渶淇敼 CI 閰嶇疆銆?
---

# GitHub 寮€婧愬彂甯?
鎶婁竴涓湰鍦?git 浠撳簱鍙戝竷鎴?GitHub 椤圭洰銆?*椤哄簭涓嶅彲棰犲€?*锛氬厛瀹℃牎涓庤劚鏁忥紝鍐嶆湰鍦伴婕旓紝鏈€鍚庢墠鎺ㄩ€併€傛帹閫佸墠浠讳綍涓€姝ュけ璐ラ兘鍙互闆舵垚鏈洖閫€锛涙帹閫佸悗鍥為€€瑕佸姩 tag 涓?Release銆?
鏈妧鑳借嚜甯﹂浂渚濊禆鑴氭湰锛岃矾寰勭浉瀵规湰鎶€鑳界洰褰曪細

| 鑴氭湰 | 浣滅敤 |
| --- | --- |
| `scripts/scan-tree.mjs` | 鎵瘑閽ャ€佹湰鏈鸿矾寰勩€佷釜浜洪偖绠便€佺鏈?provider 鍚嶏紱鏀寔 `--stdin` 鎵?`git log -p` |
| `scripts/staged-check.mjs` | 鏍稿鍙戝竷鍒嗘敮鐨勬殏瀛樻竻鍗曟槸鍚︿笌鐧藉悕鍗曞畬鍏ㄤ竴鑷达紝闃叉鐧藉悕鍗曞鏂囦欢琚竴璧锋彁浜?|
| `scripts/gh-api.mjs` | 鍏?gh 鐨?REST 鍔╂墜锛氬缓浠?璁?topics/寤?Release/鏀?Release/鐩?CI/鍒楀垎鏀?鍒犲垎鏀?鍙戝竷鍚庢牳楠?|
| `scripts/push.mjs` | 甯?TLS銆乼oken 澶淬€佽繛閫氭€ф帰娴嬨€佹寚鏁伴€€閬块噸璇曚笌杩滅姝ｅ悜鏍￠獙鐨勬帹閫佸櫒 |
| `scripts/sanitize-tree.mjs` | 鎸?`--map old=new` 鏀瑰啓涓€妫垫爲閲岀殑鏂囨湰锛涗篃鏄巻鍙查噸鍐欑敤鐨?tree-filter |
| `scripts/history-rewrite.mjs` | 鍙噸鍐?`<base>..<branch>`锛氬厛 dry-run 鍦ㄤ复鏃?worktree 涓婇獙瑙勫垯锛屽啀 filter-branch 鐪熸閲嶅啓骞跺鏌ュ巻鍙?|
| `scripts/compare-trees.mjs` | 褰掍竴鍖?EOL/BOM 鍚庡姣斾袱妫垫爲锛屼緵"寮€鍙戞爲 vs 鏁寸悊闀滃儚"瀵硅处 |
| `templates/release-body.md` | Release 姝ｆ枃楠ㄦ灦锛屾浛鎹?`{{...}}` 鍚?`--body-file` 鍠傜粰 `create-release` |

闇€瑕?`GH_TOKEN`锛坰cope 鍚?`repo` + `workflow`锛夈€倀oken 鍙粠鐜鍙橀噺璇伙紝涓嶈惤鐩樸€佷笉鍥炴樉銆佷笉杩?remote URL銆?*涓嶈鍘荤炕浼氳瘽缂撳瓨銆丆I 鏃ュ織鎴栫郴缁熺殑鍑嵁搴撴壘 token**鈥斺€旈偅鏃笉鍙潬涔熸妸鍑嵁澶氬鍒朵簡涓€浠斤紱鎵句笉鍒板氨鍚戠敤鎴疯锛岀敤瀹屾彁閱掕疆鎹€?
## 0. 鍏堢‘璁や簲浠朵簨

| 妫€鏌?| 鍋氭硶 | 涓嶆弧瓒虫椂 |
| --- | --- | --- |
| 鍑嵁 | `node scripts/gh-api.mjs whoami`锛泂cope 蹇呴』鍚?`repo` + `workflow`锛堟病鏈?`workflow` 鎺ㄤ笉浜?`.github/workflows/`锛?| 鍚戠敤鎴疯 PAT锛屼笉瑕佸湪鑱婂ぉ閲屽洖鏄?|
| 浠撳簱鏄惁宸插瓨鍦?| `node scripts/gh-api.mjs repo-info --repo owner/name`锛?04 鎵嶉渶瑕佸缓浠?| 宸插瓨鍦ㄥ垯鍏堥棶鐢ㄦ埛锛氭洿鏂板揩鐓с€佹柊寤?Release锛岃繕鏄户缁紑鍙戝垎鏀?|
| 杩滅鍒嗘敮涓庢爣绛惧崼鐢?| `node scripts/gh-api.mjs branches --repo owner/name`锛涚湅鏈夋病鏈夋嫾鍐欐畫鐣欙紙濡?`phase-`銆乣phase-3`锛夈€侀檲鏃у垎鏀?| 鍏堝拰鐢ㄦ埛纭娓呯悊娓呭崟锛屽啀 `delete-branch --branch <name> --yes` |
| 骞跺彂鍐欏叆 | 鐪嬩粨搴撹繎鍑犲垎閽熺殑 `mtime` 涓?`.dsh/sessions` 娲诲姩 | 鏈夊埆鐨勪細璇濆湪鏀癸紝鍏堝仠瀹冿紝鍚﹀垯 `git add -A` 浼氬嵎杩涘埆浜虹殑鏈彁浜ゆ敼鍔?|
| 缃戠粶 | `node scripts/push.mjs ... --dry-run` 浼氭墦鍗板懡浠わ紱姝ｅ紡鎺ㄩ€佽嚜甯?TCP 鎺㈡祴涓庨噸璇?| 杩炴帴琚噸缃槸甯告€侊紝閲嶈瘯鍗冲彲锛屼笉瑕佸洜姝ら噸寤轰粨搴?|

## 1. 娉曞緥涓庢潈灞炲鏌ワ紙鍑虹粨璁猴紝涓嶉潬鎰熻锛?
1. **瀹夸富璁稿彲**锛氬涓绘湰韬槸 MIT 鍒欑涓夋柟鎻掍欢椋庨櫓鏋佷綆锛涙煡 `GET /repos/{owner}/{repo}` 鐨?`license.spdx_id`銆?2. **渚濊禆璁稿彲**锛氶€愪釜璇?`node_modules/<dep>/package.json` 鐨?`license`锛汳IT/Apache-2.0/BSD 涓?MIT 鍙戝竷鍏煎锛孏PL/AGPL 闇€璀︽儠銆傚彧浣滀负 npm 渚濊禆寮曠敤锛堜笉鎶婁唬鐮佸唴鑱旇繘浜х墿锛夋椂鏃犻渶 NOTICE銆?3. **浠ｇ爜鐩镐技搴?*锛氭娊 `src/**` 涓暱搴?鈮?0 涓?鈮?0 瀛楃鐨勮锛屼笌瀹夸富婧愮爜鍋氬搱甯屼氦闆嗭紱閲嶅悎鐜?0% 璇存槑鏃犳惉杩愶紝闈?0 涔熶笉蹇呯劧渚垫潈锛圡IT 鍏佽锛夛紝浣嗚鍦ㄥ彂甯冭鏄庨噷淇濈暀鍘熺増鏉冨０鏄庛€?4. **鍟嗘爣**锛氱敤 `dsh-` 鍓嶇紑銆佸啓鏄?for X"灞炴寚鏄庡吋瀹瑰璞＄殑鍚堢悊浣跨敤锛汻EADME 椤堕儴鍔犱竴琛?Not affiliated with X"鍏嶈矗澹版槑锛屼笉浣跨敤瀹樻柟 logo銆?5. **AI 鐢熸垚浠ｇ爜鐨勬潈灞?*锛氬彲寮€婧愶紝浣嗕笉鎺掗櫎鑱屽姟浣滃搧褰掗泧涓伙紝杩欑偣鍙兘鐢辩敤鎴风‘璁ゃ€?6. **绗笁鏂圭礌鏉?*锛氳鑹茬珛缁?瀛椾綋/闊虫晥寰€寰€涓嶆槸 MIT銆傝鍙瘉瑕佸垎寮€鍐欙紙浠ｇ爜 MIT銆佺礌鏉?CC BY-NC-SA 绛夛級锛孯EADME 涓庡彂甯冮〉鍚勫啓涓€閬嶏紝涓嶈鐢ㄤ唬鐮佽鍙瘉瑕嗙洊绱犳潗銆?
## 2. 鑴辨晱锛堝伐浣滃尯 + 鍏ㄥ巻鍙诧級

```bash
node scripts/scan-tree.mjs <repo>
git log -p --all | node scripts/scan-tree.mjs --stdin
node scripts/scan-tree.mjs <repo> --extra "my-provider-name,other-private-name"
```

鍛戒腑蹇呴』澶勭悊锛氱湡瀹炲瘑閽ャ€乣C:\Users\<name>` / `/home/<name>` 鏈満璺緞銆佺浜?provider/model 鍚嶃€佷釜浜洪偖绠便€佷釜浜?profile 鎷疯礉銆傚缃柟寮忥細瀵嗛挜浣滃簾閲嶅彂锛涜矾寰勪笌 provider 鍚嶆浛鎹负鍗犱綅绗︺€?*鍗犱綅绗﹀繀椤绘槸鎵弿鍣ㄨ璇嗙殑鍐欐硶**锛坄<repo>`銆乣<workspace>`銆乣<user>`銆乣<DSH_HOME>`锛夛紱鎶婁竴涓湰鏈鸿处鎴峰悕鎹㈡垚鍙︿竴涓櫘閫氳处鎴峰悕浠嶇劧鍛戒腑 `windows-user-path`锛屾壂鎻忕収鏍风孩鈥斺€斿繀椤绘崲鎴愬皷鎷彿鍗犱綅绗︺€?
鎵弿鑼冨洿鍖呮嫭 dotfile 涓庡嚟鎹洰褰曪紙`.env*`銆乣.npmrc`銆乣.pypirc`銆乣.git-credentials`銆乣.aws`銆乣.ssh`锛夛紱璇讳笉鍒版垨瓒呰繃 2 MiB 鐨勬潯鐩細浣滀负 `not-scanned` 鎶ュ嚭鏉ュ苟璁╅€€鍑虹爜闈?0銆傛墍浠?`clean` 鐨勫惈涔夋槸"璇诲畬浜嗐€佹病鍙戠幇"锛屼笉鏄?娌＄湅"鈥斺€斿畠涔熶笉鑳芥浛浠ｅ琚硠闇插瘑閽ョ殑杞崲銆?
娴嬭瘯澶瑰叿瑕?*鍦ㄨ繍琛屾椂鎷煎嚭鏉?*锛堝 `'ghp_' + 'a'.repeat(30)`锛夛紝涓嶈鍐欏畬鏁村瓧闈㈤噺锛屽惁鍒欐壂鎻忓櫒姣忔閮芥姤銆佷篃瀹规槗琚湡瀹炲瘑閽ユ壂鎻忓櫒璇激銆?
### 2.1 鐢ㄦ埛鎺ュ彈鏀瑰啓鍘嗗彶鏃?
鍙湪**鐢ㄦ埛鏄庣‘鍚屾剰**鏃跺仛锛屽苟涓斿彧閲嶅啓鏂板鍖洪棿锛歚--base` 鐢ㄤ笌杩滅鍏变韩鐨勯偅涓彁浜わ紝`<base>..<branch>` 涔嬪涓嶅姩锛屽叡浜殑鑴氭墜鏋?SHA 淇濇寔涓嶅彉銆?
```bash
# 1) 瑙勫垯鏂囦欢锛氶暱璺緞鍦ㄥ墠锛岃鐩栧洓绉嶅啓娉曪紙鍗曞弽鏂滄潬銆佸弻鍙嶆枩鏉犮€佹鏂滄潬銆佹鍒欒浆涔夋枩鏉狅級
cat > rules.json <<'JSON'
{ "maps": [
  ["D:\\\\work\\\\my-repo\\\\app", "<app>"],
  ["D:/work/my-repo/app", "<app>"],
  ["D:\\work\\my-repo", "<repo>"],
  ["D:/work/my-repo", "<repo>"],
  ["C:\\Users\\me", "C:\\Users\\<user>"]
] }
JSON

# 2) dry-run锛氬湪涓存椂 worktree 涓婂瑙勫垯骞舵壂鐮侊紝涓嶇鍘嗗彶
node scripts/history-rewrite.mjs --repo <path> --base <shared-sha> --branch phase-0 --rules rules.json

# 3) 骞茶窇 clean 鍚庨噸鍐欙紙浣滆€呴偖绠卞彲閫夋敼鎴?noreply锛?node scripts/history-rewrite.mjs --repo <path> --base <shared-sha> --branch phase-0 \
  --rules rules.json --author-email "old@example.com=<user>@users.noreply.github.com" --yes

# 4) 澶嶆牳鍚庡甫 lease 鎺ㄩ€侊紙杩滅鏃у€煎啓杩?--lease锛岄槻姝㈢洸鎺級
node scripts/push.mjs --repo owner/name --ref phase-0:phase-0 --lease phase-0=<old-remote-sha>
```

鐪熷疄鏁欒锛氱涓€娆￠噸鍐欐妸璐︽埛鍚嶆崲鎴?`dev` 鑰屼笉鏄?`<user>`锛屾壂鎻忎粛绾紝鏁翠釜鍘嗗彶閲嶅啓鐧藉仛涓€閬嶏紱dry-run 灏辨槸涓鸿繖绉嶉敊璇噯澶囩殑涓€鍒嗛挓鎴愭湰銆傞噸鍐欏悗 `refs/original/*` 淇濈暀鏃у紩鐢紝纭鎺ㄩ€佹垚鍔熷悗鍒犻櫎銆傛湰鍦板紑鍙戜粨搴撹嫢淇濈暀鏃у巻鍙诧紝浼氫笌杩滅鑴辨晱鍘嗗彶鍒嗗弶鈥斺€旀妸杩欎欢浜嬫槑纭憡璇夌敤鎴凤紝鐢辩敤鎴峰喅瀹氭槸鍚﹂噸缃湰鍦般€?
## 3. 寮€婧愮墿鏂欙紙瀵圭収楂?star 椤圭洰鐨勫舰鎬侊紝鍙褰㈠紡锛?
蹇呭锛歚LICENSE`锛圡IT 鍏ㄦ枃锛宍package.json` 鐨?`license` 涓庝箣涓€鑷达級銆乣package.json`锛坉escription/author/license/repository/homepage/bugs/keywords/engines/files锛夈€丷EADME锛堜竴鍙ヨ瘽瀹氫綅 + 寰界珷 + 瀹夎 + 閰嶇疆琛?+ 鐢ㄦ硶 + 鐘舵€?+ 鏂囨。绱㈠紩 + License锛夈€乣.gitignore`銆丆I锛坱ypecheck 鈫?build 鈫?浜х墿鏂伴矞搴?鈫?test 鈫?鑴辨晱鎵弿锛夈€?
鍔犲垎锛歚CHANGELOG.md`锛圞eep a Changelog锛夈€乣SECURITY.md`銆乣CONTRIBUTING.md`銆乣.github/ISSUE_TEMPLATE/bug_report.yml`銆乣.github/PULL_REQUEST_TEMPLATE.md`銆乣.editorconfig`銆乣.nvmrc`銆?
涓汉椤圭洰涓嶈鍋氾細CODE_OF_CONDUCT銆丆ODEOWNERS銆丟OVERNANCE銆乣dependabot` 鍏ㄥ妗躲€?
**README 涓庝唬鐮佸繀椤讳竴鑷?*锛氭枃妗ｅ０绉?宸插疄鐜?宸叉帴绾?鐨勫姛鑳斤紝瑕佸湪婧愮爜閲屾悳寰楀埌瀵瑰簲 import 涓庡懡浠ゆ敞鍐岋紱鍚﹀垯鏀规枃妗ｏ紝涓嶈鏀硅娉曞幓绯娿€?*CI 涓庨鎵瑰唴瀹逛竴璧锋彁浜?*锛氬厛鎺ㄥ唴瀹广€佸悗琛?CI 浼氬涓€杞帹閫佸拰绛夊緟锛岃€屼笖绗竴鐗?main 浼氱煭鏆傛病鏈夐棬绂併€?
## 4. 骞插噣鍙戝竷鍒嗘敮锛堜笉纰?master锛?
```powershell
# 1) 寤哄鍎垮垎鏀€傛敞鎰忥細甯﹁捣鐐规椂 git 浼氬厛鎶婄储寮曚笌宸ヤ綔鍖哄垏鍒拌鎻愪氦锛?#    鎵€浠ュ熀绾挎彁浜ら噷鐨?*鎵€鏈夋枃浠堕兘宸茬粡鍦ㄧ储寮曢噷寰呮彁浜?*銆?git checkout --orphan public <鍙彂甯冪殑鍩虹嚎鎻愪氦>

# 2) 娓呯┖绱㈠紩銆佷繚鐣欏伐浣滃尯锛堟紡鎺夎繖姝?= 鐧藉悕鍗曞舰鍚岃櫄璁撅級
git read-tree --empty            # 绛変环鍐欐硶锛歡it rm -r --cached .

# 3) 鍙姞鐧藉悕鍗曢噷鐨勮矾寰勶紙缁濅笉 git add -A / git commit -a锛?git add README.md LICENSE .github scripts tests package.json

# 4) 鏍稿鏆傚瓨娓呭崟蹇呴』涓庣櫧鍚嶅崟瀹屽叏涓€鑷达紝涓嶄竴鑷村氨鎷掔粷鎻愪氦
git diff --cached --name-only > staged.txt
node scripts/staged-check.mjs --staged staged.txt --allow .publish-allow

git commit -m "chore: prepare public release"
```

`.publish-allow` 鏄厑璁稿叕寮€鐨勮矾寰勬竻鍗曪紙`#` 娉ㄩ噴銆乣!` 鎺掗櫎銆佺粨灏?`/` 琛ㄧず鏁翠釜鐩綍锛夛細

```
README.md
LICENSE
package.json
.github/
scripts/
tests/
!docs/internal.md
```

**涓轰粈涔堝繀椤诲厛 `git read-tree --empty`**锛歚git checkout --orphan <branch> <start-point>` 鐨勮涔夋槸"鍏堝垏鍒拌捣鐐规彁浜ゃ€佸啀鍒囧埌鏈嚭鐢熷垎鏀?锛岀储寮曢噷鍥犳瑁呮弧浜嗚捣鐐圭殑鍏ㄩ儴鏂囦欢銆傛鏃?`git add <鐧藉悕鍗?` 鍙仛鍔犳硶銆佷笉浼氬彇娑堝叾浣欐枃浠剁殑鏆傚瓨锛岀揣鎺ョ潃鐨?`git commit` 浼氭妸**鏁翠釜绱㈠紩**鎻愪氦鍑哄幓鈥斺€旂櫧鍚嶅崟涔嬪鐨勫唴閮ㄦ枃浠躲€乣.env`銆佽崏绋垮叏閮ㄩ殢涔嬩笂绾裤€俙staged-check` 鎶婅繖鏉＄邯寰嬪彉鎴愬彲鎵ц鐨勯棬绂侊細鏆傚瓨娓呭崟閲屽嚭鐜扮櫧鍚嶅崟涔嬪鐨勮矾寰勫氨鐩存帴鍒ゅけ璐ャ€?
娓呯┖绱㈠紩鍚庨偅浜涙枃浠跺湪宸ヤ綔鍖轰粛鏄湭璺熻釜鐘舵€侊紝灞炰簬姝ｅ父鐜拌薄锛涙彁浜ゅ畬鎴愬悗鎸夐渶鍒犻櫎鎴栧姞鍏?`.gitignore`銆?
涓嶅厑璁稿湪鍏变韩宸ヤ綔鍖烘墽琛?`git reset --hard`锛氫細杩炲甫鍥炴粴鍏朵粬浼氳瘽鏈彁浜ょ殑鏀瑰姩銆傞渶瑕佸共鍑€鍓湰鏃剁敤锛?
```powershell
git worktree add --detach <tmp> public
cmd /c mklink /J "<tmp>\node_modules" "<repo>\node_modules"
```

锛坄git clone` 鍦ㄦ矙绠遍噷浼氬洜 `sh.exe` 鏃犳硶寤虹閬撹€屽け璐ワ紝鐢?worktree锛沗history-rewrite` 鍐呴儴涔熸槸鐢?worktree 鍋?dry-run銆傦級

## 5. 鎺ㄩ€佸墠鏈湴棰勬紨 CI

涓ユ牸鎸?workflow 鐨勬楠よ窇涓€閬嶏紝浠讳綍涓€姝ョ孩灏卞仠涓嬨€?*`pnpm install --frozen-lockfile` 鏄涓€椤癸紝蹇呴』鍦ㄥ共鍑€鍓湰閲岀湡璺?*鈥斺€斿彧璺?typecheck/test 浼氭紡鎺変緷璧栧眰鐨勯棶棰橈細

```powershell
pnpm install --frozen-lockfile
node --run app:check           # 鎴?tsc -p ... --noEmit
node --run app:build
git status --porcelain -- lib  # 浜х墿鍏ュ簱鏃跺繀椤讳负绌猴紝鍚﹀垯琛ユ彁浜?node --test --test-isolation=none   # 娌欑鍐呭繀椤诲姞璇ュ弬鏁帮紝鍚﹀垯 spawn EPERM
```

涓変釜鐪熷疄鏁欒锛?
1. **pnpm 12 鐨勫畨瑁呭鎵?*锛歚ERR_PNPM_IGNORED_BUILDS` 鍙湪 CI 鍑虹幇銆傚鎵瑰啓鍦?`pnpm-workspace.yaml` 鐨?`allowBuilds`锛坄{ electron: true, esbuild: true }`锛夛紝涓嶆槸 package.json 鐨?`pnpm.onlyBuiltDependencies`锛坧npm 12 宸蹭笉璇昏瀛楁锛屼細鎵撳嵃 warning 鍚庡け璐ワ級銆傛敼瀹岀敤骞插噣鐩綍楠岃瘉 `pnpm install --frozen-lockfile` 閫€鍑虹爜涓?0銆?2. **Electron 涓嶅繀涓嬭浇**锛氭棤澶?runner 璁?`ELECTRON_SKIP_BINARY_DOWNLOAD=1`锛屽崟娴嬩笉闇€瑕佷簩杩涘埗銆?3. **runner 鐨?shell 涓庢湰鍦颁笉鍚?*锛歸indows-latest 鐢?PowerShell锛岃灏?寮曞彿涓?bash 涓嶅悓锛泈orkflow 閲屾瘡鏉″懡浠ら兘瑕佽兘鏈湴鍘熸牱璺戦€氾紝YAML 璇硶閿欒鍙湁鎺ㄤ笂鍘绘墠鏆撮湶锛屾墍浠ュ畞鍙皯鍐欏鏉傚唴鑱旇剼鏈€佸鐢?`node --run <script>`銆?
鍐嶆煡鏂囨。鍐呴摼锛堢浉瀵归摼鎺ュ叏閮?`Test-Path` 涓虹湡锛変笌 `npm pack --dry-run` 鐨勬枃浠舵竻鍗曪紙`--cache <宸ヤ綔鍖哄唴璺緞>` 鍙粫杩囨矙绠辩紦瀛橀檺鍒讹級銆?
## 6. 寤轰粨 / 鎺ㄩ€?/ 鎵?tag / 鍙?Release

```bash
node scripts/gh-api.mjs create-repo --name <repo> --description "<涓€鍙ヨ瘽>" --topics dsh,dsh-plugin
```

鎺ㄩ€佺粺涓€璧?`push.mjs`锛圱LS銆乼oken 澶淬€佹帰娴嬨€侀噸璇曘€佸洖璇绘牎楠岄兘鍦ㄩ噷闈紱token 涓嶈繘 URL锛夛細

```bash
node scripts/push.mjs --repo <owner>/<repo> --ref main:main
node scripts/push.mjs --repo <owner>/<repo> --ref phase-0:phase-0 --lease phase-0:<old-sha>
node scripts/push.mjs --repo <owner>/<repo> --tag v1.0.0
```

- 缃戠粶鍙楅檺鐜锛堝 github.com 闂存瓏鎬ц閲嶇疆锛変笅锛?*涓嶈鐢ㄨ８ `git ls-remote` 璇昏繙绔?*锛氭病鏈夎璇侀厤缃椂浼氬敜璧?GCM 娴忚鍣ㄧ櫥褰曞苟鎸傝捣锛岀暀涓嬪兊杩涚▼銆傝杩滅涓€寰嬬敤 `gh-api.mjs repo-info / branches`锛涙帹閫佸悗鐨勫洖璇荤敱 `push.mjs` 鐢ㄥ悓涓€濂楄璇?env 瀹屾垚銆?- 鍙湁杩滅鏄湰鍦板巻鍙茬殑绁栧厛鏃舵墠鍏佽蹇繘鎺ㄩ€侊紱鍘嗗彶琚噸鍐欐垨涓庤繙绔棤鍏虫椂鐢?`--lease`锛堢瓑浠蜂簬 `--force-with-lease`锛夛紝涓嶈鐩叉帹銆?- **tag 蹇呴』鍦?CI 缁夸箣鍚庢墦**銆傛彁鍓嶆墦 tag 鍐嶇孩锛屽氨寰楃Щ鍔?tag 鎴栬ˉ鍙戠増鏈紱`vX.Y.Z` 鍙戝嚭鍚庝笉鏀广€?
Release 姝ｆ枃缁撴瀯锛堢敤 REST 寤猴紝涓嶄緷璧?gh锛夛細涓€鍙ヨ瘽瀹氫綅 鈫?瀹夎鍛戒护 鈫?绐佸嚭閲嶇偣鐨?Highlights 鈫?Privacy 鎽樿 鈫?鍏煎鎬ц〃 鈫?鏍￠獙锛坱ag 鎸囧悜鐨?commit SHA + `git ls-remote --tags` 鍛戒护锛夆啋 鏂囨。绱㈠紩 鈫?鍏嶈矗澹版槑銆?
楠ㄦ灦瑙?`templates/release-body.md`锛沗create-release` 涓?`create-repo` 閮芥敮鎸?`--dry-run` 鍏堢湅 payload銆俁elease 姝ｆ枃閲岀殑 commit 鐭?SHA 瑕佷笌 tag 瀹為檯鎸囧悜涓€鑷达紝鍙戝竷鍚庢牳瀵广€?
## 6.5 鍙戝竷鍒板凡鏈変粨搴擄紙蹇収 / 闀滃儚瀵硅处锛?
宸叉湁浠撳簱鏇存柊蹇収鏃讹紝鍏堣鍐嶆敼锛?
1. 璇昏繙绔幇鐘讹細`repo-info` + `branches` + 杩滅 README/tree锛岀‘璁や富绾垮唴瀹逛笌鍒嗘敮娓呭崟銆?2. 鑻ユ湰鍦版湁"鏁寸悊闀滃儚"鐩綍锛堝彂甯冪増鏂囨。 + 寮€鍙戞爲浠ｇ爜锛夛紝鍏堢敤 `compare-trees` 褰掍竴鍖栧姣旓紝**涓嶈鐢?SHA-256 鐩存帴姣?*鈥斺€擟RLF/LF 浼氳鎵€鏈夋枃浠堕兘鏄剧ず涓嶅悓锛?
   ```bash
   node scripts/compare-trees.mjs <dev-tree> <mirror> --exclude node_modules,dist,local-data
   ```

   缁撴灉閲?`only in a/b` 鏄泦鍚堝樊寮傦紝`text differs` 鎵嶆槸鍐呭宸紓銆傚喅瀹氬摢涓€渚ф槸鏉冨▉锛氶€氬父浠ｇ爜鐢ㄥ紑鍙戞爲鏈€鏂扮増锛屾枃妗ｇ敤闀滃儚閲岀殑鏁寸悊鐗堬紙鍙兘宸茶劚鏁?淇锛夈€?3. 鍚堝苟鏃?*澶嶅埗瀛愰」鑰屼笉鏄鍒剁洰褰?*锛歚Copy-Item <src>\assets <dst>\assets -Recurse` 浼氱敓鎴?`dst\assets\assets`锛涘厛 `mkdir` 鍐?`Copy-ChildItem`锛屾垨鐩存帴 `robocopy <src> <dst> /E /XD ...`銆傚悎骞跺悗璺戜竴娆?`compare-trees` 纭娌℃湁宓屽鐩綍鍜屾剰澶栬鐩栥€?4. 鎺ㄩ€佺瓥鐣ワ細杩滅鏄鍏?鈫?蹇繘锛坄--ref main:main`锛夛紱鍚﹀垯 `--lease`銆?5. 椤烘墜娓呯悊鎷煎啓娈嬬暀鍒嗘敮锛沺ublic/private 鍙鎬у睘浜庣敤鎴峰喅绛栵紝涓嶈椤烘墜鏀广€?
## 7. 鐩?CI 鍒扮豢

```bash
node scripts/gh-api.mjs watch-ci --repo <owner>/<repo> --sha <7浣嶇煭SHA>
```

澶辫触鏃惰剼鏈細鐩存帴鎵撳嵃澶辫触姝ラ涓庢柇瑷€鎽樿锛堝唴閮ㄨ蛋 `GET /actions/jobs/{id}/logs`锛夈€?*CI 澶辫触涓嶄竴瀹氭槸娴嬭瘯鍐欓敊**锛氱湡瀹炴渚嬫槸闈?Linux 涓婄殑 `chmod` 鏂█鎶撳埌"`appendFile` 鐨?mode 鍙湪鍒涘缓鏃剁敓鏁?鐨勪骇鍝佺己闄凤紝浠ュ強闈?CI 鐨?frozen-lockfile 瀹夎鎶撳埌 pnpm 12 瀹℃壒缂哄け銆傚垽鏂師鍒欙細娴嬭瘯鏂█鐨勬槸鏂囨。鎵胯 鈬?鏀瑰疄鐜帮紱瀹夎/鐜绫诲け璐?鈬?鏀归厤缃苟鏈湴澶嶇幇銆?
淇鍚庣殑涓ょ鏀跺熬锛?
- **浠撳簱杩樻病浜?clone** 鈬?琛ヤ竴涓彁浜ゃ€佹帹閫侊紝`git tag -f` 鍚?`git push --force refs/tags/vX.Y.Z`锛屽苟鐢?`patch-release --replace-sha "<鏃? <鏂?"` 鍚屾姝ｆ枃锛?- **tag 宸茶鍒汉鎷夊彇/寮曠敤** 鈬?涓嶅姩鏃?tag锛屾敼鍙?`vX.Y.Z+1`銆?
CI 绛夊緟鏈熼棿鍙互骞惰鍋氱嫭绔嬪伐浣滐紙渚嬪鍙︿竴鏉″垎鏀殑鍘嗗彶鑴辨晱锛夛紝浣嗘瘡鏉℃帹閫佷粛瑕佸崟鐙牳瀵广€?
## 8. 鏀跺熬

- `node scripts/gh-api.mjs verify --repo <owner>/<repo> --badges <url>` 涓€娆＄湅瀹岄粯璁ゅ垎鏀€丷EADME 棣栬涓?mojibake銆乼ag鈫抍ommit 鏄犲皠銆丷elease 姝ｆ枃闀垮害涓庨琛屻€佸窘绔犵姸鎬併€俁EADME 璧?REST `/readme` 璇诲彇锛沗raw.githubusercontent.com` 鍦ㄥ彈闄愮綉缁滀笅鍙兘杩斿洖 404锛屼笉鑳藉綋浣滀粨搴撻棶棰樸€?- 鎻愰啋鐢ㄦ埛**鎾ら攢骞堕噸鍙?PAT**锛堝鏋滃畠杩涜繃鑱婂ぉ璁板綍锛夛紝涓嬫鍙戝竷鍐嶅彇銆?- 娓呯悊涓存椂 worktree銆乣refs/original/*`銆佹壂鎻忓憡璀﹁緭鍑恒€乣rules.json` 鑽夌銆?
## 甯歌鍧?
| 鍧?| 鍚庢灉 | 鍋氭硶 |
| --- | --- | --- |
| 鎶?token 鍐欒繘 remote URL | 娉勯湶鍦?`.git/config` 涓庢棩蹇?| 鐢?`push.mjs` 鐨?`http.extraHeader`锛宼oken 鍙粠 `GH_TOKEN` 璇?|
| 鍘讳細璇濈紦瀛?鍑嵁搴撶炕 token | 鍑嵁澶氬鍒朵竴浠斤紝涓旀潵婧愪笉鍙帶 | 鐩存帴鍚戠敤鎴疯锛岀敤瀹岃疆鎹?|
| 瑁?`git ls-remote` 璇昏繙绔?| GCM 鍞よ捣娴忚鍣ㄧ櫥褰曞苟鎸傝捣锛岀暀鍍佃繘绋?| 杩滅璇诲彇璧?`gh-api.mjs`锛涙帹閫佸悗鍥炶鐢?`push.mjs` 瀹屾垚 |
| `git add -A` 鎴?`git commit` 涓嶅甫璺緞 | 鍗疯繘鍏朵粬浼氳瘽宸叉殏瀛樼殑鏂囦欢 | 鎻愪氦鍓嶇湅 `git diff --cached --name-only`锛屽彂甯冨垎鏀敤 `staged-check` |
| `git reset --hard` | 鍥炴粴鍒汉鏈彁浜ゆ敼鍔紝涓嶅彲鎭㈠ | 鍙厑璁?`--mixed`锛屾垨鍙﹀紑 worktree |
| 鎶婄洰褰曞鍒惰繘宸插瓨鍦ㄧ殑鍚屽悕鐩綍 | `<dst>\assets\assets`銆乣src\src` 宓屽锛岀櫧鍚嶅崟涓庢壂鎻忛兘澶辩湡 | 澶嶅埗瀛愰」锛坄Get-ChildItem <src>\dir | Copy-Item -Destination <dst>\dir`锛夋垨 robocopy |
| 鐢?SHA-256 鐩存帴瀵规瘮涓ゆ５鏍?| 琛屽熬宸紓璁╂墍鏈夋枃浠堕兘"涓嶅悓"锛岃鍒ら暅鍍?| 鐢?`compare-trees.mjs`锛堝綊涓€鍖?EOL/BOM锛?|
| 鑴辨晱鍗犱綅绗︿粛鏄湰鏈哄舰鎬?| 鎵弿鐓ф牱绾紝鍘嗗彶閲嶅啓杩斿伐 | 鐢?`<repo>`/`<workspace>`/`<user>`锛屽厛 dry-run 鎵爜 |
| PowerShell 璇诲彇/鍐欏叆 UTF-8 | `Get-Content` 榛樿缂栫爜瀵艰嚧涔辩爜璇垽锛沗Set-Content -Encoding utf8` 鍦ㄩ儴鍒嗙増鏈啓 BOM锛孻AML 瑙ｆ瀽澶辫触 | 璇绘枃浠剁敤 `read` 宸ュ叿鎴?`-Encoding utf8`锛涘啓 YAML/JSON 鐢ㄦ棤 BOM 鍐欏叆 |
| `$PID`銆乣$HOME` 绛夎嚜鍔ㄥ彉閲?| 璧嬪€兼姤"鍙鍙橀噺" | 鎹釜鍙橀噺鍚嶏紙`$procId`锛?|
| 娌欑鍐?`node --test` | `spawn EPERM` | 鍔?`--test-isolation=none` |
| 娌欑鍐?HTTPS 璁块棶 GitHub | `SEC_E_NO_CREDENTIALS` | `push.mjs` 鑷姩鐢?`http.sslBackend=openssl` + Git 鑷甫 ca-bundle |
| 鍏堟帹 CI 鍐嶉獙璇佸懡浠?| CI 杩炵孩澶氳疆锛岀櫧鐧界瓑寰?| 鏈湴璺?`pnpm install --frozen-lockfile` + 鍏ㄩ儴 job 鍛戒护 |
| pnpm 12 蹇界暐 build 瀹℃壒 | `ERR_PNPM_IGNORED_BUILDS` | `pnpm-workspace.yaml` 鐨?`allowBuilds`锛屼笉鏄?package.json 鐨?`pnpm` 瀛楁 |
| tag 鍏堜簬 CI | 瑕佺Щ鍔?tag 鎴栬ˉ鐗堟湰 | 缁夸簡鍐嶆墦 tag锛宼ag 鍙戝竷鍚庝笉鏀?|
| README 鍏堜簬浠ｇ爜鍐欏畬 | 鍏紑浠撳簱澹扮О鐨勫姛鑳藉疄闄呬笉瀛樺湪 | 鍙戝竷鍓嶉€愭潯鍦ㄦ簮鐮侀噷鏍稿 |
| 浜х墿鐩綍锛坙ib/dist锛夊叆搴撲絾 CI 涓嶆牎楠?| 婧愮爜涓庝骇鐗╂紓绉?| CI 鍔?`git status --porcelain -- <dir>` 鏂█ |

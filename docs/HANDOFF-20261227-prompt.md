# 找人帮忙 · 新任务投喂提示词（2026-12-27 收工 → 新任务接手）

> 用法：**把本文件全文作为新任务的第一条消息**（或直接 `@docs/HANDOFF-20261227-prompt.md`）。
> 本稿是**投喂用提示词**，不是新的唯一交接稿：现行交接指针仍为 `docs/HANDOFF-20261227.md`（冻结期规则 pointers 不改，避免两份 HANDOFF 互相指认）。两者冲突时以本稿 §2/§7 的实测值为准，并在接手后回写台账。
> 生成时实测（本地时区 +8h）：HEAD = origin/master = `7e8b0e75`；`verify:offline` **EXIT=0**（A/B **475** = 237 explicit + 238 auto / 用例 **1325** pass 0 fail / known **118**）。
> **本稿入库后 HEAD 会前进一步**，回执一律以 `git rev-parse HEAD` 实测为准（应 ≥ `7e8b0e75`）。

---

## §0 开场回执校验（先回执，再等我派活；不得先动代码）

| 编号 | 要求 | 校验方式 |
|---|---|---|
| **T-0.1** | 工作目录唯一 = `c:\zhaoren`（`h:\zhaoren`、桌面拷贝均已废弃，禁按旧路径执行任何命令） | 回执写明实测 cwd |
| **T-0.2** | `git rev-parse HEAD` 应 **≥** `git rev-parse origin/master`，且二者均为 `7e8b0e75…` 或其**后继**；允许的唯一合法差值 = 本提示词自身那一笔 docs 提交尚未推送。出现其它分叉（多笔领先 / 落后 / 无关提交）→ 立即报告并停手 | 实测双哈希 + `git log --oneline origin/master..HEAD` |
| **T-0.3** | `npm run verify:offline; "EXIT=$LASTEXITCODE"` 必须 **EXIT=0**（A/B 475 / 用例 1325 / known 118，**仅需与 tech-debt 头部一致**；计数合法漂移不算红，EXIT≠0 才算红）。红即停，不得绕过、不得先改码。随后 `npm run verify:attest; "EXIT=$LASTEXITCODE"`：**若报「超 24h」属凭证过期，先重跑一次 `verify:offline`（绿）刷新凭证再跑 attest，不是回归** | 贴 EXIT 与关键计数行 |
| **T-0.4** | 工作区**允许**清单（用 `git -c core.quotepath=false status --short` 比对，否则中文路径会显示成八进制转义）：①4 个 `D`（`docs/CMS/CMS 全量 UI 设计…/20261218/health-cms-v64-*.html`）②5 个未跟踪 `docs/CMS/*.docx` ③未跟踪目录 `docs/CMS/…/20261222/` ④`M project.private.config.json` ⑤本提示词文件自身（`??` 或已提交）。**以上全部为用户自有资产：禁止提交、删除、改动**；其余任意 `M`/`??`/`D` 须先报告 | `git -c core.quotepath=false status --short` 逐条比对 |
| **T-0.5** | **4 个现有配置文件禁改**：`miniprogram/app.json`、`miniprogram/sitemap.json`、根 `project.config.json`、根 `project.private.config.json`；**禁新建 `ext.json`**。另 `miniprogram/app.js`、`miniprogram/app.wxss` 属高危（改前必须停问）。`appid` / `miniprogramRoot` / npm 打包配置 / 渲染引擎 / 基础库版本一律禁动 | 回执声明已知悉 |
| **T-0.6** | 固定环境事实（**均为公开标识，非凭据，可原样引用**）：云环境 `cloud1-d9gkefwcp5c777088`；AppID `wxbc4a4afacdf234f5`；CLI `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`；GitHub `510721314-lang/zhaoren`；测试发布者 openid `oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c`（易错字符 `Yy_6yN5MrxhVl`，**测试标识、非凭据**）、耍伴测试号 `test_partner_001`。**`admin_web_key` / 订阅模板 id / 腾讯位置 key 只允许回读核对，禁止把取值写进任何提示词、台账或代码注释** | 回执复述 |
| **T-0.7** | **必读文件（开工前全文读，非抽查）**：①`.trae/rules/project-rules-core.md`（§0–§9 + 附录A）②`.trae/rules/project_rules-20261013.md` ③`.trae/rules/zhaoren-release-freeze.md` ④`.trae/documents/project-rules-full-20261029.md`（按 §N 检索）⑤`docs/FUNCTION-REGISTRY.md` ⑥`docs/CHANGELOG.md`（近 15 行）⑦`docs/tech-debt-inventory-20261123.md`（头部关键计数表）⑧`docs/deploy-log.md`（尾部 8 行）⑨`docs/HANDOFF-20261227.md` ⑩`docs/specs/realtime-watch-design.md` §11 ⑪`docs/AGENTS.md`（**仅作地图**：其 L11 指针仍指 `HANDOFF-20261211.md` 属过期，开工顺序以本稿 §0 为准）⑫**正文载体（全文）**：`docs/HANDOFF-20261213.md` + `docs/HANDOFF-20261213-b.md` + `docs/HANDOFF-20261214.md` + `docs/HANDOFF-20261220.md` + `docs/HANDOFF-20261222.md`（这五份的未作废条款继续有效）⑬`docs/session-log/20261227-ledger-truth-correction.md`（A/B/C/D 清零清单定义缺失的缺口登记） | 回执列出已读 |
| **T-0.8** | **项目记忆必须读**：`c:\Users\Administrator\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md`（215 行 / 51,681B，Hard Constraints + Engineering Conventions 全部生效）；跨项目画像 `c:\Users\Administrator\.trae-cn\memory\user_profile.md`。**注：core §9 里写的 `C:\Users\DC\...` 为历史笔误，现行路径是 `C:\Users\Administrator\...`**。平台记忆只作旁证，冲突时以 docs + git 为准 | 回执引用至少 3 条与你任务相关的记忆条目 |
| **T-0.9** | **激活技能**：本项目 **37 个**技能全部在 `.trae/skills/`（已入 git）。**激活方式 = 直读 `.trae/skills/<name>/SKILL.md`（以项目内版本为准，同名插件技能不替代）**。至少按场景激活：`zhaoren-watch-realtime`（watch 实时化）、`zhaoren-realdevice-adb-test`（真机 adb）、`wx-cloud-deploy`（部署）、`zhaoren-frequent-flows`（门禁/上传/push/nosql）、`zhaoren-audit` + `miniprogram-audit` + `mp-pre-release-audit`（提审）、`zhaoren-experience-sedimentation`（沉淀）、`zhaoren-handoff-prompt`（换代交接）、`zhaoren-notice-latency`（通知时效）、`zhaoren-ops`（运维坑）、`powershell-windows-traps`（PS5 陷阱）、`cloud-backup-restore`（备份） | 回执声明「已加载 X 个技能」并点名 |
| **T-0.10** | **回执格式固定**：输出清点表 `| 编号 | 原文要点(≤20字) | 我的理解/落点 | 状态(接收/存疑/不符/缺失) |`。**清点范围 = T-0.1~T-0.11（11）+ C-3.1~C-3.12（12）+ C-4.1~C-4.12（12）+ E-6.1~E-6.12（12）= 47 条**；§1、§2、§5 为参考索引段、§7 的 T-7.x 只需声明已读，**均不作清点项**。清点完成后**停下等我派活** | 表内编号数 = 47 |
| **T-0.11** | **云端只读复核（开工第一件事）**：用 `node scripts/tcb-exec.js`（JSON 走 `$env:TEMP` 文件）`find admin_config {_id:'global'}`，只投影 `watch_enabled/watch_notices_enabled/watch_demand_enabled/watch_kefu_enabled/watch_fallback_poll_sec`，与 §2「灰度末态」比对；**不一致 → 先报告再动，禁自行改键**。CLI 部署/上传前置 = IDE 已扫码登录；报 `code 10 需要重新登录` / `41001` 即停手请我扫码，**禁改走 tcb CLI 旁路**（`admin-action` 含 `cloud.openapi`，tcb 部署会把运行时改成 Nodejs20） | 贴回读 JSON + 登录态结论 |

---

## §1 项目身份（参考用，非清点项）

- 技术栈：**微信原生小程序**（`miniprogram/`，含 `pages-v2` 分包 `pkg-low`）+ **腾讯 CloudBase**（`cloudfunctions/`）+ 后台 `admin-web`（HTTP 网关云函数）+ `admin-web-frontend`（Vite）。
- `cloudfunctions/` 下 **22 个目录 = 21 个云函数 + 1 个 `_shared` 规范源**。云函数：`admin-action`、`admin-web`、`blog-action`、`demand-match`、`demand-publish`、`evaluation-submit`、`home-action`、`im-conv`、`im-send`、`init-db`、`order-action`、`order-create`、`order-timer`、`partner-action`、`partner-apply`、`payment-mock`、`safety-report`、`user-login`、`zz-openapi-probe`、`zz-seed-orders`、`zz-warmup`。
- **`zz-*` 三个函数：禁部署、禁改动、禁调用**（含 CLI 与控制台测试），除我在当轮点名（`zz-seed-orders` 造数会写生产库、`zz-warmup` 会刷用量）。
- 业务定位：成都试点的非标劳务撮合（陪诊 / 陪伴 / 跑腿类），发布者 + 耍伴双角色。
- 金额口径：一律**整数分**（10.00 元 = 1000 分），禁浮点。
- 支付：本期**全量模拟支付**（`mock_payment_enabled=true`、`real_pay_enabled=0`；payment-mock 云函数，订单/流水打 `is_mock=true`，收银台必须提示「模拟支付，不产生真实扣款」）。这是**现行正式口径**，不是缺陷。

## §2 本会话基线（参考用，非清点项 —— 但 §7 待办依赖本节）

**P3-73「watch 实时化」阶段3 全景（唯一进行中的主线）**

| 批次 | 内容 | 状态 |
|---|---|---|
| 3a | 计费/用量对比 | **判 go，但为「解析口径估算」非实测**：单会话 1080→420 次/时（−61%）、非敏感 750→90（−88%），月水位 45.5 万→≈17.7 万；详见 `docs/specs/realtime-watch-design.md` §11.7。限定：无真实流量、套餐用量页白屏、watch 连接单价未核 |
| 3b | `order_main` 点 | **用户拍板跳过**（watch 无字段投影 → 会把整单文档含 `fund`/`service_address`/联系人推给客户端）；留待「轻量投影集合」方案评估 |
| 3c | 消息中心 `system_notice`（信号式 + `limit 1`） | **真机 PASS**：t1+1.53s 上榜；键回 0 的验收②待补 |
| 3d | 需求详情 `demand`（信号式，仅发布者） | **真机 PASS**：弹窗 T1+1.31s；同会话二次写入不重弹；跨页重进不重弹（`once:owner_prompt` 持久锚）；键回 0 的验收②待补 |
| 3e | 客服页 `im_message`（数据式） | **真机 PASS（v1.6.83）**：到达 ≤0.89s；上翻历史 68s 滚动不变；切后台回前台 T1+1.18s；断网 30s 恢复 T+8.38s；键回 0 后 T1+17~21.7s（20s 轮询档） |
| 3f | 兜底降档 + 水位复测 | 静态核验 4 落点全覆盖（`chat.js` L444 / `notices.js` L69 / `demand-detail.js` L174 / `kefu.js` L104）；水位复测按用户裁定「调用量按需调整，不过度考虑用量」**不作阻断** |

**当前灰度末态（2026-12-27 只读回读 `admin_config.global`）**：
`watch_enabled`=`1`、`watch_notices_enabled`=`1`、`watch_demand_enabled`=`1`、`watch_kefu_enabled`=`0`、`watch_fallback_poll_sec` **未设 → 代码默认 60s**（`config_schema.js` def=60，min5/max600）。
→ **待 2026-12-28 17:25 CST 统一回 0** 并复跑 notices/demand 的验收②（见 T-7.1）。

**其它基线**：
- 体验版 **v1.6.83**（TOTAL 924.9 KB / 947,106 B；main 707.8 / pkg-low 204.4；承载代码 `8448905f`）；回退 = mp 后台重传 v1.6.82（923.6KB / 945,734B / `2bdb3b08`）。
- `admin-action` 云端：Nodejs16.13 / 超时 20s / 内存 256MB / 最近部署 `success 55 files 142.8KB`（2026-12-27，承载 `8448905f`，回滚 = `git checkout d9006b35 -- cloudfunctions/admin-action` 后重部署）。
- REGISTRY 编号 0~330（**缺 #323，历史断号，禁补号禁重排**）；`#330` **单行同时覆盖 3c/3d/3e**（未新增 3e 独立行）；`| 待验证 |` 严格匹配 0 条、**状态列以「待验证」开头 15 条**（#150/182/183/228/230/231/232/233/234/235/236/237/246/320/321，均带注记，多为陈旧待订正，**不构成新任务起步清单**）。
- 技术债未闭合 **4 项**：P3-46 / P3-60 / P3-72 / P3-73（P3-72 已移出「提审前清零」，改为「接真实支付前」阻断）。
- 规则字节配额：inject **18857B / 目标 19456B / 硬顶 30720B**，余量 **599B**，max§ **48**。**新增常驻规则前必须先下沉等量旧条**（`[QUOTA]`/`[L0-HEADROOM]` 门禁）。**注意：规则字节配额 ≠ CloudBase 资源配额**——后者见 C-4.13。
- 今日提交链（新→旧，当日共 **15** 个提交，完整列表用 `git log --since="2026-12-27 00:00"`）：`7e8b0e75`(docs 沉淀·技能与记忆) → `9b4a33da`(3e/3f 真机落盘) → `8448905f`(3e 代码 5 文件) → `d9006b35`(3c/3d 真机落盘) → `7bd82926`(体验版 v1.6.82) → `2bdb3b08`(3c/3d 部署+开闸) → `245f8b0a`(REGISTRY #330 / HANDOFF H-Z-1.12 / CHANGELOG 续七) → `6462d103`(3c/3d 代码)。
- 一次性定时提醒（2026-12-28 17:25 CST，Schedule ID `9056cf3d`）已确认存在且 Active；新任务可用 Schedule 列表核对，查不到则以 T-7.1 为唯一依据手动执行。

## §3 约束（C-3.x，全部硬性）

| 编号 | 约束 | 依据 |
|---|---|---|
| **C-3.1** | **最小改动**：单次默认 ≤3 文件 / ≤30 行，超出先停下问我；我让改 A 不得顺手改 B；禁止重写整文件/整页。**门禁脚本与 baseline 文件不得为「让门禁变绿」而放宽**（如 `check-silent-catch --write`、`dangling-class-baseline.json`）；确需更新 baseline 须先给我 diff + 理由 | core §1 |
| **C-3.2** | **`// @VERIFIED` 代码神圣**：内部逻辑禁改；确需改须说明理由 + 向后兼容方案 + 我书面批准。**watch 类改动已获豁免口径**：@VERIFIED 页面只允许「追加 watch 启动/关闭 + 兜底取模」，业务函数体零改（H-C-3.2）。**真机 PASS 后必须主动提醒我加 `// @VERIFIED <日期> 已真机验证：xxx`** | core §2 |
| **C-3.3** | **先说后做**：动手前必须给【根因定位（文件:行号）】【改动清单】【影响面（对照 REGISTRY）】【风险等级】，批准后才写文件 | core §3 |
| **C-3.4** | **高危必停问**：`app.json`/`app.js`/`app.wxss`/`project.config.json`/`project.private.config.json`/`sitemap.json`/`ext.json`、公共组件、`utils/`、`request` 封装、登录态/token、全局状态、接口字段、云函数、集合、缓存 key、基础库、插件、分包、渲染引擎、npm、登录/授权/支付/订阅消息/上传下载/定位链路 | core §3 |
| **C-3.5** | **业务红线（附录A，不得违逆）**：订单 13 态状态机与合法流转；超时口径（S1 15min / S0 30min / S3.5 24h / S5 48h 默认 4 星）；信用分 800 起 / 1000 满 / 600 及格 / 400 冻结线（<600 禁下单、禁接单）；四确认 8 位与「单项变更被接受即该项双方确认」；四确认前 IM 仅系统模板；AA 不代收 + 承诺书勾选；金额整数分；模拟支付；紧急求助不接真实报警；18-22 岁单笔 ≤200 元；场景白名单以 `admin_config.scene_list` 为准（实测 10 个：W1/W2/W3/W4/W7/W8/W9/W10/W11/W12）；超时未评价默认 4 星 | core 附录A |
| **C-3.6** | **数据库安全规则改动须我单独授权**：`order_main` / `system_notice` / `demand` / `im_message` 四条**已在控制台改为安全规则模式**（`im_message` 为 2026-12-22 配置；另三条为 2026-12-27 我在当轮明确授权 AI 执行，H-Z-1.10 只覆盖这三条）。四条规则原文与回滚见 `docs/specs/realtime-watch-design.md` §11.3（L159~L170）。**AI 不代改控制台**，除我在当轮明确授权 | spec §11.3 + H-Z-1.10 |
| **C-3.7** | **AI 不代点的动作**：提审提交、加购、真实支付。**已授权**：commit / push / 体验版上传（守 §44 同通道核 SHA）。**禁 `push --force`、禁 `push --mirror`、禁改写已推送历史**；提交只允许按路径 `git add <path>`，**禁 `git add -A` / `git add .` / `git commit -a`** | freeze §3 |
| **C-3.8** | **未授权需求禁止开工**：B2/D 类未批准需求、`order_main` watch（除非新方案获批准）、CMS 产物（`docs/CMS/20261218` 的 4 个 `D` + 5 个 docx + `20261222/`，由我自行提交）——任何代码/配置/提交/删除动作一律禁止 | H-Z-1.5 / H-Z-3.7 |
| **C-3.9** | **假修复黑名单**：try/catch 吞异常、`setTimeout` 加大延时盖时序、注释掉代码/加 return 跳过、`wx:if`→`hidden` 绕过渲染、反复 `setData` 空对象试错；连续 2 次未解决必须停手上报（现状 + 已排除 + 需要我提供什么） | core §7 |
| **C-3.10** | **收尾必交**：变更清单 + 回归验证清单（表格，分「你可在开发者工具自证」与「必须我真机/人工验证」）+ 需我手动操作项；禁止以「已完成 / 应该没问题」收尾 | core §6 |
| **C-3.11** | **禁止任何会不可恢复删除用户资产的 git 动作**：`git clean -fd/-fdx`、`git checkout -- .`、`git restore .`、`git stash`、`git reset --hard` 一律禁止（工作区 5 个 docx 与 `20261222/` 未入 git，一条命令即永久丢失） | 本稿 T-0.4 |
| **C-3.12** | **云端破坏性动作一律先停问**：`tcb fn delete`、触发器停用/新建（禁双份触发器）、集合索引变更、`init-db` 写操作 / seed 落生产、批量数据删除。造数只用 `scripts/test-order-tool.js` 夹具，清理按 `_id` 点名并回读 | core §30 + §43 |

## §4 约定与工具链（C-4.x）

**先设一次环境变量（每条 PowerShell 命令前都要重设，shell 状态不跨调用保留）**：

```powershell
$cli = "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"
$env_ = "cloud1-d9gkefwcp5c777088"
$proj = "c:\zhaoren"
```

| 编号 | 约定 | 关键命令/口径 |
|---|---|---|
| **C-4.1** | 开发循环：改 → `node --check` → `npm run verify:offline; "EXIT=$LASTEXITCODE"`（EXIT=0）→ commit（**业务代码 / docs 台账 / 测试基础设施三类隔离**）→ push（核 SHA） | 见 C-4.7 |
| **C-4.2** | 云函数部署走 **DevTools CLI 串行**，且 **CLI 3.8.5 必须三参数齐全** `--env` + `--names` + `--project`：缺 `--env` 报 `Missing required argument: env`，缺 `--project` 报 `Error: 缺失参数 'project / appid' (code 31)` | `& $cli cloud functions deploy --env $env_ --names <fn> --project $proj --remote-npm-install` |
| **C-4.3** | `admin-action` 含 `cloud.openapi` → **禁 tcb CLI 部署**，只能 DevTools CLI（zhaoren-ops #14）。部署后**双回读**：`tcb fn detail <fn> -e $env_`（须仍 Nodejs16.13 / 超时 20s）+ 内容级 `tcb fn code download <fn> <dest> -e $env_`（**位置参数，无 `--dir`；文件直落 dest 根下**）后 grep 逐字比对。示例：`$dest="C:\zhaoren-bak\tmp-readback\<fn>-20261228"; New-Item -ItemType Directory -Force $dest` | 技能 `wx-cloud-deploy` |
| **C-4.4** | 体验版上传必须带 `--desc`（缺则 `Missing required argument: desc`）；上传后同步三处：`docs/deploy-log.md`、`docs/tech-debt-inventory-20261123.md` 头部体验版行、`docs/CHANGELOG.md`（否则 `[COUNT-DRIFT]`）。**CHANGELOG/DEPLOY-LOG 行内链接一律 `file:///c:/zhaoren/...` 绝对形式**（H-Y-3.5） | `& $cli upload --project $proj -v 1.6.x --desc "..."` |
| **C-4.5** | `cloudfunctions/_shared/` 是规范源：改动后必须跑对应 `sync-*.ps1` 并复检 `SHARED SYNC ALL OK` | `node scripts/check-shared-sync.js` |
| **C-4.6** | 云端 DB 读写统一用 `node scripts/tcb-exec.js <commands.json>`（JSON 走 `$env:TEMP` 文件 + spawnSync 数组传参），**禁止在 PS5 里手写含引号 JSON**；`find` **不支持 `orderBy`**（用 `sort:{created_at:-1}`）；`nosql execute` 单次 5~7s **禁作时延基准** | 技能 `zhaoren-frequent-flows` |
| **C-4.7** | push 绕代理：先 `git -c http.proxy=http://127.0.0.1:7897 -c https.proxy=http://127.0.0.1:7897 push`，失败再试 **7890**；两端口都失败即停手报告，**禁改推送方式后仍宣称已推送**。判成功**必须同通道** `git ls-remote origin master` == 本地 HEAD（§44），禁凭 exit code | 本会话实测 7897 可用 |
| **C-4.8** | 真机 adb（Android）通则：**真机点击/滚动一律我手动**；AI 仅可做 ⓐ只读截屏 ⓑDB 取证 ⓒ带前台校验的单次 adb tap（先 `dumpsys window` 取 `mCurrentFocus` 并命中 `com.tencent.mm.*AppBrand`，命中后才 `input tap`，两者用 `&&` 串成**一条** shell 命令）。时延类测试手机操作全交我；连续 2 次盲点错即停手 | 技能 `zhaoren-realdevice-adb-test` §0/§5/§9 |
| **C-4.9** | 新增门禁脚本必须**双挂载**：`verify` + `verify:offline`（部署相关才加 `predeploy`）；仅挂 `npm test` 视为无效 | `scripts/check-gate-mounts.js` |
| **C-4.10** | 台账长行（FUNCTION-REGISTRY / deploy-log / CHANGELOG 表格）**追加禁 Edit 匹配长行**，用：`$p='docs/CHANGELOG.md'; $row='<整行内容>'; [System.IO.File]::AppendAllText($p,$row+"`r`n",(New-Object System.Text.UTF8Encoding $false))`；行内小改用唯一短子串 Edit；改后 `git --no-pager diff --numstat` 核对（纯新增预期 `+1/-0`）。表头后插行时 `new_string` 必须原样带回下一行行首，防「吃下一行」 | 技能 `zhaoren-experience-sedimentation` |
| **C-4.11** | 含中文的 `.ps1` 必须 UTF-8 **带 BOM**（复检前三字节 `EF BB BF`）；`.json`/`.md` 用 **UTF-8 无 BOM** | `scripts/check-ps1-bom.js` |
| **C-4.12** | 备份：`.predeploy/manual-backup.ps1`（须 `confirm:true`），产物落 `C:\zhaoren-bak`；六通道核对见 `docs/runbooks/backup-restore.md` | 技能 `cloud-backup-restore` |
| **C-4.13** | **CloudBase 资源配额门控**：配额余量不足 **1 万** 时，禁并行触发部署 / 触发器变更 / 备份重跑；**并行只允许只读核查**（freeze §3，与 C-4.2 的「函数串行部署」是两条独立约束） | freeze §3 |

## §5 资产索引（参考用，非清点项；全部已入 git）

**规则四件 + 全文归档**：`.trae/rules/project-rules-core.md`（常驻 §0–§9 + 附录A）、`.trae/rules/project_rules-20261013.md`（索引/区间）、`.trae/rules/zhaoren-release-freeze.md`（真值优先级/开工顺序/冻结约束）、`.trae/rules/miniprogram-config-guard.md`（配置守卫）、全文归档 `.trae/documents/project-rules-full-20261029.md`（161KB，按 `^## N.` 检索）。

**项目记忆**：`c:\Users\Administrator\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md`（215 行）；跨项目 `c:\Users\Administrator\.trae-cn\memory\user_profile.md`。

**技能 37 个（`.trae/skills/`）**：`admin-web-cdp-automation`、`admin-web-remote-access`、`admin-web-write-ui-pattern`、`cloud-backup-restore`、`cloud-console-test-driver`、`cloud-entry-contract-test`、`cloud-function-split`、`error-message-tracing`、`mini-a11y-perf-check`、`mini-interaction-motion`、`mini-ui-beautify`、`miniprogram-audit`、`miniprogram-automation-test`、`miniprogram-entry-reachability`、`mp-pre-release-audit`、`mp-privacy-release`、`mp-reason-input-fullchain`、`powershell-windows-traps`、`reference-ui-redesign`、`tcb-readback-verify`、`wechat-cloudfunction-deploy`、`wx-cloud-deploy`、`wxapp-ui-polish`、`zhaoren-audit`、`zhaoren-auto-accept-test`、`zhaoren-config-sync`、`zhaoren-desktop-control`、`zhaoren-experience-sedimentation`、`zhaoren-frequent-flows`、`zhaoren-handoff-prompt`、`zhaoren-notice-latency`、`zhaoren-ops`、`zhaoren-perf-baseline`、`zhaoren-realdevice-adb-test`、`zhaoren-report-evidence-review`、`zhaoren-tech-review`、`zhaoren-watch-realtime`。

**台账（docs/）**：`FUNCTION-REGISTRY.md`（#0~#330，缺 #323）、`CHANGELOG.md`、`deploy-log.md`、`tech-debt-inventory-20261123.md`（现行唯一技术债）、`HANDOFF-20261227.md`（最新增量）、`docs/session-log/`（40 个会话存档）、`docs/specs/realtime-watch-design.md`（watch 设计稿 §11）。

**runbooks（29 个）关键**：`deploy.md`、`troubleshooting.md`、`backup-restore.md`、`ops-runbook.md`、`pre-release-filing-checklist.md`、`release-zero-checklist.md`（§4 = 提审前清零清单正文）、`mp-backend-check-20261227.md`、`ios-device-acceptance.md`、`key-rotation.md`、`real-device-capability-sop.md`。

**脚本**：`scripts/` 共 **104** 个文件；高频：`tcb-exec.js`（云端 DB 读写包装）、`reconcile-funds.js`（资金对账，默认只读）、`test-order-tool.js`（夹具造数/清理）、`check-rules-size.js`、`check-tech-debt-header.js`、`check-handoff-coverage.js`、`verify-attest.js`、`check-silent-catch.js`。

**单测**：**92** 个测试文件（`cloudfunctions/_shared/*.test.js` **72** + `scripts/*.test.js` **20**）/ **1325** 用例。

**`cloudfunctions_baseline/`**：门禁对照基线（11 个已跟踪 `.js`）。**只读**：禁改、禁部署、禁当作恢复源、禁同步进去。

**资产继承契约（必须遵守）**：不得「重新发明」本项目已有约定——凡遇部署 / 真机 / 门禁 / 通知 / 实时化 / 提审 / 沉淀类问题，**先加载对应技能并按技能流程执行**；技能与台账冲突时以台账 + 代码实测为准，并当场订正技能（走 `zhaoren-experience-sedimentation`）。

## §6 经验教训（E-6.x，每条都是本会话血证，别再踩）

| 编号 | 结论 |
|---|---|
| **E-6.1** | **时延基准 = 写库返回时刻（CLI 返回 T1）**，不得用 CLI 启动前时刻（单次 1.8~7s 自带开销会把秒级误判成 6~9s）；**抓帧必须先起帧再写库**，若抓帧晚于写入，结论只能写「上界 ≤N s」并重做一次 |
| **E-6.2** | **页面身份以页头 + 底部按钮特征核对**（需求详情 = 「修改需求 / 取消需求」；订单详情 = 「紧急求助 / 安全报备」），**我的口述不作放行依据**；不符即当轮作废重进 |
| **E-6.3** | **「我的需求」列表标题 = `demand.remark`「标题｜描述」首段**（`action_query.js` `split('｜')[0]`，兜底 `content_options[0]`），**不是 `title` 字段** —— 造数后列表搜不到先改 `remark` |
| **E-6.4** | **watch 接线五步**：①查询必须落在安全规则子集内 ②watch 只作触发器（300ms 防抖 → 调既有拉取函数）③生效期轮询按 tick 取模降为 `watch_fallback_poll_sec` ④`onError` 关 watcher 回原点位档（禁空 catch）⑤`onShow` 重建 / `onHide·onUnload` 关闭；「convId 后到」场景（kefu `openConv`）必须补建 |
| **E-6.5** | **watch 配置四层链**：`admin_config.global` → `config_schema.js` → `action_config_public.js` → `bootstrap.js` CLOUD_MAP → `config/index.js`；**缺键/非法一律 0（fail-closed）**；改配置**需重启小程序**（`getConfig` 进程内 5min TTL）；灰度**末态必须回 0** 且三段留痕（BEFORE / UPDATE 回执 nModified / AFTER） |
| **E-6.6** | **`order_main` 不走 watch**：watch 无字段投影 → 客户端拿到整份文档（`fund`/`service_address`/联系人）→ 隐私面扩大；要走必须先做「轻量投影集合」 |
| **E-6.7** | **安全规则不支持 `auth.openid in doc.<数组字段>`** → `im_message` 用**标量双字段 `p0`/`p1`** + 客户端 `_.or([{p0:'{openid}'},{p1:'{openid}'}])`（B' 方案） |
| **E-6.8** | **DevTools CLI 3.8.5 的部署/上传必带参数**：deploy 三件套 `--env / --names / --project`；upload 必带 `--desc`；`tcb fn code download` 是位置参数（无 `--dir`，文件落 dest 根下）。**CHANGELOG 续八/续九 里记的简化命令（无 `--env`/无 `--desc`）是台账笔误式简写，不可照抄**，以 `wx-cloud-deploy` 技能的三条完整命令为准 |
| **E-6.9** | **兜底降档四落点**：`chat.js` / `notices.js` / `demand-detail.js` / `kefu.js`；漏任何一个 = 该页仍在高位轮询，等于没降 |
| **E-6.10** | **通知写入有 3 份具名 `writeNotice`**（`order-action` / `im-send` / `partner-action`）**+ 1 处内联同构**（`admin-action/action_im_kefu.js` 直写 `system_notice`，type `kefu_reply`）；改去重键 / 覆盖字段必须这**四处一起核**。去重键必须 `id + '|' + created_at`，否则第二次同类事件被永久判「已展示」 |
| **E-6.11** | **测试数据按 `_id` 点名删并回读**（禁按标记位全量删）；`system_notice` 已读字段是 `read` 不是 `is_read`；`platform_event.order_id` 在 `payload.order_id` 里；夹具 15 分钟过期 |
| **E-6.12** | **指针现状**：`zhaoren-release-freeze.md` 3 处提到 HANDOFF —— L9/L28 是交接链（已指到 `HANDOFF-20261227.md`），L25 是 commit/push 授权细则（有意指向 `HANDOFF-20261213.md §0`）；**唯一过期指针在 `docs/AGENTS.md` L11（仍指 `HANDOFF-20261211.md`），未经我批准不得改**。台账/文档类改动也要过门禁：tech-debt 头部体验版行与指针不同步会触发 `[COUNT-DRIFT]` |

## §7 待办（T-7.x，含落点表）

| 编号 | 事项 | 谁做 | 现状/口径 |
|---|---|---|---|
| **T-7.1 ★最高优先** | **2026-12-28 17:25 CST 三键回 0**：`watch_enabled` / `watch_notices_enabled` / `watch_demand_enabled` → 0，三段留痕 | AI（执行）→ 我确认 | 到点先**只读回读**三键（T-0.11 同法），再**问我要不要执行**；我离线则只只读并提示，不擅自写库。回 0 后复跑 notices/demand 的**验收②**（键=0 恢复 10s 轮询档）→ 落台账 → `verify:offline` → commit → push（核 SHA） |
| **T-7.2** | P3-73 notices/demand 验收②（键回 0 后 10s 档到达验证） | 我（真机）+ AI 取证 | 3c/3d 的 ①②③ 只差②；体验版 v1.6.83 已含前端 |
| **T-7.3** | P3-73 剩余：`order_main` 轻量投影集合方案评估 | AI（评估）→ 我批准 | 未立项；未批准前禁止写 watch 代码 |
| **T-7.4** | `docs/specs/realtime-watch-design.md` §11.5 批次表是否补「3e/3f PASS」 | 我拍板 | 已问未答；未答复前不改 spec |
| **T-7.5** | 提审后台核对 B1/B2/B4：AI 侧 10 项已自证，待我回传 5 组截图（隐私指引 11 项 / 位置接口 / 域名+key 白名单 / 4 个订阅模板 / HTTP 网关） | 我（截图） | **B1 隐私指引仍是提审阻塞项**（`release-zero-checklist.md` §4.2 未闭环）。**编号全集出处**：`docs/runbooks/release-zero-checklist.md` §4 + `docs/session-log/20261227-ledger-truth-correction.md`（原始定义缺失处按 F1/F2/F4 口径映射） |
| **T-7.6** | B5 = `admin_web_key` 轮换 | 我批准 → AI 代 `config_set` | 待批准；建议排提审前最后一个部署窗口 |
| **T-7.7** | C4 提审前最终全量备份 | AI（批准后） | 须在所有配置/云函数冻结之后 |
| **T-7.8** | D2 提审前审计（`zhaoren-audit` / `miniprogram-audit` / `mp-pre-release-audit`） | AI + 我复核 | 须在最终包之后跑 |
| **T-7.9** | A3 iOS 真机验收（P3-46 等） | 我（需 iOS 设备） | 无设备；建议登记「不阻塞提审」，单子 `docs/runbooks/ios-device-acceptance.md` 已就绪 |
| **T-7.10** | 用量观察：3 日套餐用量对比；月用量逼近 50 万先报告再回退敏感态 10s→60s | 我 + AI | **禁自行回退** |
| **T-7.11** | 暂缓勿催：P3-60（计费/商务给 DEV_ENV_ID）、COS 异地备份 | — | 沿用旧稿 |

**上一版落点表（`docs/HANDOFF-20261227.md` 全编号；本表 27 条已逐条对账，未标作者全部继续有效）**

| 编号 | 现行状态 |
|---|---|
| H-Z-1.1 | **作废**（体验版基线 v1.6.81 已被 H-Z-1.13 取代，现为 v1.6.83，见 §2） |
| H-Z-1.2 | 有效（REGISTRY 编号订正至 #329；现上限 **#330**，3c/3d/3e 合并登记于同一行，未新增 3e 独立行） |
| H-Z-1.3 | 有效（A 类 26 单归档、reconcile 8 条历史 seed 登记、C2 放弃清理） |
| H-Z-1.4 | 有效（REGISTRY #327 通知时效 L0「已验证（部分）」） |
| H-Z-1.5 | 有效（CMS 产物由我自行提交，AI 禁动 → C-3.8） |
| H-Z-1.6 | 有效（水印清理 19 文件 27 行，源码 0 命中） |
| H-Z-1.7 | 有效（常驻规则未改，inject 18857B / 余 599B） |
| H-Z-1.8 | 有效（A1 支付口径 = 保持 mock 如实披露，P3-72 移出提审清零） |
| H-Z-1.9 | 有效（阶段3 立项 + 信号式为主 + 三条集合规则原则批准） |
| H-Z-1.10 | 有效（三条集合读规则已改，回滚见 spec §11.3） |
| H-Z-1.11 | 有效（3a 判 go 解析口径 + 用量基线 + 24h 观察；现推进为 §2 全景） |
| H-Z-1.12 | 有效（3c/3d 代码 6 文件 + 已部署 + 两键开闸） |
| H-Z-1.13 | 有效（体验版 v1.6.82 已上传；**当前基线已升至 v1.6.83**） |
| H-Z-1.14 | 有效（3c/3d 真机 PASS + 夹具清理） |
| H-Z-1.15 | 有效（3e/3f 真机 PASS + kefu 键回 0 + 三键待回 0） |
| H-Z-3.1 | **已完成**（A1 已拍板，见 H-Z-1.8） |
| H-Z-3.2 | 进行中（mp 后台核对，等我 5 组截图 → T-7.5） |
| H-Z-3.3 | 待批准（B5 key 轮换 → T-7.6） |
| H-Z-3.4 | 未做（C4 备份 → T-7.7） |
| H-Z-3.5 | 未做（D2 审计 → T-7.8） |
| H-Z-3.6 | 等设备（A3 iOS → T-7.9） |
| H-Z-3.7 | 进行中（P3-73 阶段3：3a go / 3b 跳过 / 3c 3d 3e PASS / 3f 核验；剩余 = 三键回 0 + 验收② → T-7.1 / T-7.2） |
| H-Z-3.8 | 持续项（用量观察 → T-7.10） |
| H-Z-3.9 | 暂缓（P3-60 / COS 异地 → T-7.11） |
| H-Z-4.1 | 有效（清理类决策须「量化 + 零改动」双证据） |
| H-Z-4.2 | 有效（编号订正只改归类口径，不改历史原文） |
| H-Z-4.3 | 有效（接收清点以 2026-12-27 稿基数 + 本稿 §2 为准；v1.6.80 相关断言一律作废） |

**收尾要求**：任何改动按 core §9 沉淀 —— `docs/CHANGELOG.md` 一行 + 对应台账（`FUNCTION-REGISTRY` / `HANDOFF` / `tech-debt` / `deploy-log`）+ 技能或项目记忆；**非代码类（纯咨询/评审/确认）会话另落 `docs/session-log/YYYYMMDD-<topic>.md`（目标｜结论｜证据｜改动与提交｜未决项｜下次入口 六段）**；单独 docs commit，`verify:offline` 绿后再推。

---

**现在请先输出 §0 的 T-0.10 清点表（47 条），然后停手等我派活。**

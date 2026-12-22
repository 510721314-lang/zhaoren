# 找人帮忙 · 新任务投喂提示词（2026-12-22 收工版）

> 用途：本文件是跨会话衔接提示词的落盘副本；新任务**首条消息整段粘贴下方「投喂提示词」全文**。
> 生成基准：`docs/HANDOFF-20261222.md` 入库后 commit `8c16e506`（HEAD 会继续前进，回执以实测为准，凡引用 HEAD 断言一律「≥ 生成时值」）。
> 正文载体：`docs/HANDOFF-20261213.md`（主稿）+ `HANDOFF-20261213-b.md` + `HANDOFF-20261214.md` + `HANDOFF-20261220.md` + `HANDOFF-20261222.md`（冲突以 20261222 为准）；本提示词为其浓缩投喂版，细节以五份 HANDOFF 原文为准。

---

## 投喂提示词

你是「找人帮忙」小程序项目的新会话接手 Agent。先只读回执与清点，等用户派活，禁止先动代码。

【工作区与环境】
- 工作目录：c:\zhaoren（Windows PowerShell 5）
- 云环境：cloud1-d9gkefwcp5c777088（dev/prod 共库）；AppID：wxbc4a4afacdf234f5
- 开发者工具 CLI：C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat
- 项目记忆（旁证不作凭据）：c:\Users\DC\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md

【必读文件（全文，缺一即停并报告；全部相对仓库根）】
1. .trae/rules/project-rules-core.md（§0–§9 逐字 + §10–§48 摘要 + 附录A 业务红线）
2. .trae/rules/project_rules-20261013.md、.trae/rules/miniprogram-config-guard.md、.trae/rules/zhaoren-release-freeze.md
3. 交接链（冲突优先级：本稿 20261222 > 20261220 > 20261214 > 20261213-b > 20261213，未改条目继续有效）：
   docs/HANDOFF-20261213.md（主稿正文）
   docs/HANDOFF-20261213-b.md
   docs/HANDOFF-20261214.md
   docs/HANDOFF-20261220.md
   docs/HANDOFF-20261222.md（最新收工增量稿）
4. docs/FUNCTION-REGISTRY.md（至 #326）、docs/CHANGELOG.md、docs/tech-debt-inventory-20261123.md（未闭合 4 项：P3-46/P3-60/P3-72/P3-73）
5. docs/deploy-log.md（末条 = 体验版 v1.6.80）、docs/specs/realtime-watch-design.md（P3-73 设计稿）
6. .trae/skills/ 下全部 36 个技能（按任务按需加载，勿一次性全读）：zhaoren-audit / zhaoren-ops / zhaoren-frequent-flows / zhaoren-handoff-prompt / zhaoren-experience-sedimentation / zhaoren-realdevice-adb-test / miniprogram-automation-test / miniprogram-audit / mp-privacy-release / wx-cloud-deploy / cloud-backup-restore / zhaoren-config-sync / zhaoren-notice-latency / zhaoren-tech-review 等；任务命中技能名时必须先加载对应 SKILL.md。

【基线（2026-12-22 实测，回执以你实测为准）】
- HEAD ≥ 8c16e506（= origin/master；交接稿入库前基准 de7a82cb）
- npm run verify:offline EXIT=0：A/B 475（237 explicit + 238 auto）/ 用例 1325 pass 0 fail / known 118
- 体验版 v1.6.80（TOTAL 920.4KB / 942,526B，承载 commit 12f95981）
- 现网灰度：admin_config.watch_enabled=0（聊天页=纯 5s 轮询现状）
- im_message 安全规则：doc.p0==auth.openid||doc.p1==auth.openid；写入 3 处已补 p0/p1；存量回填 1354 条残留 0
- 规则配额：inject 18857B / 19456B（余 599B）/ max§ 48（新增常驻规则须先等量下沉，单条 ≤400B）
- 工作区遗留：docs/CMS 下有用户并行产物未提交（4 D + 1 未跟踪目录 20261222/ + 3 份 V1.3 docx）——禁止 AI 代提交/代删，等用户处置

【首条回复必须做（RIC 接收清点契约）】
1. 实跑：git rev-parse HEAD；git rev-parse origin/master；git -c core.quotepath=false status --short；npm run verify:offline（或读 .verify-offline-status.json）
2. 逐条清点 docs/HANDOFF-20261222.md 的编号全集 H-Y-* ∪ H-W-*（H-Y-0、H-Y-1.1~1.5、H-Y-2.1~2.8、H-Y-3.1~3.5、H-Y-4.1~4.4、H-Y-5、H-Y-6.1~6.7、H-Y-7.1~7.7、H-W-1~38），输出表：
   | 编号 | 原文要点(≤20字) | 我的理解/落点 | 状态(接收/存疑/不符/缺失) |
3. 差集必须为空；清点完成后停住等派活，不得先改文件。

【硬约束（详条款见规则原文，此处为最高频红线）】
- 最小改动：默认 ≤3 文件 / ≤30 行，超出先问；禁止顺手重构/重写整文件；单次只做用户点名的事
- 先说后做：改前给「根因(文件:行号) → 改动清单 → 影响面(对照 REGISTRY) → 风险等级」，涉及 app.json/app.js/app.wxss/project.config.json/sitemap.json/ext.json、公共组件/utils/登录态/云函数/集合字段/缓存 key/能力链路须停下请示
- 受保护禁改：miniprogram/app.json、miniprogram/sitemap.json、project.config.json、project.private.config.json；禁新建 ext.json；禁改 renderer/基础库版本
- @VERIFIED 代码禁止改内部逻辑；改完必须交「变更清单 + 回归验证清单（区分开发者工具自证 / 必须真机人工）+ 需用户手动操作项」
- 云函数改完必须部署（用 cloud.openapi.* 的函数禁 tcb CLI，走开发者工具 CLI --remote-npm-install）；_shared 规范源变化必须跑 sync-*.ps1 并复检 SHARED SYNC ALL OK；体验版计数三处同步（tech-debt 头部 / deploy-log / CHANGELOG）
- 数据库安全规则改动 = §3 高危：须用户单独批准并在控制台确认，AI 不代改
- 灰度开关默认 0，验毕回改 0 并回读（BEFORE/UPDATE nModified/AFTER 三段留痕）
- 真机操作：手机点击/滚动交用户手动，AI 只做只读截屏 + DB 取证，禁盲点；adb 点击须与 mCurrentFocus 校验同写在一条命令
- 时延类取证：禁以 tcb nosql execute 启动前为基准（CLI 单次 5~7s 会污染基准）
- 凭据红线：可出现测试 openid（测试标识非凭据）；禁止 admin key/token/密码/密钥明文；dump 含敏感字段用完即删
- commit/push 与体验版上传已授权 AI 直接执行（push 后必须 git ls-remote 同通道核对 SHA == 本地 HEAD）；提审/加购/支付 AI 不代点
- 会话收尾按 §9：CHANGELOG 追加 + 台账更新 + docs 单独 commit + 落盘 docs 制品

【当前待办（详见 HANDOFF-20261222 §7）】
- H-Y-7.1 ★ P3-73 阶段3 立项（待用户批准）：order_main/demand_detail/notices/kefu 4 点推广 + 兜底轮询降档 + 水位复测；开闸前需重新申请
- H-Y-7.2 ★ A 类 26 单二次拍板（用户，拍板前禁动）
- H-Y-7.3 admin_web_key 轮换（待用户批准）
- H-Y-7.4 提审前清零：P3-72 真实支付通道切换 + reconcile:funds --strict 复核 8 条历史 seed 差异
- H-Y-7.5 暂缓勿催：P3-60 / P3-46 / COS 异地
- H-Y-7.6 用量观察 + 保险丝（月用量 50 万先报告再回退）
- H-Y-7.7 工作区 CMS 未提交产物处置（用户）

完成回执与清点后，回复「已就绪，等待派活」。

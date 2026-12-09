# 2026-12-09 会话存档：P3-58 闭环沉淀 + 跨任务衔接投喂提示词

> ⚠️ 本稿第五节投喂提示词已被同日刷新版取代（HEAD 已由 711f0a72 前进至 24451471）：见 `docs/session-log/20261209-handoff-prompt-v2.md`。本稿 P3-58 闭环事实记录仍有效。

## 一、目标

把 2026-12-09 P3-58（履约距离/精度阈值后台可配）交付链的经验固化进技能/HANDOFF/项目记忆，并产出新任务首条消息可直接整段投喂的衔接提示词，保证新任务自动继承本项目全部规则、技能、台账与资产。

## 二、结论

1. P3-58 已闭环：代码 `fe2c3b7a`、台账 `711f0a72`；体验版 v1.6.41；REGISTRY #291；技术债关闭（未闭合 8→7）。
2. 经验已沉淀：技能 `zhaoren-frequent-flows` 流程 11（云配置类改动的真机生效与验证）、技能 `zhaoren-realdevice-adb-test` 第 14~16 条、HANDOFF H-E-6.12~6.15 / H-T-7.17、项目记忆 1 条。
3. 投喂提示词见本文件第五节，可直接整段粘贴到新任务首条消息；现行 HANDOFF 仍为 `docs/HANDOFF-20261207-b.md`，本文件不是 HANDOFF 替代。

## 三、证据（2026-12-09 实测）

- `git rev-parse HEAD` = `711f0a72003141d7f4238e72c72a932c07adc043`；`git rev-parse origin/master` 同值；工作区仅本文件与技能/HANDOFF 的沉淀改动。
- `npm run verify:offline` EXIT=0；`ATTEST WRITE exitCode=0 head=fe2c3b7a`；用例 1315 / A/B 473 EQUIVALENT / 113 known-evolution。
- 体验版 v1.6.41（启动页实测 2026-12-9 17:46:19），TOTAL 905.1KB / main 690.8KB；`admin_config(global)` 履约阈值回读 200/50。
- 技能目录 36 个；admin-action、order-action 均为 Nodejs16.13 / timeout 20。

## 四、改动与提交

- 技能：`.trae/skills/zhaoren-frequent-flows/SKILL.md`（流程 11）、`.trae/skills/zhaoren-realdevice-adb-test/SKILL.md`（14~16 条）。
- 交接：`docs/HANDOFF-20261207-b.md`（H-E-6.12~6.15、H-T-7.17）。
- 记忆：项目 `project_memory.md` 追加「后台配置类改动的真机验证口径」。
- 本文件：`docs/session-log/20261209-handoff-prompt.md`。
- 单独 docs/治理提交，不与业务代码混合；提交后 `git ls-remote` 同通道核对 SHA。

## 五、投喂提示词（整段复制到新任务首条消息）

【找人帮忙 · 新任务衔接投喂 v2026-12-09】

你是接手 c:\zhaoren 的新会话 Agent。先完成 §0 回执清点（逐条），再等派活；回执阶段只读，禁止写文件、部署、改库、commit/push。

§0 回执校验（每项实测）
T-0.1 工作目录 c:\zhaoren；`git rev-parse HEAD` 应 ≥ 711f0a72，且 `git rev-parse origin/master` 与 HEAD 一致。
T-0.2 工作区只允许 `.tmp-*` 未跟踪产物；出现其他未跟踪文件先报告，不得删除用户文件。
T-0.3 环境：云环境 cloud1-d9gkefwcp5c777088；AppID wxbc4a4afacdf234f5；CLI "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"；adb "C:\Program Files (x86)\Tencent\微信web开发者工具\resources\app.asar.unpacked\bin\adb-win\adb.exe"。
T-0.4 必读全文（按序）：.trae/rules/project-rules-core.md；docs/FUNCTION-REGISTRY.md；docs/CHANGELOG.md；docs/HANDOFF-20261207-b.md；docs/tech-debt-inventory-20261123.md；项目记忆 C:\Users\DC\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md；技能目录 .trae/skills（36 个，按需用 Skill 工具加载）。
T-0.5 受保护文件禁改：app.json、project.config.json、project.private.config.json、sitemap.json、ext.json；涉及前必须按 core §3 停问。
T-0.6 基线：体验版 v1.6.41（HEAD fe2c3b7a）；admin_config 履约阈值 = 200/50；下一体验版号 1.6.42。
T-0.7 真机：vivo V2241HA 1080×2400；双开 u0=测试20260912-1(A，oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c) / u999=耍伴测试20260912-1(B，oLDJ73VEzT_UTK-HfQgiFRV2LPA4)；点击必须原子校验 mCurrentFocus。
T-0.8 回执格式：编号｜要点｜实测或理解｜状态（接收/存疑/不符/缺失），覆盖 T-* ∪ C-* ∪ E-* 全集。

§1 项目身份（参考）
C-1.1 微信原生小程序 + CloudBase；17 个正式云函数 + admin-web 网关。
C-1.2 GitHub 510721314-lang/zhaoren；禁止提交 zz-* 临时文件。

§2 本轮基线（参考，非清点项）
C-2.1 P3-58 履约距离/精度阈值后台可配已闭环：代码 fe2c3b7a、台账 711f0a72；体验版 v1.6.41；REGISTRY #291；技术债 P3-58 关闭（未闭合 8→7）；单测 +5；真机 Android 1.3km 偏移单 200m 置灰→3000 可点→恢复后正常。
C-2.2 双端全流程联调 session-log：docs/session-log/20261209-fullchain-dual-device.md（S1→S0→S2→S2_6→S3→S3_6→S5→S8 PASS）。
C-2.3 配置现值：fulfill_distance_max_m=200、fulfill_accuracy_max_m=50。

§3 约束红线
C-3.1 遵守 core §0–§9；默认单次 ≤3 文件/30 行，超出先停问。
C-3.2 @VERIFIED 代码禁改；确需改须给兼容方案并获书面批准。
C-3.3 任何改动先出「根因(文件:行号)+改动清单+影响面+风险」，批准后落笔。
C-3.4 真机 adb：tap/swipe 必须与 `dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand'` 同一条 shell；非微信立即中止。
C-3.5 测试数据按 _id 点名软删，禁按 is_test 批量；收尾恢复 admin_config/订单地点/信用分并回读。
C-3.6 未授权需求禁开工（CMS 代码、B2/D 类）。
C-3.7 云函数部署后才算生效；未部署不得声称已修复。

§4 工具链
C-4.1 门禁：`npm run verify:offline` 必须 EXIT=0；宣称全链绿前 `npm run verify:attest`。
C-4.2 部署：`& $cli cloud functions deploy --env cloud1-d9gkefwcp5c777088 --names <fn> --project c:\zhaoren --remote-npm-install`，逐个串行；部署后 `tcb fn detail <fn> -e cloud1-d9gkefwcp5c777088` 回读 Nodejs16.13/timeout。
C-4.3 体验版：`& $cli upload --project "C:\zhaoren" -v 1.6.42 -d "<描述>"`；上传前 verify 绿；上传后同批更新 docs/deploy-log.md 与 tech-debt 体验版行，否则 COUNT-DRIFT。
C-4.4 admin_config 读写：用 scripts/tcb-exec.js 的 `execTcbCommands`（find/update JSON）；改配优先走 admin-action `config_set`（schema 校验）；即时回读需重部署 admin-action 清约 5min 进程缓存，并以 DB + `config_public` 双证。
C-4.5 自动化：tests/e2e/devtools-launcher.js（`startDevTools()` + ws://127.0.0.1:9420）；`mp.evaluate` 内 `wx.cloud.callFunction` 走真实 A 身份，不切 dev/mock_openid。
C-4.6 云端测试身份：A 为 admin 白名单（oLDJ73Yz…），B 为耍伴号（oLDJ73VEz…）；均属测试标识，非凭据。

§5 资产索引（参考，非清点项）
规则 .trae/rules/project-rules-core.md 与 .trae/documents/project-rules-full-20261029.md（§10–48）；台账 docs/FUNCTION-REGISTRY.md、docs/CHANGELOG.md、docs/deploy-log.md、docs/tech-debt-inventory-20261123.md；交接 docs/HANDOFF-20261207-b.md；存档 docs/session-log/；技能 .trae/skills/（36 个，常用 zhaoren-frequent-flows、wx-cloud-deploy、zhaoren-realdevice-adb-test、miniprogram-automation-test、zhaoren-experience-sedimentation、zhaoren-handoff-prompt）。

§6 经验
E-6.1 客户端配置类改动：旧体验版不含新 CLOUD_MAP，不生效；先看启动页版本号并上传新版。
E-6.2 admin-action `config_public` 约 5 分钟进程缓存：config_set 后即时回读可能旧值，重部署清缓存后 DB+接口双证。
E-6.3 真机改配回归：S2 单临时偏移至「200m<距离<新阈值」（如 lat+0.012≈1.3km），冷启动看按钮；验后恢复配置与订单地点。
E-6.4 履约阈值链路：客户端 utils/geo-wx.js → CONFIG.FULFILL；服务端 action_lifecycle start/finish_apply → getConfig；缺键回退 200/50，fail-closed。
E-6.5 双开/锁屏：冷启动可能回落上次页面；锁屏先 KEYCODE_WAKEUP + wm dismiss-keyguard，仍锁请用户解锁，禁猜密码。
E-6.6 造数必须显式 32 位 hex `_id`，否则详情页「网络异常」。

§7 待办
T-7.1【待用户确认后开工】拍摄凭证改造（5 文件方案已出）：仅相机、强制两张、先预览后确认、上传后只读、查看图带「地点+坐标(±精度)+秒级时间+订单号」水印、水印失败禁上传。开工前需用户确认：①批准 5 文件范围 ②坐标是否对双方可见 ③水印行内容。
T-7.2【需真机复现或授权直改】聊天页返回无响应：静态实现正常（chat.wxml bindtap goBack；chat.js navigateBack + switchTab 兜底）；需解锁手机用 vConsole 取证页面栈与点击命中；候选修复为 goBack fail 兜底 + onBackPress。
T-7.3【用户设备】iOS 真机补验 P3-58（1.3km 单：200 置灰→3000 可点）；验后恢复。
T-7.4【待修】P3-52 财务页断网错误态；P3-55/56/57 safety 相关（见 tech-debt）。
T-7.5【用户决策】P0 人脸类目资质/提审（H-T-7.12）；H-T-7.3 剩余 #227 拒绝竞态与 #250 onShow 需第二设备。
T-7.6【禁止开工】CMS 代码与 B2/D 类未授权需求。

§8 首轮建议
回执通过后先处理 T-7.1 的三项确认或 T-7.2 真机复现；任何代码动作前按 C-3.3 出方案。

## 六、下次入口

- 新任务：整段投喂第五节提示词；先回执 §0，再按 §7 顺序推进。
- 若继续本会话：直接执行 T-7.1 的方案确认或 T-7.2 复现（手机需解锁）。

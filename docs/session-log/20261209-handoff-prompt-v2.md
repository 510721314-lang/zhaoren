# 2026-12-09 会话存档：新任务投喂提示词（刷新版 v2）

> 本稿第五节提示词取代同日 `docs/session-log/20261209-handoff-prompt.md` 第五节（V1）——V1 起草时 HEAD=711f0a72，本稿刷新至当前 HEAD=24451471，并按双专家评审修正 6 处。V1 的 P3-58 闭环事实记录仍有效。

## 一、目标

为新会话生成可整段投喂的衔接提示词，使无上下文的新 Agent 零偏差接手 c:\zhaoren；所有可核查值当场实测，投喂前走双专家评审与编号覆盖率核对。

## 二、结论

1. 投喂提示词已刷新至当前真值（HEAD 24451471、verify 1315 pass/0 fail、A/B 473 EQUIVALENT/113 known、技能 36、REGISTRY #291、tech-debt 未闭合 7 项、体验版 v1.6.41、admin_config 履约阈值 200/50）。
2. 双专家评审：A 事实核验 26 项属实/0 不符（2 项实时云端值 admin_config 现值/测试单地点需新会话 tcb 回读）；B 完整性 17 通过/0 缺陷，6 项存疑已全部修正（★ 行补编号 T-7.7、凭据红线单列 C-3.8、项目记忆路径改 `<本机用户名>` 占位、safety.js 补函数锚点、H-T-7.6 四十余项 surfaced、回执口径澄清）。
3. 编号覆盖率 `check-handoff-coverage` 对上一版 36 编号 ALL OK（新增 T-7.7/C-3.8，未删任何旧编号）。
4. 现行 HANDOFF 仍为 `docs/HANDOFF-20261207-b.md`（唯一现行指针未变）；本稿是 session-log 存档，不是 HANDOFF 替代。**2026-12-09 修订**：HANDOFF 内 H-E-6.12~6.15 新旧同号重复已消除（旧条重编号为 H-E-6.19~6.22），基线同步至 v1.6.41/1315/19054B/#291/技能 36；下文「已知台账瑕疵」一条已随修订失效。

## 三、证据（2026-12-09 实测）

- `git rev-parse HEAD` = `244514713288e685f4c9a7efe1888e52dff1acfc`；`git rev-parse origin/master` 同值；`git status --short` 空（落盘前）。
- `npm run verify:offline` EXIT=0：`ℹ tests 1315 / ℹ pass 1315 / ℹ fail 0`；`A/B EQUIVALENT: 473 cases (237 explicit + 236 auto; 113 known-evolution)`；`ATTEST WRITE: exitCode=0 head=24451471`。
- 计数：`.trae/skills` 目录 36 个；`cloudfunctions` 下 17 正式云函数 + admin-web 网关 + 3 个 zz-* 探针/种子 + _shared；FUNCTION-REGISTRY 末行 `| 291 |`；tech-debt 表头「未闭合 7 项全貌」，表体 P3-46/52/53/54/55/56/57。
- 规则配额：`node scripts/check-rules-size.js` → inject 19054B/19456B，L0-HEADROOM 402B，max§ 48。
- 交叉核对：体验版 v1.6.41 在 deploy-log 与 tech-debt 头部一致；upload 时 HEAD fe2c3b7a；AppID wxbc4a4afacdf234f5（project.config.json L7）。
- 路径/行号实证：chat.wxml L6 = `bindtap="goBack"`；chat.js L660-666 = 栈>1 navigateBack 否则 switchTab 首页；safety.js 实位于 `miniprogram/pages-v2/pkg-low/safety/safety.js`，L392-418（_runSilentCountdown→triggerSos/showModal）、L406-439（onSilentCancel/_doCancelSilent）；bootstrap.js L37-39 CLOUD_MAP fulfill 映射；HANDOFF H-E-6.12~6.15 各出现 2 次（L122-125 新 / L126-129 旧）。
- 凭据扫描：草稿 grep password/token/secret/api_key/admin_key/credential/AKID 均 0 命中；openid 标注「测试标识非凭据」。

## 四、改动与提交

- 新增本文件 `docs/session-log/20261209-handoff-prompt-v2.md`。
- 给 `docs/session-log/20261209-handoff-prompt.md`（V1）标题下加一行失效指针，指向本稿。
- `docs/CHANGELOG.md` 追加一行。
- 单独 docs 提交，不与业务代码混合；提交后 `git ls-remote origin master` 同通道核对 SHA。

## 五、投喂提示词（整段复制到新任务首条消息）

【找人帮忙 · 新任务衔接投喂 v2026-12-09（刷新）】

你是接手 c:\zhaoren 的新会话 Agent。先完成 §0 回执清点（逐条），再等派活；回执阶段只读，禁止写文件、部署、改库、commit/push。

§0 回执校验（每项实测）
T-0.1 工作目录 c:\zhaoren；`git rev-parse HEAD` 应 ≥ 24451471，且 `git rev-parse origin/master` 与 HEAD 一致（本稿入库后 HEAD 会前进一步，回执以实测为准）。
T-0.2 工作区只允许 `.tmp-*` 未跟踪产物；出现其他未跟踪文件先报告，不得删除用户文件。
T-0.3 环境：云环境 cloud1-d9gkefwcp5c777088；AppID wxbc4a4afacdf234f5；CLI "C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat"；adb "C:\Program Files (x86)\Tencent\微信web开发者工具\resources\app.asar.unpacked\bin\adb-win\adb.exe"。
T-0.4 必读全文（按序）：.trae/rules/project-rules-core.md；docs/FUNCTION-REGISTRY.md；docs/CHANGELOG.md；docs/HANDOFF-20261207-b.md；docs/tech-debt-inventory-20261123.md；项目记忆 C:\Users\<本机用户名>\.trae-cn\memory\projects\-c-zhaoren--p2-f953b3c8ed7b028eaf39\project_memory.md（跨机按实际用户名折算；缺失属预期，以 docs 为准）；技能目录 .trae/skills（36 个，按需用 Skill 工具加载）。
T-0.5 受保护文件禁改：app.json、project.config.json、project.private.config.json、sitemap.json、ext.json；涉及前必须按 core §3 停问。
T-0.6 基线：体验版 v1.6.41（上传时 HEAD fe2c3b7a）；admin_config(global) 履约阈值 = fulfill_distance_max_m=200 / fulfill_accuracy_max_m=50（已回读确认）；下一体验版号 1.6.42；规则配额余量约 402B（inject 19054B / target 19456，写入 core 摘要前先跑 check-rules-size，余量不足先下沉）。
T-0.7 真机：vivo V2241HA 1080×2400；双开 u0=测试20260912-1(A，openid oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c，admin 白名单) / u999=耍伴测试20260912-1(B，openid oLDJ73VEzT_UTK-HfQgiFRV2LPA4)；均为测试标识非凭据；点击/滑动必须与前台校验同写一条 adb shell（grep mCurrentFocus 命中 com.tencent.mm.*AppBrand 才执行）。
T-0.8 回执格式：编号｜要点(≤20字)｜实测或理解｜状态（接收/存疑/不符/缺失），覆盖 T-* ∪ C-* ∪ E-* 全集（含 §1/§2/§5 段内 C-* 项，作理解确认）；实时云端值（admin_config 现值、测试单地点/状态）离线无法核验，须新会话 tcb 回读，先标「存疑/待回读」。

§1 项目身份（参考用，非清点项）
C-1.1 微信原生小程序 + CloudBase；17 个正式云函数 + admin-web 网关（cloudfunctions 下另含 3 个 zz-* 探针/种子目录，非部署函数）。
C-1.2 GitHub 510721314-lang/zhaoren；禁止提交 zz-* 临时文件；commit/push 与体验版上传 2026-12-06 起授权 AI 直接执行（push 仍守同通道 ls-remote 复核），提审/加购/支付等人工动作 AI 不代点。

§2 本会话基线（参考用，非清点项）
C-2.1 P3-58 履约距离/精度阈值后台可配已闭环：代码 commit fe2c3b7a、台账 commit 711f0a72；体验版 v1.6.41；REGISTRY #291；技术债 P3-58 关闭（未闭合 8→7）；单测 +5（3000 通过且 threshold_used=3000、精度100通过、0值回退拒绝、finish 两例）；真机 Android 1.3km 偏移单：200m 置灰 → 3000 变绿可点 → 恢复 200/50 + 原地点后正常。
C-2.2 双端全流程联调 session-log：docs/session-log/20261209-fullchain-dual-device.md（订单 e43e9e97… 走通 S1→S0→S2→S2_6→S3→S3_6→S5→S8，终态回读 status=S8/milestone.current=3/evaluation star=5/fund.paid_fen=3000；测试数据按 _id 软删）。
C-2.3 经验沉淀 commit 24451471：技能 zhaoren-frequent-flows 新增「流程11 后台配置类改动的真机生效与验证」；技能 zhaoren-realdevice-adb-test 新增第 14~16 条；HANDOFF-20261207-b.md 新增 H-E-6.12~6.15、H-T-7.17；项目记忆追加「后台配置类改动的真机验证口径」。
C-2.4 配置现值：fulfill_distance_max_m=200、fulfill_accuracy_max_m=50（恢复态，回读确认）；测试单 095202bd6b0673a10102abd67be1fbee 地点已恢复为「新南门美华大厦(盐道街)」30.649063/104.06688，status=S2。

§3 约束红线
C-3.1 遵守 core §0–§9；默认单次 ≤3 文件/30 行，超出先停问；最小改动，禁止顺手改无关项。
C-3.2 @VERIFIED 代码禁改；确需改须给兼容方案并获书面批准。
C-3.3 任何改动先出「根因(文件:行号)+改动清单+影响面+风险等级」，批准后落笔；禁扫射式修改、禁假修复（try/catch 吞异常/setTimeout 盖时序/注释跳逻辑）。
C-3.4 真机 adb：tap/swipe 必须与 `dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand'` 同一条 shell；非微信/小程序立即中止，禁离线盲点按。
C-3.5 测试数据按 _id 点名软删（$set is_deleted=true），禁按 is_test 标记位全量删；收尾恢复 admin_config/订单地点/信用分并回读。
C-3.6 未授权需求禁开工：CMS 代码、B2/D 类未授权需求一律不动代码与配置。
C-3.7 云函数部署后才算生效；未部署不得声称已修复；用 cloud.openapi.* 的函数禁用 tcb CLI 部署。
C-3.8 凭据红线：禁止在任何产物/对话中出现 admin key 明文、token、密码、云函数密钥内容；key 文件只写路径不写内容；测试 openid 属历史测试标识非凭据，可出现但须标注。

§4 工具链
C-4.1 门禁：`npm run verify:offline` 必须 EXIT=0（当前实测 1315 pass/0 fail、A/B 473 EQUIVALENT/113 known）；宣称全链绿前加跑 `npm run verify:attest` 核 exitCode/HEAD/24h。
C-4.2 部署：`& $cli cloud functions deploy --env cloud1-d9gkefwcp5c777088 --names <fn> --project c:\zhaoren --remote-npm-install`，逐个串行；部署后 `tcb fn detail <fn> -e cloud1-d9gkefwcp5c777088` 回读 Nodejs16.13/timeout。
C-4.3 体验版：`& $cli upload --project "C:\zhaoren" -v 1.6.42 -d "<描述>"`；上传前 verify 绿；上传后同批更新 docs/deploy-log.md 与 tech-debt 体验版行，否则 verify COUNT-DRIFT。
C-4.4 admin_config 读写：用 scripts/tcb-exec.js 的 execTcbCommands（find/update JSON）；改配走 admin-action config_set（schema 校验）；config_public 有约 5min 进程缓存，即时回读需重部署 admin-action 清缓存，并以 DB + config_public 双证。
C-4.5 自动化：tests/e2e/devtools-launcher.js（startDevTools() + ws://127.0.0.1:9420）；mp.evaluate 内 wx.cloud.callFunction 走真实 A 身份，不切 dev/mock_openid；造数 _id 必须显式 32 位 hex（crypto.randomBytes(16).toString('hex')），否则详情页「网络异常」。
C-4.6 推送判据：禁凭 exit code/空输出判成功，须 `git ls-remote origin master` 同通道核对 SHA==本地 HEAD。

§5 资产索引（参考用，非清点项）
规则 .trae/rules/project-rules-core.md 与 .trae/documents/project-rules-full-20261029.md（§10–48 全文）；规则索引 .trae/rules/project_rules-20261013.md；台账 docs/FUNCTION-REGISTRY.md（最新 #291）、docs/CHANGELOG.md、docs/deploy-log.md、docs/tech-debt-inventory-20261123.md（未闭合 7 项：P3-46/52/53/54/55/56/57）；交接 docs/HANDOFF-20261207-b.md（唯一现行）；存档 docs/session-log/；技能 .trae/skills/（36 个，常用 zhaoren-frequent-flows、wx-cloud-deploy、zhaoren-realdevice-adb-test、miniprogram-automation-test、zhaoren-experience-sedimentation、zhaoren-handoff-prompt）。
已知台账瑕疵（**已于 2026-12-09 修订消除**）：HANDOFF-20261207-b.md 内 H-E-6.12~6.15 曾与更早旧条同号（L122-125 为 2026-12-09 新增条目，L126-129 为同号旧条）；修订后旧条已重编号为 **H-E-6.19~6.22**，以 2026-12-09 新增条目为 6.12~6.15。

§6 经验（新会话最易踩，每条带结论）
E-6.1 客户端配置类改动：旧体验版不含新 bootstrap.CLOUD_MAP 就不生效；真机验证前先看启动页版本号，必要时上传新版（P3-58：v1.6.40 改配 3000 仍按 200 置灰，v1.6.41 立即变绿）。
E-6.2 admin-action config_public 约 5 分钟进程缓存：config_set 写库后立刻回读可能仍旧值；重部署 admin-action 清缓存，以 DB + config_public 双证。
E-6.3 真机改配回归标准动作：挑 S2 测试单临时偏移 location 到「200m<距离<新阈值」（如 lat+0.012≈1.3km），冷启看按钮态；验后恢复 admin_config 与订单地点并回读。
E-6.4 履约阈值链路：客户端 utils/bootstrap.js CLOUD_MAP → CONFIG.FULFILL → utils/geo-wx.js；服务端 order-action/action_lifecycle.js start_apply/finish_apply → getConfig() 取动态值（30s 进程缓存）；缺键/≤0/非法回退 200/50，fail-closed，threshold_used 记实际值。
E-6.5 vivo 双开/锁屏：冷启 `am start -n com.tencent.mm/.plugin.appbrand.ui.AppBrandUI00` 弹分身选择器（右 Ⅱ·微信 u999 约 device(751,2052)）；冷启后可能回到上次页面，需 back→我的→订单动态→查看→进行中→目标单；锁屏先 KEYCODE_WAKEUP + wm dismiss-keyguard，仍锁请用户解锁，禁猜密码。
E-6.6 verify 真值：宣称全链绿须实跑 verify:offline 看 EXIT；红先查 gitignore 残留与台账头部落后（体验版行/计数）再改码。

§7 待办（编号 + 谁做；最高风险时序单独成行 ★）
T-7.1【待用户确认后开工】拍摄凭证改造（5 文件方案已出，见 docs/HANDOFF-20261207-b.md §7）：仅相机、强制两张、先预览确认后上传、上传后只读、查看图带「地点+坐标(±精度)+秒级时间+订单号」水印、水印失败禁上传（不传原图）。开工前需用户确认：①批准 5 文件范围 ②坐标是否对双方可见 ③水印行具体内容。客户端改动需上传 v1.6.42 才生效。
T-7.2【需真机复现或用户授权直改】聊天页返回无响应：静态实现正常（pages-v2/chat/chat.wxml L6 bindtap goBack；chat.js L660-666 栈>1 navigateBack 否则 switchTab 首页）；属真机环境问题，需解锁手机用 vConsole 取证 getCurrentPages().length / 点击是否触发 / navigateBack 是否 fail / 顶部是否被状态栏胶囊遮挡；候选修复 goBack 加 fail 兜底 + onBackPress 拦截 + 扩大点击区。未复现不推荐盲改。
T-7.3【用户设备】iOS 真机补验 P3-58：1.3km 偏移单 200m 置灰 → 3000 可点；验后恢复配置与地点。
T-7.4【待修】技术债未闭合 7 项（详见 docs/tech-debt-inventory-20261123.md）：P3-52 admin-web 财务页断网错误态（前端 UI，可本地 CDP 复验，HANDOFF 建议首个正式任务）；P3-53 离线冷启身份/菜单丢失（待复现）；P3-54 发布页草稿箱入口被胶囊遮挡（待真机确认机型）；P3-55 free-sos 客户端状态缓存滞后（待复现）；P3-56 静默求助撤销与 silent_sos 在途竞态（miniprogram/pages-v2/pkg-low/safety/safety.js L406-439，onSilentCancel/_doCancelSilent 无请求序列保护）；P3-57 撤销确认弹窗期间倒计时继续走（同文件 L392-418，_runSilentCountdown 到 0 直接 triggerSos，showModal 期间不暂停）；P3-46 支付提醒订阅链 iOS 补验（待 iOS 设备）。另有 H-T-7.6 继承未闭合 40+ 项（正文见 docs/HANDOFF-20261122-b.md §7，开工前先过目）；P3-45 规则门禁按用户裁定暂缓（H-T-7.7）。
T-7.5【用户决策】P0 人脸类目资质/提审（H-T-7.12，提审唯一硬阻塞）；H-T-7.3 剩余 #227 拒绝竞态与 #250 onShow 恢复需第二台设备。
T-7.6【禁止开工】CMS 代码与 B2/D 类未授权需求（H-T-7.14）。
T-7.7【红线★】危险时序：新增 fail-closed 门禁必须「先发客户端再启用」；体验版上传与 tech-debt 头部体验版行须同批更新，否则 verify COUNT-DRIFT（H-T-7.13）。

§8 首轮建议
回执通过后，优先推 T-7.1 的三项确认（用户拍板即可开工）或 T-7.2 真机复现（手机需解锁）；任何代码动作前按 C-3.3 出方案并获批准。

## 六、未决项

- 实时云端值（admin_config 现值、测试单 095202bd… 地点/status）离线无法核验，须新会话 tcb 回读确认；回执标「存疑/待回读」。
- H-E-6.12~6.15 编号重复问题已于 2026-12-09 修订消除（旧条重编号为 **H-E-6.19~6.22**）；后续若再增删 H-E 条目，须同步技能/HANDOFF 交叉引用。

## 七、下次入口

- 新任务：整段投喂本文件第五节提示词；先回执 §0，再按 §7 顺序推进。
- 若继续本会话：直接执行 T-7.1 方案确认或 T-7.2 真机复现（手机需解锁）。

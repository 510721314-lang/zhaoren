# 健康时空（个人健康档案管理）测试与验收方案

| 项 | 内容 |
|---|---|
| 版本/状态 | v0.1 / **设计稿·未实施**（T-7 产出） |
| 日期 | 2026-12-29 |
| 依据 | [design.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-design.md) v0.2 §9.2；[api-contract.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-api-contract.md) v0.1；[admin-rbac.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-admin-rbac.md) v0.1；[compliance.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-compliance.md) v0.1；[frontend-ia.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-frontend-ia.md) v0.1；[data-model.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-data-model.md) v0.1；[decisions.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-decisions.md) v0.1（D-04/D-10 默认假设） |
| 阶段边界 | 仅设计；**不写测试代码、不跑真实云环境写操作、不部署、不上传体验版**；用例为实施阶段执行清单 |
| 评审记录 | 已 T-9 双专家终审（[review-report.md](file:///c:/zhaoren/docs/jiankang/personal-health-archive-review-report.md)） |

## 1. 测试策略与验证通道

| 层级 | 对象 | 手段 | 验证通道 | 判定 |
|---|---|---|---|---|
| L1 契约 | 各云函数入口 action 的入参/返回码/鉴权/幂等 | 入口层 mock 契约测试（对齐项目 `cloud-entry-contract-test` 风格；拦截 `wx-server-sdk` 无副作用断言） | 本地 Node 测试（`node`/`npm test`） | 全量 pass，纳入 `verify:offline` 挂载 |
| L2 规则单测 | 状态机流转、校验规则、错误码映射、密码学/脱敏工具 | 纯函数单测（`_shared` 风格） | 本地 Node | 合法/非法流转全覆盖 |
| L3 越权/隐私 | 本人隔离、同意/年龄门禁、直连拒绝、后台脱敏 | 契约测试 + 开发者工具 Network/Console + CLI 只读回读 | 本地 + 开发者工具 + CLI | 无越权成功、响应无敏感明文 |
| L4 端到端 | 上传→识别→校对→归档、知安问答、监测、反馈工单 | 开发者工具模拟器 + 真机（iOS/Android 各一遍；复用 `miniprogram-automation-test`/`zhaoren-realdevice-adb-test` 适用部分） | 开发者工具/真机/后台 | 逐条按 §2 表 |
| L5 后台 | 5 业务页 + 登录页、RBAC、审计、脱敏 | 后台人工走查 + 契约测试 + 抓包 | 后台（人工）+ 契约测试 | 逐条按 T-5 §11 |
| L6 非功能 | 成本/限流/降级/备份恢复/包体 | CLI 只读核算 + 演练 + 真机体积/性能 | CLI/后台/真机 | 可复算、有记录 |

**执行纪律**：
- 真值以实测/回读为准，禁止用「脚本 exit 0 / 空输出」判定通过；子进程超时、status=null、非零必须显式判败（core §6）。
- 自动化不能驱动 `showModal`/网络 mock/真后台的项标「真机必验」，不得伪称通过（§48）。
- 真机 adb 点击须同条命令校验前台为微信小程序窗口，禁离线盲点（core §5；`zhaoren-realdevice-adb-test` §0）。
- 不写真实健康数据到线上：测试用夹具数据 + `test_` 前缀/openid 白名单；`test_openids` 禁止混入真实 openid；清理按夹具前缀 + ID 点名（§43）。
- 提审/发布不跳门禁；截图/日志脱敏，不出现健康明文、手机号明文、密钥、演示口令（凭据不入库）。

## 2. design §9.2 全 14 条验收细化

> 列：序号｜验收项｜可执行步骤｜预期结果｜验证通道｜谁验

| # | 验收项 | 步骤（概要，实施时细化到用例 ID） | 预期结果 | 通道 | 谁验 |
|---|---|---|---|---|---|
| 1 | 未同意不落库 | 新用户登录 → 不勾 `record` 单独同意 → 尝试上传/建档/保存资料 → 查 `health_document`/`health_profile`/`health_metric` | 写操作返回 `CONSENT_REQUIRED`；健康数据集合无新增；通用问答可用（如开放） | 契约测试 + 开发者工具 + CLI 只读 | AI + 真机人工 |
| 2 | 单独同意版本/撤回 | 勾选 `record` 同意（独立于协议）→ 查看 `health_consent` 记录 → 我的-隐私撤回 → 再上传/编辑 | 有版本/时间/scope 记录且独立勾选；撤回追加记录（不覆盖历史）；撤回后写操作 `CONSENT_REQUIRED`，已归档资料只读可看 | 契约 + 开发者工具 + 后台/CLI 回读 | AI + 人工 |
| 3 | 直连/公开被拒 | 小程序端直接 `wx.cloud.database().collection('health_document').get()`；取原件直链访问 | 数据库权限拒绝；云存储非授权访问拒绝；仅云函数短时效 URL 可看 | 开发者工具 Console + CLI 只读 | AI + 人工 |
| 4 | 双校验/幂等 | 11 张图/单张 21MB/非图片格式提交；同 `client_request_id` 连点两次上传确认 | 前端/服务端均拒绝并给对应错误码；重复提交归并为同一任务（`replayed:true`），仅 1 条任务/资料 | 契约 + 开发者工具 + Network | AI |
| 5 | 失败重试/重拍/手动/取消 | 模拟识别失败 → `task_retry`（最多 3 次）→ 超限再重试 → `task_manual`/`task_cancel`；取消后再触发 worker 回写 | `failed→queued`（retry_count 累加、attempts 记录）；第 4 次 `INVALID_STATE`；手动生成 draft、取消终态不可操作；迟到回写被幂等忽略；**draft 经 `review_get`/`review_save` 后 `review_archive` 可归档** | 契约 + 开发者工具 | AI + 人工 |
| 6 | 待校对不进时间线 | 上传→识别完成进入 `pending_review` → 查看档案首页 → 双勾选 `review_archive` → 回看首页/详情/原件 | 待校对不出现在档案时间线；归档后出现且与原件/结构化正确关联；未勾选不能归档 | 开发者工具 + 真机 | AI + 真机人工 |
| 7 | 低置信/未知/类型切换/版本 | 识别结果含低置信 → 标未知保存 → 切换类型 → 切换回 → 编辑保存 → 查看原件 | 低置信有提示；未知保留 `unknown=true`；`draft_by_type` 保留草稿；版本+1、`source_version` 保留、原件未变 | 开发者工具 + 真机 | AI + 真机人工 |
| 8 | 知安问答风险/引用/反馈 | 分别构造 low/medium/high/emergency 问题；构造资料不足问题；点击反馈 | 各等级按 T-6 §6.1 输出模板；emergency 出紧急就医提示并生成 `safety_alert` 工单；资料不足不编造；回答含 AI 标识/参考来源/反馈入口 | 契约 + 开发者工具 + 后台 | AI + 人工 |
| 9 | 照片解读当次授权/不保存 | 无知同意发起照片解读 → 拒绝；同意后解读 → 不保存；再测保存 | 未同意拒绝（`PHOTO_CONSENT_REQUIRED`）；不保存不进核对/档案，原图按短留存删除；保存生成 `draft` 进核对 | 契约 + 开发者工具 + CLI 回读 | AI + 人工 |
| 10 | 日常监测三类/趋势/越界 | 新增血压/体重/血糖、趋势图、血糖按场景筛选、越界值/未来时间提交、更正、删除 | 三类可增改删并展示趋势（血压默认双线 U-07）；场景筛选生效；越界拒绝 `INVALID_PARAM`；同人同类型同时间幂等 | 开发者工具 + 真机 | AI + 真机人工 |
| 11 | 反馈工单闭环 | 用户提交反馈（F 号）→ 后台分派→回复→结单→用户查看；触发高风险系统工单（Q 号）处理 | 状态按 `pending→processing→replied→closed` 闭环；用户可见回复；系统工单可处理；每步审计落库 | 后台 + 小程序 + 契约 | AI + 人工 |
| 12 | 后台脱敏/审计 | 后台用户列表/详情/任务/工单抓包；执行冻结/解冻/角色变更/任务重试/工单操作；按操作人/对象查审计 | 手机号仅 `phone_mask`、无健康原文/原件 URL；每个写操作产生对应审计（事件号/操作人/对象/结果）；审计不可改 | 后台 + Network + CLI 只读 | AI + 人工 |
| 13 | 概览口径/费用 | 核对概览指标（活跃/归档/问答/费用）与数据库统计；构造 k<5 分组 | 指标口径符合 design §12.2；k 匿名 n<5 不出数；费用统计与实际调用/单价一致（估算口径标注） | 后台 + CLI 只读 | AI + 人工 |
| 14 | iOS/Android 真机 + 包体 + 回归 | iOS 与 Android 各真机跑拍照/相册、滚动、键盘、安全区、字体；查包体与既有业务回归 | 两端功能正常、无样式错位/遮挡；主包 <2MB、单分包 <2MB、总包 <20MB；39 页既有业务回归通过、不改 tabBar | 真机（人工）+ 开发者工具 | 你（人工） |

## 3. 契约与规则测试用例清单（实施时补 ID）

| 类别 | 用例要点 | 预期 |
|---|---|---|
| 鉴权 | 无 OPENID 调所有 C 端 action；冻结用户（`health_profile.status=frozen`）调 C 端 action；后台无会话/无角色调 health-admin | `UNAUTHENTICATED`/`FORBIDDEN`（冻结用户一律拒绝） |
| 本人隔离 | A 用户访问 B 的 document/task/metric/chat/ticket ID | `NOT_FOUND`/`FORBIDDEN`，不泄露存在性 |
| 年龄门禁 | `age_verified=false` 调建档/上传/归档 | `AGE_RESTRICTED` |
| 同意门禁 | 未授权/撤回后调写操作；照片解读未授权 | `CONSENT_REQUIRED`/`PHOTO_CONSENT_REQUIRED` |
| 状态机 | 合法流转全覆盖 + 非法流转（终态操作、跳转、超重试上限） | 合法成功；非法 `INVALID_STATE` |
| 幂等 | 同一 `client_request_id` 并发重复调归档/删除/反馈/结单/撤回 | 仅 1 次副作用 + 审计 1 条，返回原结果/`replayed:true` |
| 校验 | 文件数量/大小/类型；日期未来；指标越界；超长文本；缺字段 | 对应错误码，不落库 |
| 限流/预算 | 超日限次/预算阈值 | `RATE_LIMITED`/`BUDGET_EXCEEDED`，不调用模型 |
| 降级 | 模型不可用/超时 | `AI_UNAVAILABLE` 降级文案；档案/监测读不受影响 |
| 加密/脱敏 | 加密字段不落明文；日志/审计抽检；后台响应字段白名单 | 无明文手机号/健康值/密钥；仅脱敏字段 |
| 临时链接 | 过期后再访问原件 URL | 过期失效（≤300s） |
| worker 幂等 | 重复/迟到回写已取消/已归档任务 | 忽略，不覆盖终态 |

## 4. 异常与降级测试

| 场景 | 注入方式 | 预期 |
|---|---|---|
| 识别超时/失败 | worker mock 抛错/超时 | 任务 `failed` + 脱敏 `error_code`；可重试（≤3）/重拍/手动/取消；不影响其他资料 |
| 模型不可用 | 供应商 mock 503/超时 | 知安返回降级文案并保留反馈；识别失败可重试；档案查看/监测写入正常 |
| 预算熔断 | 配置日/月预算极低 | 达到阈值后问答/照片解读 `BUDGET_EXCEEDED`；不再调用模型；上传/阅读不受影响 |
| 网关超时（3s） | 后台 action 压测/慢查询 | 不超 3s；长任务异步入队；超时返回明确错误可重试 |
| 名单限流 | 连发超限请求 | `RATE_LIMITED` + `retry_after`；前端友好提示 |
| 撤回后并发写 | 撤回与编辑并发 | 以服务端顺序为准，撤回后写一律拒绝，不出现脏数据 |
| 迟到 worker 回写 | 取消任务后 worker 完成 | 状态保持 `cancelled`，资料按取消规则处理 |
| 断电/中断上传 | 选图后中断/重复确认 | 无孤儿任务；重复确认幂等归并 |

## 5. 成本与用量验算（假设 + 复算条件）

**原型基线（仅假设，非报价）**：
- 照片识别：¥152.16 / 942 次 ≈ **¥0.16/次**（原型样例）
- 知安问答：¥264.56 / 3,481 次 ≈ **¥0.076/次**（原型样例）
- 合计 ¥416.72（原型周期样例）

**验算公式（实施/上线前用真实单价与用量复算）**：
- 月识别成本 = 月识别次数 × 单次识别实际单价（按页/按 token 以供应商计费口径为准）
- 月问答成本 = 月问答条数 × 单条实际成本（含系统提示与上下文）
- 月总成本 = 识别 + 问答 + 存储/流量（另列）
- 熔断阈值：`model_budget_daily` / `model_budget_monthly`、单用户 `daily_chat_limit`（默认 50）/`daily_photo_limit`（默认 20）

**复算触发条件**：供应商报价到位、模型/计费口径变更、PoC 实测单次成本偏差 >20%、月用量超过预估 2 倍、或 E-§39 对账发现用量不一致。复算后回写 `health_config`、T-8 roadmap 与 T-10 决策包。

## 6. 备份与恢复演练（上线门槛）

1. 新增 11 个拟增集合同步进入 `init-db` 台账与备份清单（实施时）。
2. 上线前执行一次每日备份并核对备份清单含 `health_profile`/`health_document`/`health_consent`/`health_metric`/`health_ticket`/`health_audit_log` 等。
3. 在隔离测试环境做一次恢复演练：按备份恢复样本 → 查记录数与关键字段（密文可解密、原件 fileID 可定位）→ 记演练结果。
4. 恢复后复核集合数/索引/权限规则与生产设计一致；演练不触碰生产数据。

## 7. 门禁与报告要求（实施阶段）

- 每批提交前：`node scripts/check-doc-links.js`、`npm run verify:offline`（含新增契约测试挂载 `check-gate-mounts`/test manifest）；记录 EXIT 与 pass/fail 计数。
- 云函数入口契约测试须挂载进 `verify:offline` 测试清单（双挂：分类集合 + 测试基线数组，core §22）。
- 部署前跑 `zhaoren-audit` 并复核最新代码扫描报告（core §4）；部署后 `tcb-readback-verify` 回读 SHA/索引。
- 本设计阶段报告只登记设计文档门禁，不声称实现已通过。

## 8. 待确认项与风险

| 编号 | 事项 | 默认假设/责任方 | 落点 |
|---|---|---|---|
| TA-1 | 真实供应商单价与计费口径（按页/按 token） | 待 D-04 报价；PoC 后复算 | T-8/T-10 |
| TA-2 | 日/月预算数值与单用户限次 | 默认见 §5，用户拍板 | D-10/T-10 |
| TA-3 | 数值范围（血压/体重/血糖）与场景枚举 | 默认见 api-contract §4.1，产品/医学确认 | T-10 |
| TA-4 | 照片未保存短留存时长 | 默认 24h，法务确认（D-07） | T-6/T-10 |
| TA-5 | 自动化可覆盖边界（showModal/网络 mock/真后台） | 标「真机必验」，不伪称通过 | T-7 执行 |

**风险**：医疗健康数据泄露/越权（高，用例 #1~#3/#12 + 越权套件减轻）；AI 误答/急症漏报（高，#8 + 抽检 + 转工单）；费用超预算（中，§5 熔断/复算）；识别准确率不足（中高，#7 低置信/强制核对）；合规/类目审核不过（高，T-6 L-01~L-10 前置）；真机差异（中，#14 iOS/Android 各验）。

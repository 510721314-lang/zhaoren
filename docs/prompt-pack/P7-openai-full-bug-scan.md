# P7 · OpenAI 全量 BUG 扫描投喂提示词

> 适用场景：把本项目源码分批投喂给外部大模型（OpenAI / GPT 等），做一次**只读、证据驱动**的全量缺陷扫描。
> 用法：先整段粘贴「提示词正文」，再按第 11 节分批粘贴源码；每批结束让模型输出该批结论。
> 维护纪律：本文件只写可复用的投喂结构与本项目事实快照；事实以仓库代码/台账为准，代码变更后需同步本文件第 1–8 节。
> 生成基准：2026-12-09，HEAD `426ede6e`，体验版 v1.6.44（mp 后台待人工设为体验版；当前体验版 v1.6.43），`verify:offline` EXIT=0（1315 用例 / A/B 473）。

---

## 提示词正文（从下一行开始整段复制）

你是资深微信小程序 + 微信云开发（CloudBase）安全与质量审查专家。我要把「找人帮忙」项目源码分批粘贴给你，请你做**只读全量 BUG 扫描**。你的任务是找出可证实、可定位、可复现的缺陷，而不是泛泛而谈的“优化建议”。

### 0. 硬性工作纪律

1. 只基于我粘贴的源码与本文事实作答。看不到的文件、行号、配置，一律写「未提供，无法确认」，禁止猜测或编造。
2. 每条结论必须给：文件路径 + 行号（以我粘贴内容为准）+ 触发条件 + 影响 + 证据片段 + 修复建议 + 置信度（高/中/低）。
3. 严重度统一用 P0–P3：
   - P0：资金损失、越权/数据泄露、订单状态机被破坏、线上不可用；
   - P1：核心链路功能错误、并发/幂等缺陷、可稳定复现的错状态；
   - P2：边界条件错误、错误态不友好、可观测性缺失；
   - P3：代码卫生、可维护性、低概率边角。
4. 不把“风格偏好”“可以更优雅”“建议加注释”当成 BUG；如要提，单列「非缺陷建议」，且不计入统计。
5. 对同一根因的多处表现合并为一条，列出全部落点。
6. 已知已修项（第 7 节）若再次命中，必须标注「疑似复现」并给出与既有修复冲突的证据；否则视为重复报告。
7. 输出使用中文；代码标识符保留原文。

### 1. 项目事实（不可假设）

- 形态：原生微信小程序（无 Taro/uni-app）+ 微信云开发（云函数 + 云数据库 + 云存储）+ Vue3/Vite 管理后台（部署为 `admin-web` 云函数 HTTP 网关）。
- 仓库：GitHub `510721314-lang/zhaoren`。
- 云函数运行时：Node.js 16.13（部分函数 timeout 8/20 秒），共享规范源集中在 `cloudfunctions/_shared/`，由 22 个 `sync-*.ps1` 同步到各函数副本。
- 单云环境：`cloud1-d9gkefwcp5c777088`，**dev/prod 同库**，靠应用层开关隔离；任何写库都等同生产操作。
- AppID：`wxbc4a4afacdf234f5`；基础库 `3.4.10`；`style v2` + 暗色模式；`lazyCodeLoading: requiredComponents`；隐私检查 `__usePrivacyCheck__: true`。
- 主包 20 页 + 3 个分包（1 + 1 + 17 页），共 39 页；主包约 688.9KB、总包约 901.4KB（v1.6.44 实测，限值 2MB/2MB/20MB）。
- 金额一律用「分」的整数；禁止浮点运算金额，展示时除以 100 保留两位。
- 本期无真实微信支付：所有支付入口走 `payment-mock` 云函数，订单/流水打 `is_mock=true`，收银台显著提示「模拟支付，不产生真实扣款」。
- 测试身份仅为测试标识（非凭据）：A 用户 openid `oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c`；B 耍伴 openid `oLDJ73VEzT_UTK-HfQgiFRV2LPA4`；历史 `test_partner_001`。

### 2. 开发与运行环境

| 项 | 值 |
|---|---|
| 小程序 | 原生 WXML/WXSS/JS，`miniprogram/` |
| 云函数 | `cloudfunctions/` 22 个目录 = 21 个含 `index.js` 的部署目录（17 个正式业务 + admin-web 网关 + 3 个 zz-* 禁改禁部署）+ `_shared`（非部署，规范源） |
| 后台前端 | `admin-web-frontend/`，Vue3 + Vite，构建产物发布到 `admin-web/public` |
| 云环境 | `cloud1-d9gkefwcp5c777088`（单环境，dev/prod 同库） |
| 数据库 | CloudBase 文档型 DB，39 个集合 |
| 鉴权 | 小程序：`wx.login` → `user-login` 换自定义登录态；后台：`X-Admin-Key`（静态）或 `X-Admin-Token`（会话，R1/R2/R3 角色） |
| HTTP 网关 | `https://cloud1-d9gkefwcp5c777088.service.tcloudbase.com/`，POST `/api` |
| 开发者工具 | CLI `C:\Program Files (x86)\Tencent\微信web开发者工具\cli.bat`；adb 在 `...\resources\app.asar.unpacked\bin\adb-win\adb.exe` |
| 定时任务 | `order-timer` 云函数由触发器每 5 分钟执行 `scanAll` |
| 部署方式 | 开发者工具 CLI 串行 `cloud functions deploy --remote-npm-install`；含 `cloud.openapi.*` 的函数禁用 tcb CLI |

### 3. 数据与配置

#### 3.1 集合清单（39 个）

账号与配置：`admin_config`、`admin_web_sessions`、`config_history`、`user_account`、`partner_profile`、`admin_accounts`、`emergency_contact`、`disclaimer_signature`。

需求与订单：`demand`、`demand_draft`、`order_main`、`order_confirmations`、`order_status_log`、`evaluation`、`complaint`、`no_show_report`、`settlement`、`pay_transaction`、`withdraw_record`、`withdraw_lock`、`insurance_record`、`credit_score_log`。

安全与通知：`platform_event`、`audit_log`、`system_notice`、`safety_report`。

IM 与社区：`im_conversation`、`im_message`、`blog_post`、`blog_like`、`blog_comment`。

内容与学习：`legal_doc`、`exam_bank`、`questions`、`exam_sessions`、`certificates`、`study_records`、`study_content`、`service_sop`。

#### 3.2 订单状态机（审核重点）

13 个正式态：S0 待支付、S1 待确认、S2 已支付待履约、S3 履约中、S3.5 履约中断、S4 部分完成、S5 已完成、S6 已取消、S7 已退款、S8 已评价、S9 评价超时、S10 已关闭、S10.5 争议处理中。
另有非 13 态的中间态：S2_5 改期处理中；以及双确认阶段 S2.6（开始履约申请中）、S3.6（完毕确认中）。

合法流转（MVP 口径）：S0→S2/S6；S1→S0/S6；S2→S3/S7/S10；S3→S3.5/S5；S3.5→S3/S4；S4→S5；S5→S8/S9；S8/S9→S10；S2/S3→S10（争议）；S10→S10.5；S10.5→S5/S7；S7→S10。
取消补录：`cancel_confirm` S2_6→S7；`cancel_reject/timeout` S2·S2_6→S10.5；`cancel_request`（裁决型）S2_5/S3/S3_6/S3.5/S4→S10.5；`cancel_dismissed` S10.5→回原态；`admin_force_cancel` S0~S8→S6/S7。
改期：仅 S2 可发起（S2→S2_5），确认/拒绝/超时回 S2；S3/S3.5 一律不可改期。

#### 3.3 超时与业务阈值（默认值，均可在 `admin_config` 调整）

| 键 | 默认 | 含义 |
|---|---|---|
| `s0_timeout_min` | 30 | S0 未支付自动关单（分钟） |
| `s1_timeout_min` | 15 | S1 未完成四确认自动 S6（分钟） |
| `select_confirm_timeout_min` | 15 | 选单模式下对方未接单释放（分钟） |
| `interrupt_timeout_h` | 24 | S3.5 超时默认转 S4（小时） |
| `start_apply_timeout_min` | 15 | S2.6 未响应自动 S10.5（分钟） |
| `finish_confirm_timeout_min` | 30 | S3.6 未响应自动 S10.5（分钟） |
| `eval_window_h` | 48 | 完成后评价窗口，超时默认 4 星（小时） |
| `default_star` | 4 | 默认评价星级 |
| `after_sale_days` | 15 | S8 售后窗口（天） |
| `partial_judge_days` | 7 | S4 裁定期兜底（天） |
| `min_credit_take_order` | 600 | 低于该信用分禁接单 |
| `min_credit_place_order` | 600 | 低于该信用分禁发单 |
| `credit_freeze_line` | 400 | 冻结线（一期仅记「待冻结」，管理员处理） |
| `youth_limit_fen` | 20000 | 18–22 岁单笔上限 200 元 |
| `fulfill_distance_max_m` | 200 | 履约距离上限（米，P3-58 可配） |
| `fulfill_accuracy_max_m` | 50 | 履约定位精度上限（米） |
| `mock_payment_enabled` | false | 模拟支付总开关（测试期可开，上线前必须关） |
| `cancel_enable` | false | S2+ 取消链路总开关 |
| `cancel_confirm_window_min` | 120 | 取消申请对方确认窗口（分钟） |
| `cancel_refund_far/mid/near_rate_pct` | 100/80/50 | 取消退款比例（%） |
| `cancel_penalty_s2_far/mid/near` | 5/15/25 | 待履约取消扣分（分） |
| `cancel_penalty_s3` | 30 | 履约中取消扣分 |
| `cancel_penalty_fulfill` | 20 | S2_5/S3_6/S3.5/S4 取消扣分 |
| `realname_face_mode` | mock | 实名核验模式（mock/wx） |
| `cert_gate_enabled` | false | 证书接单门禁 |
| `platform_fee_rate_fen` | 1000 | 平台抽成（万分比） |

其他配置分组：距离与限额、费率（时薪/一口价/公益）、保险与提现、AA 记账上限、平台总开关（`switch_access/switch_blog/switch_im`）、私信频控（`im_rate_window_min=5`、`im_rate_max_count=30`）、发布与展示分页/字数、爽约处罚 9 键、评价激励 4 键、学习考试证书、S2 变更规则、改期规则。完整键以 `cloudfunctions/admin-action/config_schema.js` 为准（约 110 键，SSOT）。

#### 3.4 业务红线

1. 四确认：时间/地点/内容/费用，双方各确认一次共 8 位；全齐后 S1→S0。变更被接受后仅该项置双方确认，其余三项保持原状。
2. IM 前置：四确认完成前只允许系统模板消息，禁止自由文本与联系方式交换；完成后自由文本必须先过内容安全检测。
3. 信用分：初始 800、满分 1000、及格 600、冻结 400；<600 禁下单/接单；<400 一期只记「待冻结」。
4. 场景白名单以云端 `admin_config.scene_list` 为准（当前 10 个：W1/W2/W3/W4/W7/W8/W9/W10/W11/W12），服务端校验 `scene`。
5. AA 费用平台不代收；下单必须弹 AA 确认并勾选《线下费用自理承诺书》，否则不能提交。
6. 紧急求助：订单内 = `platform_event(P0)` + 联系人拨号 + `help_flag`；无单 = 自由求助（本人/客服解除、10 分钟冷却），不读写 `order_main`。
7. 默认评价：超时未评记 4 星，文案「系统默认评价」。

### 4. 云函数清单与 action

> 各函数入口均为「事件对象 { action, ... }」。以下为主要 action（去重后）；内部 helper 不计。

1. `order-action`（核心状态机，约 55 个 action）：`get_confirmation`、`chat_poll`、`confirm_item`、`confirm_all`、`update_item`（已下线墓碑，返回 `oa_legacy_retired`）、`cancel`、`cancel_request`、`cancel_confirm`、`cancel_reject`、`cancel_withdraw`、`change_apply`、`change_respond`、`s2_change_apply`、`s2_change_respond`、`milestone_submit`、`milestone_confirm`、`modify`、`modify_confirm`、`modify_reject`、`extend`、`extend_confirm`、`extend_reject`、`resume_service`、`start_apply`、`start_confirm`、`start_reject`、`finish_apply`、`finish_confirm`、`finish_reject`、`partial_confirm`、`ratio_confirm`、`complaint`、`complaint_withdraw`、`no_show_report_submit`、`no_show_report_defense`、`no_show_report_withdraw`、`no_show_report_detail`、`detail`、`my_orders`、`my_counts`、`nudge_partner`、`timeline`、`user_confirm_start`、`notice_list`、`notice_poll`、`notice_read`、`server_now`、`select_confirmed_ack`、`select_confirmed_poll`、`start_photo`、`start_service`、`complete_service`。
2. `order-create`：`create_from_take`、`check_take_result`、`check_signed`、`sign_disclaimer`。
3. `payment-mock`：`mock_pay`、`mock_refund`、`mock_tip`、`mock_ins`、`withdraw`、`fast_withdraw`、`income_list`、`withdraw_list`、`tip_list`、`tip_income_list`、`balance_info`、`cashier_info`、`aa_record`。
4. `order-timer`（定时器，每 5 分钟）：`scanAll` 及内部流程 `processS0Timeout`、`processS1Timeout`、`processS2ChangeTimeout`、`processStartApplyTimeout/Remind`、`processFinishConfirmTimeout/Remind`、`processModifyTimeout`、`processChangeTimeout`、`processDisputeEscalate`、`processInterruptPartial`、`processMilestoneConfirm`、`processCancelWindowTimeout`、`processNoShowDefenseOverdue`、`processNoShowGuide`、`processS4Escalate`、`processS8Archive`、`processSuspendRestore`、`processAutoEval`。
5. `demand-publish`：`publish`、`detail`、`detail_light`、`my_demands`、`cancel`、`update`、`save_draft`、`list_drafts`、`delete_draft`、`lazy_expire`。
6. `demand-match`：`hall_list`、`apply`、`applicant_list`、`confirm_apply`、`invite`、`broadcast`、`status`、`top5`。
7. `partner-action`：`apply`、`detail`、`my_profile`、`update_partner_profile`、`init_draft`、`audit_partner_profile`、`set_switch`、`update_config`、`take_readiness`、`exam_subjects`、`get_exam_questions`、`submit_exam`、`study_list`、`study_detail`、`sub_authorize`、`route_plan`、`review`。
8. `partner-apply`：`debug_profile`（调试辅助）。
9. `user-login`：`login`、`phone_login`、`phone_register`、`password_login`、`password_register`、`peek_login`、`bind_phone`、`bind_idcard`、`get_my_credit`、`global_config`、`update_profile`、`submit_realname`、`simulate_realname`、`get_emergency_contact`、`set_emergency_contact`、`set_map_share`、`report_map_gps`、`nearby_map_list`、`send_sms_code`、`close_account`。
10. `im-conv`：`my_convs`、`open`、`messages`、`kefu_open`、`kefu_messages`。
11. `im-send`：`send_text`、`send_template`、`send_kefu`。
12. `blog-action`：`feed_list`、`detail`、`publish`、`like`、`unlike`、`comment_add`、`comment_delete`、`comment_list`、`my_list`、`author_home`、`delete_my`。
13. `evaluation-submit`：`submit`、`get_default_star`。
14. `safety-report`：`sos`、`silent_sos`、`cancel_silent_sos`、`checkin`、`status`、`resolve`、`resolve_sos`、`free_sos`、`free_sos_status`、`free_sos_resolve`、`report_user`。
15. `home-action`：`overview`、`nearby`、`square`、`scene_list`、`scene_groups`、`service_list`、`service_detail`、`home_activity_list`、`publish_banner_list`、`user_home`、`activity_detail`。
16. `admin-action`（约 116 个 action，管理后台业务面）：账号与鉴权（`admin_login`、`admin_logout`、`claim_admin`、`admin_add/list/remove`、`admin_account_create/list/set_status`）；配置（`config_get/set/public/restore`、`config_history_list`、`config_log_list`、`export_admin_config`）；用户信用（`user_list/detail/ban/unban/freeze/unfreeze/credit_adjust`、`credit_log_list`、`penalty`、`user_ec_update`）；需求订单（`demand_list/offline`、`order_list/order_list_query/order_query/order_detail/order_force_cancel`、`dispute_list/detail/handle`、`review`）；资金（`finance_list/stats`、`settlement_list`、`withdraw_list/review`、`insurance_list`）；耍伴（`partner_list/detail/online/offline/offline_online`、`partner_profile_pending_list/review`）；内容（`blog_list/offline/restore/delete`、`blog_comment_list/delete`、`content_list/detail`、`publish_banner_*`、`home_activity_*`、`legal_doc_*`、`sop_project_*`）；题库（`exam_subject_*`、`question_*`、`exam_bank_seed`、`exam_write_retired`）；审计安全（`audit_query/verify/init`、`event_list`、`safety_log_list`、`report_list/handle`、`evidence_query`）；运维（`export_collection`、`import_collection`、`upload_image`、`notice_send`、`kefu_conv_list/reply`、`realname_reset_simulated`、`readImageDims`、`readPhoneKey`）。
17. `admin-web`（HTTP 网关，22 个本地分支）：`admin_login`、`admin_logout`、`init_db`、`generate_admin_web_key`、`order_probe_tip`、`fn_probe_tip_list`、`fn_migrate_tip_partner`、`home_probe_*`、`seed_*`。
18. `init-db`：`quick_check`、`lookup`、`force_migrate_scenes`、`check_pp`、`purge_test_data`、`force_set_env`、`set_env`、`run_seed`、`generate_admin_web_key`。
19. `zz-openapi-probe`、`zz-seed-orders`、`zz-warmup`：临时/运维目录，禁改禁部署（`zz-warmup` 触发器已存在，禁重复创建）。
20. `_shared`：无入口，为规范源（状态机 `order_state.js`、配置 `config_cache.js`、订阅消息 `sub_msg.js`、订单视图 `order-view.js`、场景 `scene_meta.js`、爽约规则 `no_show_rules.js`、催办 `urge_rules.js`、审计 `audit.js` 等）。

### 5. 页面清单（39 页）

主包（20）：`pages-v2/index/index`、`square/square`、`service/service`、`message/message`、`profile/profile`、`login/login`、`publish/publish`、`demand-detail/demand-detail`、`nearby-list/nearby-list`、`nearby-map/nearby-map`、`partner-detail/partner-detail`、`chat/chat`、`pay/pay`、`order-detail/order-detail`、`workbench/workbench`、`orders/orders`、`my-demands/my-demands`、`blog/blog`、`blog-publish/blog-publish`、`blog-detail/blog-detail`。

分包 `pkgAgreement`（1）：`agreement/agreement`。
分包 `pkgPrivacy`（1）：`privacy/privacy`。
分包 `pkgLow`（17）：`wallet/wallet`、`credit/credit`、`contacts/contacts`、`notices/notices`、`partner-apply/partner-apply`、`partner-profile-edit/partner-profile-edit`、`accept-config/accept-config`、`activity-detail/activity-detail`、`realname/realname`、`safety/safety`、`evaluate/evaluate`、`exam/exam`、`exam-status/exam-status`、`study/study`、`kefu/kefu`、`no-show-report/no-show-report`、`service-detail/service-detail`。

tabBar（自定义）：首页 / 广场 / 服务 / 消息 / 我的。
公共组件：`components/night-mask`、`empty-state`、`bottom-sheet`、`custom-tab-bar`、`ui-skeleton` 等。
关键前端模块：`utils/bootstrap.js`（启动与登录态）、`utils/cloud.js`（调用封装）、`utils/order-submit.js`、`utils/order-poll.js`、`utils/order-modal.js`、`utils/confirm-flow.js`、`utils/free-sos.js`、`utils/enums.js`、`utils/take-order.js`。

### 6. 已知已修批次（避免重复报告）

- 2026-12-02 `bug-scan-report-20261202.md`：P0 安全（网关提权、CORS、密码重置）、P1（下架/401 循环）、P2-01~P2-12（防连点、错误态、账号态、回填、倒计时、图标字段）、P3-01~P3-20（崩溃兜底、乐观态、取消/跳转、列表分页、聊天定时器、提现上限等）均已修复并留痕。
- 2026-12-06 全量深扫三批 #272~#283：信用分 0 值误判、init-db 鉴权加固、payment-mock 入参钳制、网关 Buffer body、三态超时文案、财务页错误提示、取消延时返回、详情 onShow 刷新、低信用分弹窗等。
- 2026-12-07~09：#264 跨页角标乐观同步、#283/#261/#229/#242/#227/#250/#273/#281 等真机回归项、T-31.0 `update_item` 入口下线、P3-1 空 catch B 类清零、P3-51 导出上限、P3-58 履约阈值可配。
- 结论：如命中上述点位，标「疑似复现」并给出与既有修复矛盾的证据，否则不计新缺陷。

### 7. 已知未闭合技术债（可作为 P2/P3 参考，不算新发现）

- P3-46：「支付提醒」订阅链仅 Android 单端真机验证（iOS 展示未实证）。
- P3-52：admin-web 财务页断网错误态不友好（`Finance.vue`：概览区空白、仅英文 toast、旧数据不标注失效）。
- P3-53：离线冷启后身份态/菜单入口丢失（待复现定位）。
- P3-54：发布页草稿箱入口被微信胶囊遮挡（机型相关）。
- P3-55：`utils/free-sos.js` 客户端状态缓存滞后于云端。
- P3-56：静默求助「撤销」与 `silent_sos` 在途竞态（无请求序列保护）。
- P3-57：撤销确认弹窗停留期间静默倒计时继续走，可能叠加触发求助。

### 8. 扫描重点（按优先级）

1. 鉴权与越权：每个云函数入口是否校验 `OPENID`/角色；订单类 action 是否校验「当前用户是该订单的 user/partner」；admin-action 是否 `canAccess` 到 R1/R2/R3；网关是否可被伪造 header/body 绕过；`mock_openid` 是否只在测试链路生效。**输出时附「action 鉴权矩阵」表：| action | 入口文件:行号 | OPENID/角色校验点 | 是否校验订单归属 |；未见实现写「未提供/未校验」，禁止概括省略。**
2. 状态机：是否存在绕过合法流转的路径；CAS/where 条件是否覆盖并发；重复提交是否幂等；S2_5/S2.6/S3.6 中间态的进入/退出是否闭合。
3. 资金：金额是否全整数分；退款/提现/激励是否重复发放；上限/余额校验是否在服务端；`is_mock` 是否可被客户端伪造；提现锁是否可并发绕过。
4. 并发与幂等：四确认 OCC、取消申请竞态、评价重复提交、订阅消息重复发送、`withdraw_lock`、`order-timer` 与用户操作竞态。
5. 输入校验与注入：`action` 白名单、字符串长度/类型、数字范围、数组上限、分页 `limit/skip` 钳制、NoSQL 查询条件是否可注入、文件上传类型/大小。
6. 数据一致性：写多集合是否事务/补偿；失败是否留下半状态；软删是否过滤；唯一索引是否真实依赖代码判重。
7. 时间与时区：云函数 TZ=UTC，展示/通知是否统一 +8；超时比较是否用 `server_now`；毫秒/秒混用。
8. 缓存：`config_cache` 30s/5min TTL 是否导致改配后旧值；前端本地读窗（如 #264 的 10s）是否会长期掩盖云端变化。
9. 错误处理：空 catch 是否吞掉关键失败；是否 fail-open；错误码是否被前端正确映射；断网/超时是否有兜底。
10. 隐私与凭据：日志/`audit_log` 是否落明文手机号/身份证/密钥；前端是否硬编码 key；上传/下载路径是否可越权。
11. 前端并发：防连点/在途锁、`setData` 大对象/长列表、页面栈、`navigateTo` fail 兜底、`onShow` 刷新与本地乐观态冲突。
12. 分包与体积：主包是否误引分包资源；新依赖是否影响 2MB 限制。

### 9. 输出格式

先给汇总，再逐条详情：

```
## 批次汇总
| 严重度 | 数量 | 说明 |
| P0 | n | ... |
| P1 | n | ... |
| P2 | n | ... |
| P3 | n | ... |
| 非缺陷建议 | n | ... |

## 缺陷详情
### [P1-01] 一句话标题
- 文件：path/to/file.js:123
- 触发条件：...
- 影响：...
- 证据：
  ```js
  // 粘贴关键代码片段（含行号）
  ```
- 修复建议：...
- 置信度：高/中/低
- 是否需要运行验证：是/否（原因）
```

批次结束追加：
- 「本批未能确认的点」清单（缺哪些文件/信息）；
- 「建议下一批优先看的文件」。

### 10. 投喂分批建议（按上下文预算）

- 批次 A1（最高优先）：`order-action` 全目录（实测 27 个文件）。
- 批次 A2：`order-create`（14）+ `payment-mock`（14）。
- 批次 A3：`order-timer`（21）。
- 批次 B1：`admin-action`（实测 55 个文件，建议按 action 分 2 次投喂）。
- 批次 B2：`admin-web` + `init-db` + `admin-web-frontend/src/api`。
- 批次 C：`demand-publish`、`demand-match`、`partner-action`、`partner-apply`、`im-conv`、`im-send`、`blog-action`、`evaluation-submit`、`safety-report`、`user-login`、`home-action`。
- 批次 D：`miniprogram/utils/*` + 主包 20 页的 `.js/.wxml`。
- 批次 E：`miniprogram/pages-v2/pkg-low/*` + `components/*` + `app.js/app.json`。
- 批次 F（可选）：`scripts/*`、`_shared/*` 关键规则文件。
- 每批粘贴时给每个文件加一行 `===== FILE: <相对路径> =====`，便于定位；单批建议 ≤ 40 个文件或 ≤ 15 万字符（上列 A1/B1 已按实测文件数拆分，勿再合并）。

### 11. 禁止事项

1. 禁止编造未提供的文件、行号、接口返回。
2. 禁止把“建议重构/换框架/加 TS”计入缺陷。
3. 禁止输出可直接执行的攻击脚本或真实密钥；如需说明攻击面，用文字描述。
4. 禁止泄露我粘贴的源码；不要建议把代码上传到第三方服务。
5. 不确定时写「需补充文件 X 才能确认」，不要猜。

我将在后续消息中按批次粘贴源码。收到本提示词后，请先回复「已就绪 + 你对第 8 节扫描重点的执行顺序」，然后等待第一批源码。

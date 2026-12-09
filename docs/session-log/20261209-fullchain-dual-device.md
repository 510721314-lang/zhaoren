# 会话存档：双端全流程真机联调（发布→接单→四确认→支付→履约→完毕→评价）

- 日期：2026-12-09
- 类型：双端全流程测试执行（无业务代码改动、无配置变更）
- 触发：用户指定「PC 端微信开发者工具真机调试（A：测试20260921-1 / 13568965386）+ Android USB 真机（B：耍伴测试20260921-1 / 19980596917）跑发布需求、耍伴接单、履约全流程」
- 通道：A 侧 = miniprogram-automator 接管 DevTools（真实 openid，未切 dev 环境、未用 mock_openid）；B 侧 = adb 驱动 vivo V2241HA（1080×2400）微信双开 u999

## 一、目标

以真实双账号跑通一条完整订单链路，验证订单状态机 S1→S0→S2→S2_6→S3→S3_6→S5→S8 及履约定位门禁、里程碑、完毕确认、评价接口在真机与云端的真实行为。

## 二、结论

全链路 PASS（云端回读终态 `status=S8`、`milestone.current=3`、`evaluation.star=5`、`fund.paid_fen=3000`、`settle_state=ready`），无阻断性缺陷。

| # | 步骤 | 执行方 | 结果 | 证据（云端回读 / 页面） |
|---|---|---|---|---|
| 1 | 发布需求 W2（学习陪伴·自习陪伴，¥30，broadcast） | A（automator 调 demand-publish） | ✅ | demand `b10112376b1903ba000e80e66bc74493`，status=matching |
| 2 | 广场抢单 + 一键接单 | B（手机 UI） | ✅ | 生成订单 `e43e9e976b19043f001d399801d90a20`（order_no 20261209492384354259），S1 |
| 3 | 四确认（B 一键确认 4/8 → A confirm_all 4/8） | B UI + A 接口 | ✅ | confirm 8/8，S1→S0 |
| 4 | 模拟支付（payment-mock mock_pay） | A（automator） | ✅ | S0→S2，fund.paid_fen=3000 |
| 5 | 履约地点对齐（B 实时定位上报后修正订单 location） | B 地图找TA + AI 回写 | ✅ | order.location=30.649156,104.066917；B map_gps at=本日 16:36 |
| 6 | 发起履约申请（拍照 1~3 张 + 定位快照） | B（手机 UI） | ✅ | S2→S2_6，start_apply_at=1796805773914 |
| 7 | 确认到场 | A（automator start_confirm） | ✅ | S2_6→S3，service_started_at=1796805845161 |
| 8 | 里程碑 30%/60%/100% | B（手机 UI 逐个确认弹窗） | ✅ | milestone.current=3，evidence×3（16:50/16:51/16:52） |
| 9 | 发起履约完毕确认（完成照 + 定位） | B（手机 UI） | ✅ | S3→S3_6 |
| 10 | 确认履约完毕 | A（automator finish_confirm） | ✅ | S3_6→S5，service_completed_at=1796806651171 |
| 11 | 评价（评价页点 5 星 + 提交） | A（automator 驱动真实 UI） | ✅ | S5→S8，evaluation star=5，evaluated_at=1796806753435 |
| 12 | 清理（按 _id 点名软删） | AI（tcb nosql） | ✅ | order/demand/evaluation `is_deleted=true`，订单仍留 S8 终态证据 |

## 三、证据（命令与实测值）

- 账号核验：`user_account.phone_hash = HMAC-SHA256(phone, admin_config(global).phone_aes_key)`；13568965386→A `oLDJ73Yz_Yy_6yN5MrxhVlFDTw9c`（测试20260912-1）、19980596917→B `oLDJ73VEzT_UTK-HfQgiFRV2LPA4`（耍伴测试20260912-1）。用户口述“0921”批次与库内 0912 批次为同一手机号，账号本身一致。
- A 侧 automator：`ws://127.0.0.1:9420`（DevTools CLI auto 模式）；`mp.evaluate` 内 `wx.cloud.callFunction` 走真实 A openid（`isMockCall=false`）。
- B 侧 adb 原子前置校验：`dumpsys window | grep mCurrentFocus | grep -q 'com.tencent.mm.*AppBrand' && input tap X Y`，非微信/小程序立即中止。
- 定位门禁（client `utils/geo-guard.js` + server `order-action/action_lifecycle.js`）：阈值 200m、精度 ≤50m。B 的旧 `map_gps`（12-04 温江）与实际位置（锦江宾馆一带）相差约 18km，导致「发起履约申请」持续置灰 `out_of_range`；B 进「地图找TA」触发 `user-login report_map_gps` 落库实时坐标（30.649156,104.066917），回写订单 location 后按钮变绿，服务端同口径校验通过。
- 页面对照：S2 绿按钮「发起履约申请」→ 弹窗「需先拍摄 1~3 张现场照片…」→ 相册选图 → S2_6；里程碑逐级弹窗「提交履约进度 30/60/100%」；S3 操作区「✓ 发起履约完毕确认」→ 弹窗「将先拍摄完成照片(带水印)与定位存档」→ 相册 → S3_6。
- 终态回读：`order_main` S8 / milestone.current=3 / service_started_at、service_completed_at、evaluated_at 均落库；`evaluation` 1 条 star=5；`fund.paid_fen=3000`、`settle_state=ready`。

## 四、改动与提交

- 业务代码、配置、云函数：0 改动。
- 数据：仅本轮测试夹具软删（按 `_id` 点名，未按 is_test 批量），云函数/集合结构未改。
- 文档：本 session-log（docs 单独提交）。

## 五、未决项（本轮实证发现，待决策/立项）

1. **geoGuard 阈值不可配置**：`miniprogram/config/index.js` `CONFIG.FULFILL.distanceMaxM=200` 硬编码，`admin_config` 不可调。真机场景（用户与耍伴实际会合点与订单登记点偏差 >200m、定位精度波动）会直接卡死履约入口，需评估是否改为 admin_config 可配或提高阈值。建议登记技术债。
2. **手机端“聊天页”返回键/返回箭头/边缘手势无响应**（冷启前遇到）：本轮改用 `am force-stop com.tencent.mm` + 重进绕过；是否为体验版/双开特性待复现登记。
3. **现场照片可来自相册**：chooseMedia 未强制相机，测试中以相册照片通过；是否符合「现场拍摄」业务预期需产品确认（非缺陷，登记口径）。
4. 第三方 App（银河证券/今日头条/工商银行）抢前台：均被原子校验拦截，无第三方操作；桌面控制纪律已按 §0 执行。

## 六、下次入口

- 若需复跑：沿用本文件步骤 1~12；B 侧务必先「地图找TA」刷新 `map_gps` 再回写订单 location，避免 200m 假失败。
- 遗留决策建议：先定 geoGuard 阈值是否可配（未决项 1），再决定是否需要第二轮真机回归。
- 相关台账入口：`docs/FUNCTION-REGISTRY.md`（履约双确认/里程碑/完毕确认/评价既有条目）、`docs/tech-debt-inventory-20261123.md`（如需登记未决项 1）。

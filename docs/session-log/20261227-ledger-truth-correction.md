# 会话存档：提审前清零清单与台账真相订正（2026-12-27）

## 一、目标

把 2026-12-23 ~ 12-26 期间未落交接稿的事实（体验版 v1.6.81、通知时效 L0 修复与真机结论、提审前清零的执行与拍板、水印清理）以及 FUNCTION-REGISTRY 两处编号撞号，落成 docs 制品并按现行口径订正，消除「新会话按 HANDOFF-20261222（基线 v1.6.80）接手会误判」的风险。本轮零业务代码、零配置、零云函数、零数据库改动。

## 二、结论

1. 现行真值（2026-12-27 实测）：HEAD = origin/master = `2eebd1a7`；`verify:offline` EXIT=0；体验版 **v1.6.81**；REGISTRY 编号订正后最大 **#329**；技术债未闭合仍 4 项（P3-46 / P3-60 / P3-72 / P3-73）。
2. 提审前清零进度：已完成 C1-a（A 类 26 单事件归档）/ A2（`reconcile:funds --strict` 复核）/ C2（测试残留扫描 + 用户拍板放弃清理）/ C3（CMS 产物由用户自行提交）/ **A1（2026-12-27 拍板保持模拟支付 + 如实披露，见 §五-2）**；**剩余 5 项**：A3 iOS、B1/B2/B4 后台核对、B5 密钥轮换窗口、C4 最终备份、D2 提审前审计。
3. **台账缺口（本轮确认）**：A/B/C/D 四级清单的逐项原始定义从未落盘，现存唯一痕迹是 CHANGELOG 2026-12-25 行内的标签串。本轮只按标签原文登记，未复原定义——按「禁臆造」纪律，定义属缺失信息，需用户补录后回填本文件 §五。
4. 编号撞号已订正，且**不改写历史文档**：旧写法按映射表换算（见 HANDOFF-20261227 §2）。

## 三、证据（命令与实测值）

- `git rev-parse HEAD` → `2eebd1a7c056e790d036f5d4c1733687d9a2934c`；`git rev-parse origin/master` → 同值（工作区 10 项未跟踪/删除均为 CMS 用户产物，见 §五）。
- `npm run verify:offline` → EXIT=0；末段实测 `A/B EQUIVALENT: 475 cases (237 explicit + 238 auto; 118 known-evolution)`；`ATTEST WRITE: exitCode=0 head=2eebd1a7 at=2026-12-27T07:49:25.521Z`。
- [deploy-log.md](file:///c:/zhaoren/docs/deploy-log.md) 末条 → 2026-12-23 体验版 v1.6.81 上传（CLI EXIT=0，TOTAL 920.9 KB / 943,041 B，承载 commit `6c5597ad`）。
- [CHANGELOG.md](file:///c:/zhaoren/docs/CHANGELOG.md) 12-23 行（通知时效 L0 真机 T1/T3/T2 PASS、T4 平台不可复现）、12-23（续）行（C1-a 3 条事件补 resolved / A2 strict 8 条历史 seed mismatch 登记 / C2 残留量化）、12-25 行（C2 放弃清理 + C3 用户自行提交）。
- 撞号实测（[FUNCTION-REGISTRY.md](file:///c:/zhaoren/docs/FUNCTION-REGISTRY.md)）：
  - `317` 出现 2 次 —— L331 加时补付入口（2026-12-13）、L336 轮询档位（2026-12-20）；
  - `176` 出现 2 次 —— L184 UI 自动化测试基础设施（2026-11-16）、L190 通知轮询增量契约（2026-11-15）。
  - 外部引用取证：CHANGELOG L917 明确「REGISTRY 新增 #176」指通知轮询增量契约；HANDOFF-20261222 L34/L103/L128、HANDOFF-20261220 L26/L74、[realtime-watch-design.md](file:///c:/zhaoren/docs/specs/realtime-watch-design.md) L4/L65 均以「#317(轮询档位, L336)」带行号限定。
- 订正依据：同号内**先落行者保留原号，后落行者改下一个空号**（与「历史引用不改写、映射表换算」兼容）。

## 四、改动与提交

- [FUNCTION-REGISTRY.md](file:///c:/zhaoren/docs/FUNCTION-REGISTRY.md)：轮询档位行 `317 → 328`、UI 自动化行 `176 → 329`，均在名称后标注「编号订正 2026-12-27」与其历史引用归属；#176 保留给 2026-11-15 通知轮询增量契约。
- [HANDOFF-20261227.md](file:///c:/zhaoren/docs/HANDOFF-20261227.md)：新增收工增量稿（基线 v1.6.81 + 编号映射表 + 待办现行 8 项）。
- [zhaoren-release-freeze.md](file:///c:/zhaoren/.trae/rules/zhaoren-release-freeze.md)：HANDOFF 链指针 3 处补入本稿。
- [CHANGELOG.md](file:///c:/zhaoren/docs/CHANGELOG.md)：追加本日 docs 订正行。
- 本文件。
- 提交形态：上述 5 文件单独 docs commit（不与代码混合）。

## 五、未决项

1. **B1/B2/B4 逐项内容缺失**：原始定义未落盘，现仅知组名（后台核对）。需用户口述或按 mp 后台实际待核项补录；补齐后回填本文件与本日 CHANGELOG 行。
2. **A1 支付口径（2026-12-27 已拍板）**：用户选「保持 mock 如实披露」——本期提审与上线保持模拟支付，提审说明按 `pre-release-filing-checklist.md` §F6 原文写「不产生真实扣款」；云端回读 `admin_config.global.mock_payment_enabled=true`（2026-12-27 实测，零配置写入）。连带影响已同步：①历史 CHANGELOG「上线前须置 false」口径作废；②[API.md](file:///c:/zhaoren/docs/API.md#L610) 与 [10-ops-runbook.md](file:///c:/zhaoren/docs/dev-manual/10-ops-runbook.md#L109) 两处旧表述已订正；③P3-72 真实支付通道切换移出「提审前清零」，改为「接入真实支付前」阻断项。
3. **A3 iOS 无设备**：P3-46 延续挂账，建议登记为「提审不阻塞项」（验收单 `docs/runbooks/ios-device-acceptance.md` 已就绪）。
4. **spec 旧编号未同步**：`docs/specs/realtime-watch-design.md` L4/L65 仍写「#317(轮询档位, L336)」，本轮为控制改动面未改，阶段3 立项时一并改 #328。
5. **CMS 产物仍在工作区**：4 个 `D`（20261218 v64 HTML）+ 5 个 docx + 未跟踪目录 `20261222/`，按 C3 由用户自行提交，AI 不代提交/不代删。
6. REGISTRY「待验证」双口径 15 条未动（前缀 `| 待验证` 15 / 严格 `| 待验证 |` 0，均带注记）。

## 六、下次入口

1. 用户补 B1/B2/B4 明细 → 回填本文件并产出「后台核对勾选表」（查哪屏/看哪个字段/期望值/谁核）。
2. ~~用户拍板 A1~~ 已于 2026-12-27 拍板并落盘（保持 mock 如实披露，见 §五-2）→ 下一步是提审前按 F6 原文填提审说明，并在 D2 审计时核对披露文案与 `mock_payment_enabled` 现值一致。
3. P3-73 阶段3 立项时：改 spec 两处旧编号为 #328，并按 H-Y-3.3 重新申请灰度开闸（`watch_enabled` 现为 0）。

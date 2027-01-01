# 区域联营 TP-4 存量回填批次报告 v1.0

| 项 | 内容 |
|---|---|
| 版本/状态 | v1.0 / 2027-01-01 / ✅ 已执行+回读对账闭合+真机回归 ALL PASS |
| 依据 | roadmap TP-4 行（存量回填：默认区 region_default（成都）→ dry-run 异常清单 → 批次≤500 → 回读）；最终执行方案 TP-4 迁移与兼容行；方案 enhancement-spec §5.3（迁移与兼容）/§7.2（region 单一真源）/§8.2（ORG_PLATFORM_SELF 哨兵） |
| R-11 豁免 | 生产写库带约束：范围点名（批次文件 `_id` $in）/批次≤250/备份三件套/回读对账；R-11 书面豁免在效 |
| 执行时段 | 2027-01-01 22:48–23:15（全程用户会话内完成） |

## 一、备份三件套（R-11 条款③，写入前完成）

| 件 | 路径 | 核验 |
|---|---|---|
| ① git bundle | `C:\zhaoren-bak\tp4-backfill-20270101_2248\zhaoren-pre-tp4.bundle` | bundle verify OK（HEAD=574a18cd） |
| ② raw 加密原值 | `C:\zhaoren-bak\tp4-backfill-20270101_2248\raw\`（demand.jsonl.enc + order_main.jsonl.enc，SHA256 见 raw-manifest.json） | 6693 docs（demand 6296 + order_main 397），failed=0 ghost=0，解密探针通过 |
| ③ deploy-log 登记 | docs/deploy-log.md 首行（TP-4 数据迁移批次凭证行） | 回滚点=574a18cd |

## 二、默认区域三件（region 未接入→接入成都）

| 集合 | _id | 关键值 | 说明 |
|---|---|---|---|
| region | `region_default` | city_code=成都，district_codes=[]（全市默认覆盖），status=active | 非夹具（无 is_test/fx_ 前缀），schema 镜像夹具 region 文档 |
| region_config | `cfg_region_default_v1` | version=1，overrides={}，status=active | 默认配置=延续现行全局参数（G0-6 未决项不预置） |
| region_settlement_rule | `rule_region_default_v1` | version=1，platform_fee_rate_bp=1000，org_id=ORG_PLATFORM_SELF，status=active，effective_from/to=null | 1000bp=现行全局 platform_fee_rate_fen 1000 同刻度同值（费率数学恒等）；provider_share_mode=remainder/rounding=partner 等全字段镜像夹具规则 schema |

**行为影响**：成都新单创建（order-create take）自此走区域路径（resolveActiveRegionRate 命中 region_default→rule v1），快照 5 字段非空（region_id/city_code/org_id/config_version=1/settlement_rule_version=1），费率 1000bp 与全局数学恒等（fee=total×10%）；`??`/重庆市等非成都城市恒全局（region 无文档）。存量单因无 settlement_rule_version 走 resolveOrderRegionRate 守卫（`!ver`→全局）零影响。

## 三、dry-run 与批次执行

- 数据源：备份② 解密副本（demand SHA256 feb12b0d…11d / order_main SHA256 b96d9bec…4a）全量本地分类，批次文件落 `C:\zhaoren-bak\tp4-backfill-20270101_2248\batches\`（dryrun-summary.json + exception-list.json + 27 个批次 JSON，每批≤250 `_id` 点名）。
- 回填集合与字段：demand（25 批×250=6016）+ order_main（2 批=282）；`$set {region_id:'region_default', city_code:'成都', org_id:'ORG_PLATFORM_SELF'}`；**不写** config_version/settlement_rule_version（存量单守卫恒全局）；不动 updated_at。
- 执行：27/27 批 exit=0 零 writeErrors；幂等（重复执行同批 `$set` 同值无副作用）。
- **迁移批次号**：TP4-BF-20270101-2248（批次文件目录即批次凭证）。

## 四、回读对账（闭合）

| 核对项 | 期望 | 实测 | 结果 |
|---|---|---|---|
| demand region_default 计数 | 6016 | 6016 | ✅ |
| order_main region_default 计数 | 282 | 282 | ✅ |
| demand 总数不变 | 6296 | 6296 | ✅ |
| order_main 总数不变 | 397 | 397 | ✅ |
| demand 未回填（异常清单） | 280 | 280 | ✅ 未触碰 |
| order_main 未回填（异常清单） | 115 | 115 | ✅ 未触碰 |
| 抽样字段（demand+order 各 1） | region_id/city_code/org_id 三字段；order 无版本字段 | 一致 | ✅ |

## 五、异常清单（人工确认映射，本批未回填）

| 组 | 集合 | 数量 | 建议处置 |
|---|---|---|---|
| 重庆市 | demand 48 / order_main 2 | 50 | 待重庆区域建立（region 重庆默认区+规则）后按同口径回填；在此之前恒全局费率 |
| city 值「??」（字面量，非编码问题——川省成都/重庆均正常渲染） | demand 225 / order_main 1 | 226 | 疑发布链路历史脏值；需人工核名（读 location.name/坐标判真实城市）后补录 region 字段或订正 city |
| 「川省成都」 | demand 7 | 7 | 疑「四川·成都」手误合并值；同上人工核名 |
| demand 失联（demand_id 无对应 demand 文档，多为历史测试残留单） | order_main 112 | 112 | 随单各自处置（终态单无需回填亦可，读取兼容 fallback 覆盖） |

明细 `_id` 点名清单：`C:\zhaoren-bak\tp4-backfill-20270101_2248\batches\exception-list.json`。设计口径：禁止静默塞默认区域，映射确认后另行补录批次。

## 六、回归验证

- **真机回归 ALL PASS**（flow-tp3-regression.js，2027-01-01 23:12）：成都旧链路 S1→(change fee 3000→3500)→S0→S2→S2_6→S3→S3_6→S5→S8 全流转；断言组升级为 TP-4 新常态口径——A 创建快照 region_default 5 字段精确值+fee 300/3000（rule v1 10% 等价拆分）、B 变更重算 350/3500 按快照、D S8 终态一致、E 休眠链墓碑 oa_legacy_retired、C 补付闸门 real_pay_disabled 均过；测试单/需求 purge 点名清理，env 已切回 prod。
- 脚本适配：断言函数 assertSnapshotGlobal→assertSnapshotRegionDefault（含 Extended JSON 数值归一化）+ nextServiceTime 红线顺延（now+2h 落 00:00-06:00 时改当日 06:30）。

## 七、回滚路径

1. 数据级：批次文件逐批 `$unset {region_id, city_code, org_id}`（27 批 `_id` $in 点名，≤250/批）；或以备份② raw 加密副本解密回读恢复 demand/order_main 全量原值。
2. 配置级：region_default 三件置 status=archived（或整档删除，无业务文档引用——夹具集合零依赖）；成都新单即回全局路径。
3. 代码级：本批次无云函数代码变更（仅 tests/e2e 回归脚本断言口径升级），无需函数回滚。

## 八、遗留

- Gate P0a 材料齐备（TP-1✅/TP-2✅/TP-3✅/TP-4✅+A/B 475 全绿+旧链路真机回归✅+跨区越权全拒=TP-2 越权单测+夹具费率隔离✅）→ Gate P0a 报告待出→用户签。
- 异常清单 395 条映射处置待人工（§五）。
- region 状态变更 action（city_enabled 派生写回+缓存失效）归 TP-6/后续批次（§7.2）。

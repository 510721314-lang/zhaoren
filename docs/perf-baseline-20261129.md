# 性能基线实测报告（2026-11-29）

> 铁律：性能结论必须实测，禁止凭推断。未测项明确标注「未测」及原因，不编造数字。
> 对应技能：[zhaoren-perf-baseline](file:///c:/zhaoren/.trae/skills/zhaoren-perf-baseline/SKILL.md)

## 1. 测量方法

| 维度 | 方法 | 说明 |
|---|---|---|
| 包体成分 | 源码级 `Get-ChildItem -Recurse` 统计（未压缩） | 区分主包/分包；编译体积另算（微信 minify 压缩比约 0.5~0.65） |
| 启动链路 | 静态精读 `app.js` onLaunch → 画真实调用顺序 | 不碰运行时，只读分析 |
| 云函数保温 | 核对 `zz-warmup/config.json` cron vs `index.js` 时窗常量 | 触发器三处同改原则 |
| 页面渲染指标 | 运行时 `wx.getPerformance().getEntries()`（DevTools 模拟器） | 探针脚本 `tests/e2e/perf-baseline-probe.js`，不改 `miniprogram/` 源码 |
| 冷启动精确耗时 | **未测**（见 §4） | 模拟器 `appLaunch` entry 不填充，需真机/Audits/埋点 |
| setData 频次/数据量 | **未测**（见 §4） | 需 DevTools Audits 面板 |
| 内存 | **未测**（见 §4） | 需 Audits / 真机调试器 |
| Audits 评分 | **未测**（见 §4） | §47：Audits 仅 DevTools GUI，AI 不代点 |

## 2. 实测结果

### 2.1 包体成分（源码未压缩）

- **总量：1314 KB**（2026-10 基线 1210KB，增长 ~104KB）
- 子目录分布：

| 目录 | KB | 说明 |
|---|---|---|
| pages-v2 | 895 | 最大，含主包+全部分包页面 |
| utils | 195 | 工具函数集合 |
| components | 126 | 公共组件 |
| images | 31 | 本地图片（其余走 CDN） |
| config | 26 | 配置 |
| styles | 9 | 全局样式 |
| assets | 8 | 资源 |
| custom-tab-bar | 4 | 自定义 tabBar |
| mock | 0 | 已被 packOptions.ignore 排除 |

- 最大文件 TOP：`order-detail.js` 68KB / `publish.js` 58KB / `order-detail.wxml` 35KB / `chat.js` 34KB
- 参考 deploy-log L535：编译后 TOTAL 891.2KB / 主包 680.1KB（< 2MB 无体积风险）

### 2.2 启动链路（静态分析，app.js onLaunch）

真实调用顺序：
1. `report('app_launch')` 产品埋点
2. `wx.cloud.init({ env, traceUser })` → 赋值 `globalData.cloudReady`（所有云函数调用前必须 await 此 Promise）
3. `bootstrap()` 拉取 admin_config 覆盖本地 CONFIG —— **`setTimeout` 延后 3000ms 执行**，失败静默降级（本地 CONFIG 全字段兜底）
4. 恢复 `active_role` / `userInfo` 登录态

关键设计：`cloudReady` 门控 + `bootstrap` 延后 3s 让路冷启动网络/云函数并发给首屏关键调用（square/peek_login）。

### 2.3 云函数保温现状

- `zz-warmup/config.json` cron：`0 */15 7-22 * * * *`（7-22 点每 15 分钟）
- `zz-warmup/index.js` 常量：`ACTIVE_START=7` / `ACTIVE_END=22`
- **二者对齐 ✓**（触发器时窗与函数内时窗一致）
- 头注实测：冷启 1.6-1.9s → 热态 0.3s（index.js L9）
- 保温已实现，非瓶颈

### 2.4 页面渲染指标（DevTools 模拟器采样）

探针 `tests/e2e/perf-baseline-probe.js` 运行时取 `wx.getPerformance().getEntries()`，导航至 square 页后采样到 9 条 entry：

| entryType | name | 说明 | 实测值 |
|---|---|---|---|
| render | firstPaint | 首次绘制 | 有 |
| render | **firstRender** | 首次渲染 | **duration ≈ 1003ms** |
| render | firstContentfulPaint | FCP 首次内容绘制 | 有 |
| render | largestContentfulPaint | LCP 最大内容绘制 | 有 |
| navigation | route | 路由 | 有 |
| resource | resourceTiming | 资源加载耗时 | 有（数条，2~33ms） |

**采样条件说明**：以上为 `reLaunch` 到 `pages-v2/square/square` 后的页面级渲染采样，**非首页冷启动数据**。`startTime` 为绝对时间戳（`timeOrigin=undefined`），故未计算相对启动的差值。

**机制结论**：DevTools 模拟器的 Performance entries 机制可用（firstRender/FCP/LCP/resource 均可取），但 `appLaunch` 类型 entry 在模拟器不填充（见 §4）。

## 3. 关键判定（明确哪些「不是瓶颈」）

| 维度 | 判定 | 依据 |
|---|---|---|
| 包体 | **不是瓶颈** | 编译后主包 680KB < 2MB 上限；源码 1314KB 编译后约 891KB |
| 云函数保温 | **不是瓶颈** | cron 与时窗对齐，已实现 7-22 点每 15 分钟唤醒 |
| 启动让路 | **已实现，不是瓶颈** | bootstrap 延后 3s 让首屏；cloudReady 门控防并发竞态 |
| 分包/骨架屏/SWR/首屏并发 | **已实现（非缺失）** | 技能第 0 步核实表，本项目早已实现 |

## 4. 未测项与缺口（诚实标注，不编造）

| 项 | 状态 | 原因 | 获取路径 |
|---|---|---|---|
| 冷启动精确耗时（冷/热启 ms） | **未测** | DevTools 模拟器 `appLaunch` entry 不填充，`timeOrigin=undefined`，无法算启动到首屏差值 | ① 真机调试取；② DevTools Audits「启动性能」面板（GUI，需用户）；③ `app.js` onLaunch 埋点（改源码高危，需 §3 批准） |
| setData 频次/数据量（热点页） | **未测** | 无运行时 API 直接统计 | DevTools Audits 面板自动统计（GUI，需用户） |
| 内存 | **未测** | 无模拟器 API | Audits / 真机调试器 Memory（需用户） |
| Audits 体验评分 | **未测** | §47：Audits 仅 DevTools GUI「工具→Audits」，Web 端无入口，AI 不代点 | 用户在 DevTools 跑 Audits 导出报告给我 |

## 5. 结论与建议

1. **AI 独立可测部分已完成**：包体（1314KB）、保温（对齐）、启动链（静态分析）、页面渲染机制验证（firstRender≈1003ms，模拟器采样）。消除了评估报告中部分「未测」盲区。
2. **冷启动/setData/内存/Audits 评分**需用户在真机或 DevTools GUI 补数据——这些是模拟器无法替代的，AI 不代点（§47）。
3. **不建议为 <1s 收益做结构性改动**：当前 firstRender≈1s 在模拟器采样，真机可能更快（模拟器本身有 overhead）；动分包/首页编排会牵连 miniprogram-audit 对齐与 A/B 门禁，收益不明不立项。
4. 后续若用户提供 Audits 导出 + 真机启动耗时，可追加到本报告 §2，形成完整基线。

---
_生成于 2026-11-29，探针脚本 tests/e2e/perf-baseline-probe.js，原始数据 tests/e2e/artifacts/perf-2026-11-29/_

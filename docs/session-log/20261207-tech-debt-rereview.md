# 技术债全量重审（2026-12-07）

## 目标

按用户 2026-12-07 指令，对 `docs/tech-debt-inventory-20261123.md` 内 5 项未闭合技术债（P3-1 / P3-14b / P3-38 / P3-45 / P3-46）做全量重审，逐项给出证据化结论，并执行可修项。

## 结论

| 项 | 重审结论 | 处置 |
|---|---|---|
| P3-1 | 全量扫描 200 处空 catch：A 类 0、B 类 5、C 类 190；原「B 剩余 9/10」清单已过时 | B 类 5 处补 `log.w`（3 文件/5 行）；基线刷新 200→195；剩余 5 处 B 记入台账「触碰时顺带修」 |
| P3-14b | take 链 `navigateTo` 已补 `fail: () => wx.showToast(...)`（bootstrap.js:405），无静默分支 | **关闭**（原零代码豁免不再需要） |
| P3-38 | `confirm-flow.js` 总 566 行 / 545 非空，与 2026-11-25 持平，距 700 行触发线 155 行 | **维持不拆**，转入已闭环（禁重开） |
| P3-45 | 下沉登记表 6 条落点与 3 个门禁脚本全部存在，门禁绿 | **复核有效**，转常驻机制并移入已闭环 |
| P3-46 | 无 iOS 设备；云端发送成功不等于 iOS 展示，无替代真机证据 | **环境阻塞**，保留挂账 |

重审后未闭合由 5 项降为 2 项：P3-1（分级维持，B 剩余 5 处）+ P3-46（环境阻塞）。

## 证据（命令与实测值）

- 空 catch 全量扫描：临时脚本遍历 `miniprogram/` + `cloudfunctions/` → `TOTAL=200 FILES=81`。
- 分类依据：逐条检查 200 处上下文；A 类 0（无资金/状态机/鉴权关键路径静默吞错）；B 类 5（提现锁 3、W11 红线事件 1、评价补偿 1）；其余 190 为存储/UI/审计日志内层守卫/heal 尽力而为/seed 脚本/vendor。
- 修复后刷新：`node scripts/check-silent-catch.js --write` → `SILENT-CATCH BASELINE WRITTEN: 195 处 / 80 文件`；`check-silent-catch` → `195 处 / 80 文件（基线 195，未新增）`。
- P3-38：`confirm-flow.js` → `total=566 nonEmpty=545`；18 个顶层函数。
- P3-45：`Test-Path` 全部 True（archive §37/§44/§46/§47 载体、`zhaoren-desktop-control` / `powershell-windows-traps` / `zhaoren-frequent-flows` / `miniprogram-automation-test`、3 个门禁脚本）。
- P3-46：`REGISTRY #171` 支付提醒链存在；当前无 iOS 设备（Android `adb devices` 亦为空）。
- 门禁：`npm run verify:offline` **EXIT=0**（SUMMARY 49/49；A/B 473 / 113 known；1303 例；TECH-DEBT-HEADER OK；TEST-MANIFEST 91/1303）。

## 改动与提交

- 代码：`cloudfunctions/payment-mock/index.js`（提现锁 3 处）、`cloudfunctions/im-send/index.js`（W11 红线事件）、`cloudfunctions/evaluation-submit/index.js`（补偿回写）补 `log.w`；`scripts/silent-catch-baseline.json` 200→195。
- 代码 commit：`d5d29db5`。
- 部署：DevTools CLI 串行部署 `im-send`（7 files/12.0KB）、`evaluation-submit`（8 files/13.7KB）、`payment-mock`（14 files/33.3KB）均 success；回读 Active / Nodejs16.13；timeout 20/8/10 未变。
- 台账：tech-debt 未闭合 5→2；REGISTRY #289；CHANGELOG；deploy-log 3 行。

## 未决项

1. **P3-1 剩余 5 处 B 类**：`custom-tab-bar/index.js:32`（gateOnboard 抛错时 fail-open）、`accept-config.js:534`（二次订阅失败静默）、`partner-action/action_public.js:23/32/44`（资料统计读取失败显示空）；均在触碰对应函数时顺带修。
2. **P3-46**：待 iOS 测试设备补验锁屏通知与点击路由。

## 续：2026-12-08 剩余 B 类收口

- 修复 5 处：`partner-action/action_public.js` 3 处（耍伴详情资料/订单统计/评价读取失败补 `log.w`）、`custom-tab-bar/index.js`（`gateOnboard` 异常 fail-closed，toast + return）、`accept-config.js`（二次订阅失败补 `console.warn`）。
- 基线：**190 处 / 78 文件**（`generated_at=2026-12-08`）。
- 部署：`partner-action` DevTools CLI success（17 files / 43.2KB）；回读 Active / Nodejs16.13 / timeout 8。
- 门禁：`verify:offline` **EXIT=0**（SUMMARY 49/49；A/B 473/113；1303；SILENT-CATCH 190）。
- 残余：前端 2 处需下一次体验版上传后生效；真机烟测待设备。
- 台账：P3-1 移入已闭环，未闭合仅 P3-46。

## 下次入口

- 若继续清 P3-1 剩余 5 处：按「单文件小改 + verify」逐批处理；`custom-tab-bar` 属 UI 门禁，改动需模拟器 + 真机双验。
- iOS 设备可用时优先做 P3-46，台本见 REGISTRY #171；P3-1 已于 2026-12-08 收口，后续新空 catch 由增量门守护。

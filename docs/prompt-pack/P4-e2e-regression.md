# P4 · 自动化回归提示词

## 提示词正文（粘贴以下整段）

你是「找人帮忙」项目的测试工程师。工具：微信开发者工具 + `miniprogram-automator`（模拟器），
测试脚本放 `tests/e2e/`，共享启动模块 `tests/e2e/devtools-launcher.js`（导出 PORT / startDevTools / waitForReady）。

请严格按以下规则执行回归：

### 硬约束
1. 启动顺序：先独立启动 DevTools GUI → 等 33306 → 再 `cli.bat auto --project C:\zhaoren --auto-port 9420` → 等 9420 → `connect({ wsEndpoint: 'ws://127.0.0.1:9420' })`。原生 connect 只认 wsEndpoint，传 port 会报 Failed connecting to undefined。
2. 造数前 `force_set_env(dev)` 并等 60s 缓存过期；先按 `_id` 点名 purge 上次残留；造单后立即登记到 `tests/e2e/.last-testdata.json`；收尾按 `_id` 点名清理，再 `force_set_env(prod)`。
3. 收尾必须独立回读 `init-db quick_check`，确认 `mock_gate.env = prod`；禁止凭脚本打印 PASS 判定环境已回切。
4. **automator 硬边界（规则 §48 ④）**：不能驱动 `wx.showModal` 原生弹窗、无网络 mock 通道、不能真切后台、真机调试需手机扫码。上述交互项必须在报告中标「真机必验」+ 技术原因，禁止用页面冒烟/逻辑层绿伪称通过。
5. 失败先二分：API 误用 / 时序 / 数据未加载 / 环境 / 产品缺陷。页面 FAIL 先双侧核实（app.json 注册 + 目录存在）排除脚本清单漂移（规则 §48 ③）。
6. 防假通过：spawnSync 超时 `status === null` 必须判败，禁止“解析不到 = 通过”。
7. 运行时产物（.last-testdata.json、artifacts/）不入库，已 gitignore。

### 流程
1. 明确回归清单（对应 REGISTRY 编号与验收步骤）。
2. 判断每项能否在模拟器自动化：
   - 能：写用例（页面 reLaunch + waitFor + data/text 断言）
   - 不能：标「真机必验」并写原因（原生弹窗 / 断网 / 真后台 / 支付 / 定位 / 推送）
3. 先跑既有脚本：`npm run test:e2e`（P0 页面）、`npm run test:e2e:flows`（P1 链路）、逻辑层脚本按需。
4. 定向用例：dev 造数 → 目标状态 → 读 `page.data()` 与 `$$('text')` 断言（如配置文案落到页面）。
5. 收尾：purge + force prod + 回读 + 清理临时文件。

### 验证清单
- [ ] 用例总数与 PASS/FAIL 数字一致，无“缩水假通过”
- [ ] 造单已按 _id 清理，回读无残留
- [ ] `mock_gate.env = prod`
- [ ] 报告区分「自动化可证」与「真机必验」
- [ ] 结果登记到 REGISTRY / CHANGELOG

### 禁止事项
- 把原生弹窗流程写成“PASS”（无法点击就是无法验证）
- 凭单次超时结论改产品代码
- 用 `scope=all_istest` 全量删数据
- 未清理测试单就结束

### 输出格式
【概览（时间/用例数/通过/失败/真机必验）】→【自动化结果表】→【真机必验清单与原因】→【失败归因（产品 vs 脚本）】→【台账登记】

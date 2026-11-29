// tests/e2e/perf-baseline-probe.js
// 一次性性能基线探针：运行时取 wx.getPerformance() 启动/路由时序
// 不改 miniprogram/ 源码，利用小程序框架自动记录的 appLaunch/route/render entries
// 用法: node tests/e2e/perf-baseline-probe.js  (需 DevTools 已打开项目)
// 冷启数字：请先在 DevTools 点「编译」触发冷启，再跑本脚本；热启取到的是最近一次启动时序
const automator = require('miniprogram-automator');
const fs = require('fs');
const path = require('path');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');

const DAY = new Date().toISOString().slice(0, 10);
const OUT = path.join(__dirname, 'artifacts', `perf-${DAY}`);
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  await startDevTools();
  const mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
  if (!await waitForReady(mp, 30)) { console.error('FAIL: 30s 内未编译完成'); process.exit(1); }

  // 取当前实例 performance entries：同时探测 getEntries() 与各 entryType，判断取数方式
  const probe = await mp.evaluate(() => {
    try {
      const p = wx.getPerformance();
      if (!p) return { error: 'wx.getPerformance unavailable' };
      const types = ['appLaunch', 'route', 'render', 'navigation', 'script', 'firstRender'];
      const byType = {};
      types.forEach(t => {
        try { byType[t] = (p.getEntriesByType ? p.getEntriesByType(t) : []).map(e => ({
          name: e.name, entryType: e.entryType,
          startTime: Math.round(e.startTime), duration: Math.round(e.duration)
        })); } catch (e) { byType[t] = 'ERR:' + e.message; }
      });
      let all = [];
      try { all = (p.getEntries ? p.getEntries() : []).map(e => ({
        name: e.name, entryType: e.entryType,
        startTime: Math.round(e.startTime), duration: Math.round(e.duration)
      })); } catch (e) { all = 'ERR:' + e.message; }
      return { all, byType, hasGetEntries: !!p.getEntries, hasGetEntriesByType: !!p.getEntriesByType,
               timeOrigin: p.timeOrigin };
    } catch (e) { return { error: e.message }; }
  });
  fs.writeFileSync(path.join(OUT, 'perf-probe.json'), JSON.stringify(probe, null, 2));

  console.log('=== performance 探测 ===');
  if (probe.error) { console.log('ERROR:', probe.error); }
  else {
    console.log(`  getEntries() 可用=${probe.hasGetEntries}, getEntriesByType 可用=${probe.hasGetEntriesByType}, timeOrigin=${probe.timeOrigin}`);
    console.log(`  getEntries() 总数=${Array.isArray(probe.all) ? probe.all.length : probe.all}`);
    Object.keys(probe.byType).forEach(t => {
      const v = probe.byType[t];
      console.log(`  [${t}] ${Array.isArray(v) ? v.length + ' 条' : v}`);
      if (Array.isArray(v)) v.forEach(e => console.log(`      ${e.name} start=${e.startTime}ms dur=${e.duration}ms`));
    });
  }

  // 启动相关（appLaunch / firstRender）
  const launchEntries = (probe.error || !Array.isArray(probe.all)) ? [] :
    probe.all.filter(e => /launch|firstRender/i.test((e.entryType || '') + (e.name || '')));
  console.log('\n=== 启动时序（冷/热启取决于 DevTools 当前实例）===');
  if (launchEntries.length === 0) console.log('  （无 appLaunch/firstRender entry，需冷启后重跑或改用真机/Audits）');
  launchEntries.forEach(e => console.log(`  ${e.entryType}/${e.name}: start=${e.startTime}ms duration=${e.duration}ms`));

  await mp.disconnect();
  console.log('\nartifacts ->', OUT);
})();

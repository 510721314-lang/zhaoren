// POC 阶段0 v2：修复 automator evaluate 长挂超时（改多次短 evaluate 轮询）
// 增补 get() 读权限对照（watch 过滤 vs 客户端直读）
const automator = require('miniprogram-automator');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');
const ORDER_ID = '03fcdd65846859355374aa9bd628b687';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  const result = { init: null, getProbe: null, addProbe: null, postNav: null, closeOk: null, watchErr: null };
  const watchdog = setTimeout(() => { console.log('[WATCHDOG] 240s 强制收尾'); output(); process.exit(3); }, 240000);
  function output() { console.log('POC_SUMMARY ' + JSON.stringify(result)); }
  // 短轮询：每次 evaluate 只挂 ≤8s，循环 n 次
  async function pollEvents(mp, sec, label) {
    const rounds = Math.ceil(sec / 8);
    for (let i = 0; i < rounds; i++) {
      const r = await mp.evaluate(async () => {
        const evs = wx.__pocEvents || [];
        const t0 = Date.now();
        while (Date.now() - t0 < 6000) {
          const now = wx.__pocEvents || [];
          const addEv = now.find((e) => (e.dataType || []).indexOf('add') >= 0);
          if (addEv) return { found: true, ev: addEv, total: now.length };
          await new Promise((res) => setTimeout(res, 500));
        }
        return { found: false, total: evs.length, watchError: wx.__pocWatchError || null };
      });
      if (r.found) { console.log('[' + label + '] HIT ' + JSON.stringify(r)); return r; }
      process.stdout.write('.');
      if (r.watchError) { console.log('[' + label + '] watchError=' + r.watchError); }
    }
    const last = await mp.evaluate(() => ({ found: false, total: (wx.__pocEvents || []).length, watchError: wx.__pocWatchError || null }));
    console.log('[' + label + '] MISS ' + JSON.stringify(last));
    return last;
  }

  try {
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    console.log('[CONNECT] OK');
    await waitForReady(mp, 30);
    await mp.reLaunch('/pages-v2/index/index');
    await sleep(3000);

    // get() 读权限对照（v3：自定义规则引用 doc.participants → 查询必须自带 participants 过滤，否则 fail-closed 拒绝）
    const getRes = await mp.evaluate(async ({ orderId }) => {
      try {
        const me = (wx.getStorageSync('userInfo') || {}).openid;
        if (!me) return { ok: false, err: 'no openid in storage' };
        const db = wx.cloud.database();
        const _ = db.command;
        // 官方示例（协作文档/群聊系统）：in doc.<数组> 规则的查询必须用 _.in(['{openid}'])
        const r = await db.collection('im_message').where({ order_id: orderId, is_deleted: false, participants: _.in(['{openid}']) }).limit(5).get();
        return { ok: true, me, docs: (r.data || []).length, texts: (r.data || []).map((d) => d.text) };
      } catch (e) { return { ok: false, err: (e && (e.errMsg || e.message)) || String(e) }; }
    }, { orderId: ORDER_ID });
    result.getProbe = getRes;
    console.log('[GET-PROBE] ' + JSON.stringify(getRes));

    // watch 建立（v2：先非阻塞建 watcher 立即返回，再 ≤8s 短轮询取 init 结果——治本单次长挂 evaluate 超过 automator RPC 超时）
    const setupRes = await mp.evaluate(({ orderId }) => {
      try {
        const db = wx.cloud.database();
        const _ = db.command;
        const me = (wx.getStorageSync('userInfo') || {}).openid;
        if (!me) return { ok: false, err: 'no openid in storage' };
        wx.__pocMe = me;
        const t0 = Date.now();
        wx.__pocEvents = [];
        wx.__pocWatchError = null;
        wx.__pocInitDone = false;
        wx.__pocInitResult = null;
        const watcher = db.collection('im_message')
          .where({ order_id: orderId, is_deleted: false, participants: _.in(['{openid}']) })
          .orderBy('created_at', 'desc').limit(50)
          .watch({
            onChange: (snap) => {
              if (snap.type === 'init') {
                if (!wx.__pocInitDone) {
                  wx.__pocInitDone = true;
                  wx.__pocInitResult = { ok: true, initMs: Date.now() - t0, docs: snap.docs.length,
                    texts: snap.docs.map((d) => d.text) };
                }
              } else {
                wx.__pocEvents = (wx.__pocEvents || []).concat([{
                  t: Date.now(),
                  dataType: (snap.docChanges || []).map((c) => c.dataType),
                  texts: (snap.docChanges || []).map((c) => c.doc && c.doc.text),
                  docsLen: snap.docs.length
                }]);
              }
            },
            onError: (err) => {
              wx.__pocWatchError = (err && err.message) || String(err);
              if (!wx.__pocInitResult) wx.__pocInitResult = { ok: false, err: wx.__pocWatchError };
            }
          });
        wx.__pocWatcher = watcher;
        return { ok: true, setupMs: Date.now() - t0 };
      } catch (e) { return { ok: false, err: 'throw: ' + ((e && e.message) || String(e)) }; }
    }, { orderId: ORDER_ID });
    console.log('[PROBE-2 SETUP] ' + JSON.stringify(setupRes));
    let initRes = { ok: false, err: 'init not settled in 40s' };
    if (setupRes.ok) {
      for (let i = 0; i < 20; i++) {
        await sleep(2000);
        const chk = await mp.evaluate(() => ({ done: wx.__pocInitDone, res: wx.__pocInitResult, watchError: wx.__pocWatchError }));
        if (chk.res) { initRes = chk.res; break; }
        process.stdout.write('.');
      }
    } else { initRes = setupRes; }
    result.init = initRes;
    console.log('[PROBE-2 INIT] ' + JSON.stringify(initRes));
    if (!initRes.ok) {
      console.log('[GO-NOGO] watch 建立失败');
      output(); clearTimeout(watchdog); await mp.disconnect(); process.exit(2);
    }

    // 探针1：插入后 60s 短轮询
    console.log('[SHELL-ACTION-1] 请立即插入 POC_ADD_2（60s 窗口）');
    const addRes = await pollEvents(mp, 60, 'PROBE-1 ADD');
    result.addProbe = addRes;

    // 探针3：跨页后 30s 短轮询
    await mp.reLaunch('/pages-v2/orders/orders');
    await sleep(3000);
    console.log('[SHELL-ACTION-2] 已 reLaunch 订单列表，请立即插入 POC_ADD_3（30s 窗口）');
    const navRes = await pollEvents(mp, 30, 'PROBE-3 POST-NAV');
    result.postNav = navRes;

    // close
    const closeRes = await mp.evaluate(() => {
      try { const w = wx.__pocWatcher; if (!w) return { ok: false, err: 'watcher missing' }; w.close(); return { ok: true }; }
      catch (e) { return { ok: false, err: (e && e.message) || String(e) }; }
    });
    result.closeOk = closeRes;
    console.log('[CLOSE] ' + JSON.stringify(closeRes));
  } catch (e) {
    result.watchErr = (e && e.message) || String(e);
    console.log('[FATAL] ' + result.watchErr);
  } finally {
    output(); clearTimeout(watchdog);
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }
  process.exit(result.addProbe && result.addProbe.found ? 0 : 2);
})();

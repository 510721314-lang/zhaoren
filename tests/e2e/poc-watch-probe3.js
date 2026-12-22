// POC v3：self-add 探针——登录者自己创建文档（权限允许），watch 是否收到 add 推送
// 判定 watch 机制本身完好性（问题仅在权限模型 or 推送也异常）
const automator = require('miniprogram-automator');
const { PORT, startDevTools, waitForReady } = require('./devtools-launcher');
const ORDER_ID = '03fcdd65846859355374aa9bd628b687';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  let mp = null;
  const result = { init: null, selfAdd: null, closeOk: null, watchErr: null };
  const watchdog = setTimeout(() => { console.log('[WATCHDOG] 180s 强制收尾'); output(); process.exit(3); }, 180000);
  function output() { console.log('POC_V3_SUMMARY ' + JSON.stringify(result)); }
  try {
    await startDevTools();
    mp = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${PORT}` });
    console.log('[CONNECT] OK');
    await waitForReady(mp, 30);
    await mp.reLaunch('/pages-v2/index/index');
    await sleep(3000);

    // watch 建立（v2：先非阻塞建 watcher 立即返回，再 ≤8s 短轮询取 init 结果——治本单次长挂 evaluate）
    const setupRes = await mp.evaluate(({ orderId }) => {
      try {
        const db = wx.cloud.database();
        const _ = db.command;
        const me = (wx.getStorageSync('userInfo') || {}).openid;
        if (!me) return { ok: false, err: 'no openid in storage' };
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
                if (!wx.__pocInitDone) { wx.__pocInitDone = true; wx.__pocInitResult = { ok: true, initMs: Date.now() - t0, docs: snap.docs.length }; }
              } else {
                wx.__pocEvents = (wx.__pocEvents || []).concat([{ t: Date.now(), dataType: (snap.docChanges || []).map((c) => c.dataType), texts: (snap.docChanges || []).map((c) => c.doc && c.doc.text), docsLen: snap.docs.length }]);
              }
            },
            onError: (err) => { wx.__pocWatchError = (err && err.message) || String(err); if (!wx.__pocInitResult) wx.__pocInitResult = { ok: false, err: wx.__pocWatchError }; }
          });
        wx.__pocWatcher = watcher;
        return { ok: true, setupMs: Date.now() - t0 };
      } catch (e) { return { ok: false, err: 'throw: ' + ((e && e.message) || String(e)) }; }
    }, { orderId: ORDER_ID });
    console.log('[SETUP] ' + JSON.stringify(setupRes));
    let initRes = { ok: false, err: 'init not settled in 40s' };
    if (setupRes.ok) {
      for (let i = 0; i < 20; i++) {
        await sleep(2000);
        const chk = await mp.evaluate(() => ({ res: wx.__pocInitResult }));
        if (chk.res) { initRes = chk.res; break; }
        process.stdout.write('.');
      }
    } else { initRes = setupRes; }
    result.init = initRes;
    console.log('[INIT] ' + JSON.stringify(initRes));
    if (!initRes.ok) { output(); clearTimeout(watchdog); await mp.disconnect(); process.exit(2); }

    // self-add（创建者=模拟器登录者，权限允许）+ 30s 短轮询
    const addThenPoll = await mp.evaluate(async ({ orderId }) => {
      try {
        const db = wx.cloud.database();
        const r = await db.collection('im_message').add({
          data: { conv_id: 'poc_probe_conv', order_id: orderId, from_openid: 'POC_SELF_ADD', from_role: 'user',
            type: 'text', text: 'POC_SELF_ADD_1', template_id: '', created_at: Date.now(), updated_at: Date.now(), is_deleted: false }
        });
        return { added: true, selfId: r._id ? String(r._id) : null };
      } catch (e) { return { added: false, err: (e && (e.errMsg || e.message)) || String(e) }; }
    }, { orderId: ORDER_ID });
    console.log('[SELF-ADD WRITE] ' + JSON.stringify(addThenPoll));

    let selfAdd = { found: false };
    for (let i = 0; i < 4; i++) {
      const r = await mp.evaluate(async () => {
        const t0 = Date.now();
        while (Date.now() - t0 < 6000) {
          const evs = wx.__pocEvents || [];
          const addEv = evs.find((e) => (e.dataType || []).indexOf('add') >= 0);
          if (addEv) return { found: true, ev: addEv, total: evs.length };
          await new Promise((res) => setTimeout(res, 500));
        }
        return { found: false, total: (wx.__pocEvents || []).length, watchError: wx.__pocWatchError || null };
      });
      if (r.found) { selfAdd = r; break; }
      process.stdout.write('.');
      selfAdd = r;
    }
    result.selfAdd = selfAdd;
    console.log('[SELF-ADD EVENT] ' + JSON.stringify(selfAdd));

    const closeRes = await mp.evaluate(() => { try { wx.__pocWatcher.close(); return { ok: true }; } catch (e) { return { ok: false, err: (e && e.message) || String(e) }; } });
    result.closeOk = closeRes;
    console.log('[CLOSE] ' + JSON.stringify(closeRes));
  } catch (e) {
    result.watchErr = (e && e.message) || String(e);
    console.log('[FATAL] ' + result.watchErr);
  } finally {
    output(); clearTimeout(watchdog);
    if (mp) { try { await mp.disconnect(); } catch (_) {} }
  }
  process.exit(result.selfAdd && result.selfAdd.found ? 0 : 2);
})();

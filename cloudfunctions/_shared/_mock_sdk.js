// 测试用 wx-server-sdk mock（仅入口层契约测试用，永不进入运行时部署）
// 设计目标：可编程「集合数据 + 调用记录」，让测试断言「输入 → 返回码」契约，
// 而无需真实 CloudBase。被 cloudfunctions/_shared/*.entry.test.js 通过 Module._load 拦截注入。
//
// 用法：
//   const sdk = makeSdk({ openid, store, writes });
//   await main({ action, order_id, mock_openid }, {});
//   assert.strictEqual(result.code, 'oa_not_owner');
//   // 写入断言: assert.deepStrictEqual(sdk.writes.order_main, [ {...} ])

function makeSentinel(name) {
  return function (...args) {
    const sent = { __sentinel: name, args };
    // 字段级命令链: 真实 CloudBase 支持 _.gte(x).and(_.lte(y)) 组合区间;
    // mock 归一为 'and_field' 哨兵, 由 matchVal 逐子条件求值(与运行时同语义)
    sent.and = function (other) { return { __sentinel: 'and_field', args: [sent, other] }; };
    return sent;
  };
}

// db.command.aggregate 操作符（$.sum 等）→ 透传标记
const aggregateProxy = new Proxy({}, {
  get(_t, prop) { return makeSentinel('agg.' + prop); }
});

// db.command 操作符（_.gte / _.inc / _.push / _.or 等）→ 透传标记，不参与断言
const commandProxy = new Proxy({}, {
  get(_t, prop) {
    if (prop === 'aggregate') return aggregateProxy;
    if (prop === 'or' || prop === 'and') {
      // 真实 CloudBase 支持数组形参 _.and([c1, c2]); 兼容变参 _.and(c1, c2)。数组形参须直接取数组, 不能包一层
      return (...args) => ({ __op: prop, args: (args.length === 1 && Array.isArray(args[0])) ? args[0] : args });
    }
    return makeSentinel(prop);
  }
});

  function makeSdk(opts = {}) {
  const openid = opts.openid != null ? opts.openid : 'test_openid';
  // store: { collectionName: { docId: docData } }  —— 模拟 doc().get() / where().get()
  const store = opts.store || {};
  // agg: { collectionName: [ {total, tip, ...} ] }  —— 模拟 aggregate().end() 的 list
  const agg = opts.agg || {};
  // 写入捕获：{ collectionName: [ {where, data} ... ] }
  const writes = {};
  const calls = [];
  let inTx = false; // 事务上下文: 事务内 update 不回写 store(模拟事务回滚语义), 仅事务外回写

  // doc.update 回写 store: 支持点路径 key('a.b.c') 与 _.inc sentinel —— 供「先 update 再重读」链路(如 confirm_item 全齐转 S0)构造真值
  function applyUpdateData(target, data) {
    if (!data || typeof data !== 'object') return;
    for (const k of Object.keys(data)) {
      const v = data[k];
      const segs = k.split('.');
      let cur = target;
      for (let i = 0; i < segs.length - 1; i++) {
        if (cur[segs[i]] == null || typeof cur[segs[i]] !== 'object') cur[segs[i]] = {};
        cur = cur[segs[i]];
      }
      const last = segs[segs.length - 1];
      if (v && typeof v === 'object' && v.__sentinel === 'set') {
        cur[last] = v.args[0]; // db.command.set: 整值替换对象/数组(防真实 CloudBase update 深层合并保留旧键)
      } else if (v && typeof v === 'object' && v.__sentinel === 'inc') {
        cur[last] = (typeof cur[last] === 'number' ? cur[last] : 0) + (v.args[0] || 0);
      } else {
        cur[last] = v;
      }
    }
  }

  function collection(name) {
    calls.push({ method: 'collection', name });
    let chainSkip = 0; let chainLimit = 0;
    return {
      // 顶层链式分页桩（export_collection 用 col(name).skip(n).limit(n).get()）
      skip(n) { chainSkip = Number(n) || 0; return this; },
      limit(n) { chainLimit = Number(n) || 0; return this; },
      orderBy() { return this; },
      field() { return this; },
      async get() {
        calls.push({ method: 'get', name });
        const all = store[name] ? Object.values(store[name]) : [];
        const end = chainLimit > 0 ? chainSkip + chainLimit : undefined;
        return { data: all.slice(chainSkip, end) };
      },
      async count() {
        calls.push({ method: 'count', name });
        // opt-in(默认关闭, 既有用例零影响): 按集合名伪造 count 结果, 供导出口径边界用例
        const t = opts.countTotals && opts.countTotals[name];
        return { total: Number.isFinite(t) ? t : 0 };
      },
      async createCollection() {
        calls.push({ method: 'createCollection', name });
        return {};
      },
      async createIndex() {
        calls.push({ method: 'createIndex', name });
        return {};
      },
      async add(payload) {
        calls.push({ method: 'add', name, payload });
        (writes[name] = writes[name] || []).push({ add: true, data: payload && payload.data });
        // opt-in(默认关闭, 既有用例零影响): 模拟 add 失败(如唯一索引冲突 dup-key)
        // 传函数 (name, payload) => error|null, 或传对象 { [collectionName]: error }
        const rej = typeof opts.addReject === 'function' ? opts.addReject(name, payload)
          : (opts.addReject ? opts.addReject[name] : null);
        if (rej) throw rej;
        const _id = 'mock_id_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
        // opt-in(默认关闭, 既有用例零影响): addWritesBack 模拟 add 后写入 store(支持 data._id 自定义主键),
        // 供「先 add 再查询/幂等重放」链路(如 TP-5 虚拟台账 statement_generate_async)构造真值
        if (opts.addWritesBack && payload && payload.data) {
          const docId = payload.data._id || _id;
          store[name] = store[name] || {};
          store[name][docId] = Object.assign({ _id: docId }, payload.data);
          return { _id: docId };
        }
        return { _id };
      },
      aggregate() {
        calls.push({ method: 'aggregate', name });
        const chain = {
          match() { return chain; },
          group() { return chain; },
          async end() {
            calls.push({ method: 'aggregate.end', name });
            return { list: agg[name] || [] };
          }
        };
        return chain;
      },
      doc(id) {
        return {
          async get() {
            calls.push({ method: 'doc.get', name, id });
            const d = (store[name] && store[name][id]) || null;
            return { data: d };
          },
          async update(payload) {
            calls.push({ method: 'doc.update', name, id, payload });
            (writes[name] = writes[name] || []).push({ doc: id, data: payload && payload.data });
            // opt-in(默认关闭, 既有用例零影响): doc.update 回写 store
            if (opts.docUpdateWritesBack && store[name] && store[name][id]) {
              applyUpdateData(store[name][id], payload && payload.data);
            }
            return { stats: { updated: 1 } };
          },
          async set(payload) {
            calls.push({ method: 'doc.set', name, id, payload });
            (writes[name] = writes[name] || []).push({ doc: id, set: true, data: payload && payload.data });
            return { stats: { updated: 1 } };
          },
          async remove() {
            calls.push({ method: 'doc.remove', name, id });
            (writes[name] = writes[name] || []).push({ doc: id, remove: true });
            // opt-in: docUpdateWritesBack 时同步删除 store 文档(供清理批次类定时器入口测试断言)
            if (opts.docUpdateWritesBack && store[name] && store[name][id]) {
              delete store[name][id];
              return { stats: { removed: 1 } };
            }
            return { stats: { removed: 1 } };
          }
        };
      },
      where(query) {
        const q = query || {};
        // 解释 db.command 操作符哨兵，让带 _.neq / _.in / _.gte 等的查询能正确匹配
        const matchVal = (dv, qv) => {
          // 对齐真实 MongoDB/cloudbase: 等值查询 {field: null} 匹配字段值为 null 或字段缺失(undefined)
          if (qv === null) return dv === null || dv === undefined;
          if (qv && typeof qv === 'object' && qv.__sentinel) {
            // 字段级命令链 and_field(来自 _.gte(x).and(_.lte(y))): 子条件须全部成立
            if (qv.__sentinel === 'and_field') {
              return (qv.args || []).every((sub) => matchVal(dv, sub));
            }
            const op = qv.__sentinel, a = qv.args || [];
            switch (op) {
              case 'neq': return dv !== a[0];
              case 'eq': return a[0] === null ? (dv === null || dv === undefined) : dv === a[0];
              case 'in': return Array.isArray(a[0]) && a[0].includes(dv);
              case 'nin': return !(Array.isArray(a[0]) && a[0].includes(dv));
              case 'gt': return typeof dv === 'number' && dv > a[0];
              case 'gte': return typeof dv === 'number' && dv >= a[0];
              case 'lt': return typeof dv === 'number' && dv < a[0];
              case 'lte': return typeof dv === 'number' && dv <= a[0];
              case 'exists': return (dv !== undefined) === a[0];
              default: return dv === qv;
            }
          }
          return dv === qv;
        };
        // 点路径取值: 'a.b.c' → 嵌套遍历; 无点则等价 doc[p](向后兼容)
        const getPath = (obj, p) => {
          if (obj == null) return undefined;
          if (p.indexOf('.') === -1) return obj[p];
          return p.split('.').reduce((o, seg) => (o == null ? undefined : o[seg]), obj);
        };
        const matchDoc = (doc) => matchQuery(doc, q);
        // 递归求值: 支持嵌套逻辑算子(如 _.and([ 普通对象, _.or([...]) ]) —— priceRangeWhere 的真实用法)
        function matchQuery(doc, ex) {
          if (ex && typeof ex === 'object' && ex.__op) {
            const subs = ex.args || [];
            if (ex.__op === 'or') return subs.some((s) => matchQuery(doc, s));
            if (ex.__op === 'and') return subs.every((s) => matchQuery(doc, s));
          }
          return Object.keys(ex || {}).every((k) => matchVal(getPath(doc, k), ex[k]));
        }
        return {
          limit() { return this; },
          orderBy() { return this; },
          skip() { return this; },
          field() { return this; }, // 字段投影桩：不影响 fail-code 契约断言
          async get() {
            calls.push({ method: 'where.get', name, query: q });
            const all = store[name] ? Object.values(store[name]) : [];
            return { data: all.filter(matchDoc) };
          },
          async count() {
            calls.push({ method: 'where.count', name, query: q });
            // countFromStore: 按 where 条件真实计数(默认仍返回 0, 保持既有用例语义不变)
            if (opts.countFromStore) {
              const all = store[name] ? Object.values(store[name]) : [];
              return { total: all.filter(matchDoc).length };
            }
            return { total: 0 };
          },
          async update(data) {
            calls.push({ method: 'where.update', name, query: q, data });
            (writes[name] = writes[name] || []).push({ where: q, data: data && data.data });
            // opt-in(默认关闭, 既有用例零影响): 模拟 where.update 抛错(如补偿二次失败), 传函数 (name,query)=>error|null 或 {[name]:error}
            const rej = typeof opts.updateReject === 'function' ? opts.updateReject(name, q)
              : (opts.updateReject ? opts.updateReject[name] : null);
            if (rej) throw rej;
            // updateCount 用于模拟 CAS 未抢到(updated=0): 默认 1(命中), 可传数字或 (name,query)=>n
            const n = typeof opts.updateCount === 'function' ? opts.updateCount(name, q)
              : (opts.updateCount == null ? 1 : opts.updateCount);
            // opt-in(默认关闭, 既有用例零影响): where.update 命中后回写 store, 让调用方重读 fresh 读到新值(对齐 doc.update)
            // 事务内不回写: 模拟事务回滚(事务失败时事务内更新不应泄露到 store)
            if (opts.docUpdateWritesBack && !inTx && n === 1 && store[name]) {
              for (const doc of Object.values(store[name])) {
                if (matchDoc(doc)) applyUpdateData(doc, data && data.data);
              }
            }
            return { stats: { updated: n } };
          }
        };
      }
    };
  }

  const db = {
    collection,
    async createCollection() { return {}; },
    // 事务: 复用同一 collection 工厂, 事务对象持 collection(name) 满足 t.collection(...).add/doc().get/update
    async runTransaction(fn) {
      calls.push({ method: 'runTransaction' });
      // opt-in(默认关闭, 既有用例零影响): 模拟事务体抛错, 触发调用方补偿路径测试(评审#8/#7)
      const rej = typeof opts.txReject === 'function' ? opts.txReject() : opts.txReject;
      if (rej) throw rej;
      inTx = true;
      try {
        return await fn({ collection });
      } finally {
        inTx = false;
      }
    },
    get command() { return commandProxy; }
  };

  const sdk = {
    DYNAMIC_CURRENT_ENV: 'test-env',
    init() {},
    database() { calls.push({ method: 'database' }); return db; },
    getWXContext() { return { OPENID: openid }; },
    openapi: {
      // 2026-11-02 方案A: 允许测试注入订阅发送失败(如 errCode=43101), 默认成功
      subscribeMessage: { send: opts.subMsgSend || (async () => ({ errMsg: 'send:ok' })) },
      security: { msgSecCheck: async () => ({ errCode: 0 }) }
    },
    // 测试断言面
    _store: store,
    writes,
    calls
  };
  return sdk;
}

module.exports = { makeSdk };

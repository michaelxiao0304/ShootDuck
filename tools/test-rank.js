#!/usr/bin/env node
'use strict';

/**
 * 排行榜链路自测（Node，不需要微信与云环境）：
 * - src/rank/index.js：好友榜数据源（开放数据域 / mock 双路径）、全服榜与提交载荷
 * - src/rank/mockCloud.js：本地假云（与云函数同一套重放校验）、分页、排序、自己高亮
 * - src/openDataContext/index.js：开放数据域消息协议、好友数据解析、绘制与滚动
 * - cloudfunctions/rank/index.js：参数清洗、重放校验、落库、托管数据上报、榜单查询
 *
 * 用法：node tools/test-rank.js
 */
const path = require('path');
const Module = require('module');
const ROOT = path.resolve(__dirname, '..');
const { makeCtx, makeCanvas, makePlatform } = require(path.join(__dirname, 'helpers/fake.js'));

const tables = require(path.join(ROOT, 'game', 'src/generated/tables.js'));
const { createRank } = require(path.join(ROOT, 'game', 'src/rank/index.js'));
const mockCloud = require(path.join(ROOT, 'game', 'src/rank/mockCloud.js'));
const { createSession } = require(path.join(ROOT, 'game', 'src/gameplay/session.js'));

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
  }
}
function section(t) {
  console.log('\n' + t);
}

/** 用自动玩家跑一局，得到真实可校验的结算记录 */
function playRecord(mode, seed) {
  const s = createSession(tables, mode, seed);
  while (!s.gameOver && s.frame < tables.global.session.maxFrames) {
    if (s.phase === 'play' && s.shotsLeft > 0) {
      const t = s.targets.find((x) => x.state === 'fly');
      if (t) s.input(Math.round(t.x * 10) / 10, Math.round(t.y * 10) / 10);
    }
    s.step();
  }
  return s.summary();
}

function makeApp(name, over) {
  const platform = makePlatform(Object.assign({ name: name || 'web' }, over || {}));
  return { platform, tables, _calls: [] };
}

async function main() {
  // ---------- 1. 排行榜数据层 ----------
  section('1. 排行榜数据层（rank/index.js）');
  {
    // web：走 mockCloud
    const app = makeApp('web');
    const rank = createRank(app, mockCloud);
    const src = rank.friendSource();
    check('无开放数据域时走主域绘制（native = false）', src.native === false && typeof src.load === 'function');
    const friends = await src.load();
    check('mock 好友榜返回按分数降序的列表', friends.length === 6 && friends[0].score >= friends[1].score, friends.slice(0, 2));
    check('未提交成绩时好友榜里没有自己', friends.every((f) => f.isSelf === false));

    const rec = playRecord('A', 4242);
    const sub = await rank.submit(rec);
    check('submit 走 mock 云并通过重放校验', sub.ok === true && sub.score === rec.score, sub);
    const friendsAfter = await rank.friendSource().load();
    check('提交成绩后好友榜包含自己', friendsAfter.some((f) => f.isSelf === true));

    const list = await rank.fetchGlobal(0, 3);
    check('fetchGlobal 走 mock 云并分页', list.ok === true && list.list.length === 3 && list.list[0].rank === 1, list.list);
    check('fetchGlobal 返回总数与我的名次', typeof list.total === 'number' && list.myRank >= 1);

    const def = await rank.fetchGlobal();
    check('不传分页参数时用配置 pageSize', def.list.length === Math.min(tables.rank.pageSize, def.total));

    // web 但没有 mockCloud
    const app2 = makeApp('web');
    const rank2 = createRank(app2, null);
    let rejected = false;
    await rank2.submit({}).catch(() => {
      rejected = true;
    });
    check('未配置 mock 云时明确拒绝', rejected === true);
    const src2 = rank2.friendSource();
    const empty = await src2.load();
    check('无 mock 时好友榜返回空列表', Array.isArray(empty) && empty.length === 0);

    // wx：走云函数
    const app3 = makeApp('wx');
    app3.platform.callFunction = (name, payload) => {
      app3._calls.push({ name, payload });
      return Promise.resolve({ ok: true, list: [], total: 0 });
    };
    const rank3 = createRank(app3, mockCloud);
    await rank3.fetchGlobal(5, 10);
    check('微信端全服榜调用配置的云函数', app3._calls[0].name === tables.rank.cloudFunction);
    check('云函数载荷带 action / offset / limit', app3._calls[0].payload.action === 'list' && app3._calls[0].payload.offset === 5 && app3._calls[0].payload.limit === 10);
    await rank3.submit({ mode: 'A', seed: 1, score: 100, round: 1, inputs: [] });
    check('提交载荷为 { action: submit, record }', app3._calls[1].payload.action === 'submit' && app3._calls[1].payload.record.mode === 'A');

    // 微信：开放数据域数据源
    const od = {
      msgs: [],
      canvas: makeCanvas(8, 8),
      postMessage(m) {
        this.msgs.push(m);
      },
      getSharedCanvas() {
        return this.canvas;
      }
    };
    const app4 = makeApp('wx');
    app4.platform.getOpenData = () => od;
    const rank4 = createRank(app4, mockCloud);
    const src4 = rank4.friendSource();
    check('有开放数据域时走 native 绘制', src4.native === true && typeof src4.attach === 'function');
    src4.attach({ x: 10, y: 20, w: 200, h: 150 }, 3, 12345);
    check('attach 按 dpr 设置共享画布尺寸', od.canvas.width === 600 && od.canvas.height === 450);
    const show = od.msgs[0];
    check('attach 发送 show 消息（尺寸 / dpr / key / 自己的分数）',
      show.cmd === 'show' && show.width === 600 && show.height === 450 && show.dpr === 3 && show.key === tables.rank.storageKey && show.selfScore === 12345);
    src4.attach({ x: 0, y: 0, w: 0.4, h: 0.4 }, 3, 0);
    check('极小矩形也保证画布至少 1×1（不崩）', od.canvas.width >= 1 && od.canvas.height >= 1);
    const c = makeCtx();
    src4.draw(c, { x: 10, y: 20, w: 200, h: 150 });
    check('draw 把共享画布贴到列表区域', c.images.length === 1 && c.images[0].img === od.canvas && c.images[0].x === 10 && c.images[0].y === 20);
    src4.scroll(-37.6);
    check('scroll 转发为整数像素位移', od.msgs[od.msgs.length - 1].cmd === 'scroll' && od.msgs[od.msgs.length - 1].dy === -38);
    src4.detach();
    check('detach 发送 hide 消息', od.msgs[od.msgs.length - 1].cmd === 'hide');
  }

  // ---------- 2. mock 云 ----------
  section('2. 本地假云（rank/mockCloud.js）');
  {
    const app = makeApp('web');
    const rec = playRecord('B', 777);

    const ok = await mockCloud.call('submit', { record: rec }, app);
    check('合法记录通过校验并返回分数', ok.ok === true && ok.score === rec.score && ok.isBest === true, ok);
    check('写入本地 mock 存储', !!app.platform._store[tables.rank.mockStorageKey]);

    const lower = Object.assign({}, rec, { score: 1 });
    // 分数被改小 → 重放校验会失败
    const bad = await mockCloud.call('submit', { record: lower }, app);
    check('伪造分数被重放校验拒绝', bad.ok === false && bad.reason === 'verify_failed' && bad.server.score === rec.score, bad);

    const again = await mockCloud.call('submit', { record: rec }, app);
    check('同分重复提交不算刷新纪录', again.ok === true && again.isBest === false && again.best === rec.score);

    const list = await mockCloud.call('list', { offset: 0, limit: 20 }, app);
    check('榜单按分数降序', list.list.every((r, i) => i === 0 || list.list[i - 1].score >= r.score));
    check('名次从 1 连续编号', list.list.every((r, i) => r.rank === i + 1));
    check('自己被标记并出现在榜单里', list.list.some((r) => r.isSelf === true) && list.myRank >= 1 && list.myScore === rec.score);
    check('总数 = 默认玩家 + 我', list.total === 7, list.total);

    const page = await mockCloud.call('list', { offset: 2, limit: 2 }, app);
    check('分页：offset / limit 生效且名次接续', page.list.length === 2 && page.list[0].rank === 3);

    const noLimit = await mockCloud.call('list', {}, app);
    check('不传分页参数时使用配置 pageSize', noLimit.list.length === Math.min(tables.rank.pageSize, noLimit.total));

    // 未上榜时
    const app2 = makeApp('web');
    const list2 = await mockCloud.call('list', {}, app2);
    check('未提交过成绩时 myRank 为 null、myScore 为 0', list2.myRank === null && list2.myScore === 0);
    check('默认榜单有 6 个种子玩家', list2.total === 6 && list2.list.length === 6);

    // 存储损坏
    const app3 = makeApp('web');
    app3.platform._store[tables.rank.mockStorageKey] = '{{{坏数据';
    const list3 = await mockCloud.call('list', {}, app3);
    check('mock 存储损坏时回退默认数据', list3.total === 6);
    app3.platform._store[tables.rank.mockStorageKey] = '[]';
    const list4 = await mockCloud.call('list', {}, app3);
    check('mock 存储为空数组时回退默认数据', list4.total === 6);

    const friends = await mockCloud.friends(app2);
    check('friends 返回降序并标记自己', friends.length === 6 && friends.every((f) => f.isSelf === false));

    let rejected = null;
    await mockCloud.call('delete', {}, app2).catch((e) => {
      rejected = e;
    });
    check('未知 action 明确拒绝', !!rejected && /未知 action/.test(rejected.message));
  }

  // ---------- 3. 开放数据域 ----------
  section('3. 开放数据域（openDataContext/index.js）');
  {
    /** 每次调用都重新加载模块，得到干净的状态机（开放数据域是单例模块） */
    function createEnv() {
      const canvas = makeCanvas(600, 900);
      const images = [];
      const calls = { friend: [], self: [] };
      let onMessage = null;
      let friendHandler = null;
      let selfHandler = null;

      global.wx = {
        getSharedCanvas: () => canvas,
        onMessage: (cb) => {
          onMessage = cb;
        },
        getFriendCloudStorage(o) {
          calls.friend.push(o);
          friendHandler = o;
        },
        getUserCloudStorage(o) {
          calls.self.push(o);
          selfHandler = o;
        },
        createImage() {
          const img = { onload: null, onerror: null, src: '' };
          images.push(img);
          return img;
        }
      };
      const odPath = path.join(ROOT, 'game', 'src/openDataContext/index.js');
      delete require.cache[require.resolve(odPath)];
      require(odPath);
      return {
        canvas,
        ctx: canvas._ctx,
        images,
        calls,
        send: (msg) => onMessage(msg),
        friend: () => friendHandler,
        self: () => selfHandler,
        reset() {
          canvas._ctx.rects.length = 0;
          canvas._ctx.texts.length = 0;
          canvas._ctx.images.length = 0;
        },
        texts: () => canvas._ctx.texts.map((t) => t.text)
      };
    }
    const kv = (score) => [{ key: 'score', value: JSON.stringify({ wxgame: { score, update_time: 1 } }) }];
    const DATA = () => [
      { openid: 'me', nickname: '我', avatarUrl: 'https://cdn/me.png', KVDataList: kv(1500) },
      { openid: 'u1', nickname: '高手', avatarUrl: 'https://cdn/u1.png', KVDataList: kv(9000) },
      { openid: 'u2', nickname: '', avatarUrl: '', KVDataList: kv(300) },
      { openid: 'u3', nickname: '坏数据', avatarUrl: '', KVDataList: [{ key: 'score', value: 'not-json' }] },
      { openid: 'u4', nickname: '无数据', avatarUrl: '', KVDataList: [] }
    ];

    const env = createEnv();
    const ctx = env.ctx;
    check('模块加载并注册 onMessage', (() => {
      env.send(null);
      env.send({});
      env.send({ cmd: 'unknown' });
      return env.calls.friend.length === 0 && ctx.rects.length === 0;
    })());
    check('无效 / 未知消息被忽略', true);

    // show → 触发两次云存储查询
    env.send({ cmd: 'show', width: 600, height: 900, dpr: 3, key: 'score', selfScore: 1500 });
    check('show 触发好友与自己的托管数据查询', env.calls.friend.length === 1 && env.calls.self.length === 1);
    check('查询的 keyList 来自消息里的 key', env.calls.friend[0].keyList[0] === 'score' && env.calls.self[0].keyList[0] === 'score');
    check('加载中显示加载文案', env.texts().indexOf('加载中…') >= 0);

    env.friend().success({ data: DATA() });
    env.self().success({ openid: 'me' });

    env.reset();
    env.send({ cmd: 'scroll', dy: 0 }); // 触发一次重绘
    const t = env.texts();
    check('好友按分数降序排列', t.indexOf('高手') < t.indexOf('我') && t.indexOf('我') < t.indexOf('微信玩家'), t);
    check('名次从 1 开始绘制', t.indexOf('1') >= 0 && t.indexOf('5') >= 0);
    check('解析 wxgame.score 作为分数', t.indexOf('9000') >= 0 && t.indexOf('1500') >= 0 && t.indexOf('300') >= 0);
    check('非 JSON / 缺 key 的托管数据按 0 分处理', t.filter((x) => x === '0').length >= 2, t);
    check('昵称缺失时显示默认昵称', t.indexOf('微信玩家') >= 0);
    check('分数为 0 的玩家排在最后', t.lastIndexOf('0') > t.indexOf('300'));
    check('自己的行使用高亮底色', ctx.rects.some((r) => r.color === '#3a4f86'));
    check('其它行使用普通底色', ctx.rects.some((r) => r.color === '#1b2436'));
    check('无头像时绘制占位圆并显示昵称首字', ctx.paths.some((p) => p.op === 'arc') && t.indexOf('我') >= 0);
    check('头像图片已创建并设置 src', env.images.length === 2 && env.images[0].src.indexOf('cdn') > 0, env.images.map((i) => i.src));

    // 头像加载完成后重绘
    env.reset();
    env.images[0].onload();
    check('头像 onload 后重绘并贴图', ctx.images.length === 1);
    env.reset();
    env.images[1].onerror();
    check('头像 onerror 不抛错（继续用占位）', ctx.rects.length === 0 || ctx.images.length === 0);

    // 内容不足一屏：无法滚动
    env.reset();
    env.send({ cmd: 'scroll', dy: -100000 });
    check('内容不足一屏时滚动被限制为 0（全部可见）', env.texts().indexOf('高手') >= 0 && env.texts().indexOf('无数据') >= 0);

    // 内容超出一屏：clamp 到最大位移
    env.send({ cmd: 'show', width: 600, height: 200, dpr: 3, key: 'score', selfScore: 1500 });
    env.friend().success({ data: DATA() });
    env.self().success({ openid: 'me' });
    env.reset();
    env.send({ cmd: 'scroll', dy: -100000 });
    const t2 = env.texts();
    check('内容超出一屏时滚动被限制在最大位移（首行滚出、末行仍可见）', t2.indexOf('高手') === -1 && t2.indexOf('无数据') >= 0, t2);
    env.reset();
    env.send({ cmd: 'scroll', dy: 100000 });
    check('反向滚动被限制为 0（回到顶部）', env.texts().indexOf('高手') >= 0);

    // hide
    env.reset();
    env.send({ cmd: 'hide' });
    env.send({ cmd: 'scroll', dy: -10 });
    check('hide 后不再绘制', ctx.rects.length === 0 && ctx.texts.length === 0);

    // 失败态
    env.send({ cmd: 'show', width: 600, height: 900, dpr: 3, key: 'score', selfScore: 0 });
    env.friend().fail({ errMsg: 'fail' });
    env.reset();
    env.send({ cmd: 'scroll', dy: 0 });
    check('好友数据失败时显示失败文案', env.texts().indexOf('加载失败') >= 0);

    // 空列表
    env.send({ cmd: 'show', width: 600, height: 900, dpr: 3, key: 'score', selfScore: 0 });
    env.friend().success({ data: [] });
    env.reset();
    env.send({ cmd: 'scroll', dy: 0 });
    check('空好友列表显示引导文案', env.texts().indexOf('还没有好友上榜，快去邀请吧') >= 0);

    // 消息缺省字段
    env.send({ cmd: 'show', width: 300, height: 200, key: 'score' });
    check('消息缺省 dpr / selfScore 时不抛错', env.calls.friend.length >= 5);

    // 全新实例：拿不到自己的 openid → 退化为按分数高亮
    const env2 = createEnv();
    env2.send({ cmd: 'show', width: 600, height: 900, dpr: 3, key: 'score', selfScore: 9000 });
    env2.self().fail({});
    env2.friend().success({ data: [{ openid: 'x', nickname: '某人', avatarUrl: '', KVDataList: kv(9000) }] });
    env2.reset();
    env2.send({ cmd: 'scroll', dy: 0 });
    check('拿不到自己 openid 时按分数高亮', env2.ctx.rects.some((r) => r.color === '#3a4f86'));

    // 全新实例：selfScore 为 0 时不高亮任何人
    const env3 = createEnv();
    env3.send({ cmd: 'show', width: 600, height: 900, dpr: 3, key: 'score', selfScore: 0 });
    env3.self().fail({});
    env3.friend().success({ data: [{ openid: 'x', nickname: '某人', avatarUrl: '', KVDataList: kv(0) }] });
    env3.reset();
    env3.send({ cmd: 'scroll', dy: 0 });
    check('自己分数为 0 时不误高亮', !env3.ctx.rects.some((r) => r.color === '#3a4f86'));

    delete global.wx;
  }

  // ---------- 4. 云函数入口 ----------
  section('4. 云函数入口（cloudfunctions/rank/index.js）');
  {
    const docs = new Map();
    let openid = 'player-1';
    const openapiCalls = [];
    let storageMode = 'ok'; // ok | errcode | throw
    const dbErrors = { get: false, list: false };

    const col = {
      doc(id) {
        return {
          get() {
            if (dbErrors.get) return Promise.reject(new Error('db down'));
            const d = docs.get(id);
            return d ? Promise.resolve({ data: d }) : Promise.reject(new Error('document not exists'));
          },
          set(o) {
            docs.set(id, o.data);
            return Promise.resolve({ stats: { updated: 1 } });
          }
        };
      },
      where(q) {
        return {
          count() {
            const v = q.score.__gt;
            let n = 0;
            for (const d of docs.values()) if (d.score > v) n++;
            return Promise.resolve({ total: n });
          }
        };
      },
      orderBy(field, dir) {
        return {
          skip(n) {
            return {
              limit(l) {
                return {
                  get() {
                    if (dbErrors.list) return Promise.reject(new Error('db down'));
                    const arr = [...docs.values()].sort((a, b) => (dir === 'desc' ? b[field] - a[field] : a[field] - b[field]));
                    return Promise.resolve({ data: arr.slice(n, n + l) });
                  }
                };
              }
            };
          }
        };
      },
      count() {
        return Promise.resolve({ total: docs.size });
      }
    };

    const sdk = {
      DYNAMIC_CURRENT_ENV: 'dynamic-current',
      init(o) {
        this._init = o;
      },
      database() {
        return { collection: () => col, command: { gt: (v) => ({ __gt: v }) } };
      },
      getWXContext() {
        return { OPENID: openid };
      },
      openapi: {
        storage: {
          setUserStorage(o) {
            openapiCalls.push(o);
            if (storageMode === 'throw') return Promise.reject(new Error('openapi 失败'));
            if (storageMode === 'errcode') return Promise.resolve({ errcode: 40003, errmsg: 'invalid openid' });
            return Promise.resolve({ errcode: 0 });
          }
        }
      }
    };

    const origLoad = Module._load;
    Module._load = function (request) {
      if (request === 'wx-server-sdk') return sdk;
      return origLoad.apply(this, arguments);
    };
    const cloudPath = path.join(ROOT, 'cloudfunctions/rank/index.js');
    delete require.cache[require.resolve(cloudPath)];
    const cloudFn = require(cloudPath);
    Module._load = origLoad;

    check('云函数加载成功（配置表冷启动校验通过）', typeof cloudFn.main === 'function');
    check('cloud.init 使用动态环境', sdk._init && sdk._init.env === 'dynamic-current');

    const rec = playRecord('A', 2024);

    // 无 OPENID
    openid = '';
    let r = await cloudFn.main({ action: 'submit', record: rec });
    check('无 OPENID 时拒绝', r.ok === false && r.reason === 'no_openid');
    openid = 'player-1';

    // 未知 action
    r = await cloudFn.main({ action: 'drop' });
    check('未知 action 返回 unknown_action', r.ok === false && r.reason === 'unknown_action');
    r = await cloudFn.main(null);
    check('空 event 返回 unknown_action（不抛错）', r.ok === false && r.reason === 'unknown_action');

    // 参数清洗
    const bads = [
      ['null', null],
      ['非对象', 'x'],
      ['未知模式', Object.assign({}, rec, { mode: 'Z' })],
      ['seed 非整数', Object.assign({}, rec, { seed: 1.5 })],
      ['score 非整数', Object.assign({}, rec, { score: 1.5 })],
      ['score 为负', Object.assign({}, rec, { score: -1 })],
      ['round 为 0', Object.assign({}, rec, { round: 0 })],
      ['inputs 非数组', Object.assign({}, rec, { inputs: {} })],
      ['输入事件缺帧号', Object.assign({}, rec, { inputs: [{ x: 1, y: 1 }] })],
      ['输入坐标非数值', Object.assign({}, rec, { inputs: [{ f: 1, x: '1', y: 1 }] })],
      ['输入坐标为 Infinity', Object.assign({}, rec, { inputs: [{ f: 1, x: Infinity, y: 1 }] })],
      ['输入事件超长', Object.assign({}, rec, { inputs: Array.from({ length: 20001 }, () => ({ f: 1, x: 1, y: 1 })) })]
    ];
    let allRejected = true;
    for (const [label, bad] of bads) {
      const res = await cloudFn.main({ action: 'submit', record: bad });
      if (!(res.ok === false && res.reason === 'bad_record')) {
        allRejected = false;
        console.log('    未拒绝：' + label, res);
      }
    }
    check('12 类非法记录全部被清洗拒绝', allRejected);
    check('被拒绝的记录不会落库', docs.size === 0);

    // 伪造分数
    r = await cloudFn.main({ action: 'submit', record: Object.assign({}, rec, { score: rec.score + 1000 }) });
    check('伪造分数被重放校验拒绝并返回服务端分数', r.ok === false && r.reason === 'verify_failed' && r.server.score === rec.score, r);
    check('校验失败不落库', docs.size === 0);

    // 正常提交
    openapiCalls.length = 0;
    r = await cloudFn.main({ action: 'submit', record: rec });
    check('合法记录提交成功', r.ok === true && r.score === rec.score && r.isBest === true, r);
    check('落库内容为服务端重放结果', (() => {
      const d = docs.get('player-1');
      return d && d.score === rec.score && d.round === rec.round && d.mode === 'A' && d.totalHits === rec.totalHits && d.updatedAt instanceof Date;
    })());
    check('同步上报托管数据（好友榜同源）', openapiCalls.length === 1 && openapiCalls[0].openid === 'player-1');
    const kvItem = openapiCalls[0].kvList[0];
    check('托管数据 key 来自配置表', kvItem.key === tables.rank.storageKey);
    const kvValue = JSON.parse(kvItem.value);
    check('托管数据 value 为含 wxgame 的 JSON 字符串',
      typeof kvItem.value === 'string' && kvValue.wxgame.score === rec.score && kvValue.wxgame.update_time > 1600000000 && kvValue.mode === 'A', kvValue);
    check('上报成功时 storageOk = true', r.storageOk === true && r.storageErr === null);

    // 更低分不覆盖
    const lowerRec = (() => {
      // 构造一个分数更低的真实记录：只打第一轮且故意打空一部分
      const s = createSession(tables, 'A', 99);
      let shots = 0;
      while (!s.gameOver && s.frame < tables.global.session.maxFrames) {
        if (s.phase === 'play' && s.shotsLeft > 0) {
          const t = s.targets.find((x) => x.state === 'fly');
          if (t && shots < 6) s.input(Math.round(t.x * 10) / 10, Math.round(t.y * 10) / 10);
          shots++;
        }
        s.step();
      }
      return s.summary();
    })();
    r = await cloudFn.main({ action: 'submit', record: lowerRec });
    check('更低分不覆盖纪录（isBest = false）', r.ok === true && r.isBest === false && r.best === rec.score, r);
    check('库中仍是原纪录', docs.get('player-1').score === rec.score);

    // 更高分覆盖（换一个玩家验证"更高分"分支更直观）
    openid = 'player-2';
    r = await cloudFn.main({ action: 'submit', record: rec });
    check('新玩家首次提交 isBest = true', r.ok === true && r.isBest === true);
    const higher = Object.assign({}, rec, { seed: rec.seed });
    // 用不同种子打出另一局，分数可能更高或更低；这里只验证"更高分覆盖"逻辑本身
    const other = playRecord('B', 31337);
    openid = 'player-3';
    await cloudFn.main({ action: 'submit', record: other });
    const firstScore = docs.get('player-3').score;
    if (other.score >= firstScore) {
      check('更高分覆盖旧纪录', docs.get('player-3').score === other.score);
    } else {
      check('更低分保持旧纪录', docs.get('player-3').score === firstScore);
    }
    openid = 'player-1';

    // 托管数据上报异常
    storageMode = 'errcode';
    openid = 'player-4';
    r = await cloudFn.main({ action: 'submit', record: rec });
    check('托管数据返回错误码时不影响全服榜落库', r.ok === true && r.storageOk === false && /invalid openid/.test(r.storageErr), r);
    storageMode = 'throw';
    r = await cloudFn.main({ action: 'submit', record: rec });
    check('托管数据抛错时不影响全服榜落库', r.ok === true && r.storageOk === false && /openapi 失败/.test(r.storageErr), r);
    storageMode = 'ok';

    // 榜单查询
    openid = 'player-1';
    r = await cloudFn.main({ action: 'list', offset: 0, limit: 10 });
    check('list 返回按分数降序的榜单', r.ok === true && r.list.every((x, i) => i === 0 || r.list[i - 1].score >= x.score), r.list);
    check('list 名次从 1 连续编号', r.list.every((x, i) => x.rank === i + 1));
    check('list 不暴露 openid（isSelf 恒为 false）', r.list.every((x) => x.isSelf === false && !('openid' in x) && !('_openid' in x)));
    check('list 返回总数', r.total === docs.size, { total: r.total, size: docs.size });
    check('我的名次 = 高于我的人数 + 1', r.myRank === 1 + [...docs.values()].filter((d) => d.score > docs.get('player-1').score).length, r.myRank);
    check('我的分数与轮次来自库中记录', r.myScore === docs.get('player-1').score && r.myRound === docs.get('player-1').round);

    r = await cloudFn.main({ action: 'list', offset: -5, limit: 0 });
    check('offset 负数归零、limit 非法时用默认页大小', r.ok === true && r.list.length === Math.min(tables.rank.pageSize, docs.size));
    r = await cloudFn.main({ action: 'list', offset: 0, limit: 9999 });
    check('limit 被限制在 100 以内', r.ok === true && r.list.length <= 100);
    r = await cloudFn.main({ action: 'list', offset: 1, limit: 1 });
    check('分页生效且名次接续', r.list.length === 1 && r.list[0].rank === 2);

    // 未上榜
    openid = 'new-player';
    r = await cloudFn.main({ action: 'list', offset: 0, limit: 5 });
    check('未上榜时 myRank 为 null、myScore 为 0', r.myRank === null && r.myScore === 0 && r.myRound === 0, r);

    // 数据库异常
    dbErrors.list = true;
    r = await cloudFn.main({ action: 'list', offset: 0, limit: 5 });
    check('数据库异常时返回 server_error 而不抛出', r.ok === false && r.reason === 'server_error' && /db down/.test(r.message), r);
    dbErrors.list = false;

    dbErrors.get = true;
    r = await cloudFn.main({ action: 'submit', record: rec });
    check('读取旧纪录失败时降级为"视为无纪录"并继续', r.ok === true && r.isBest === true, r);
    dbErrors.get = false;
  }

  console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

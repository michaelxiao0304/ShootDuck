'use strict';

var verify = require('../gameplay/replay.js').verify;

/**
 * 网页预览用的假云：本地模拟全服榜与好友榜。
 * 关键点：submit 走与云函数完全相同的「确定性重放校验」，
 * 所以预览版也能验证防作弊链路是通的（伪造分数会被拒）。
 */
var SEED_PLAYERS = [
  { nickName: '像素猎人', score: 26800 },
  { nickName: '老电视', score: 19400 },
  { nickName: '八位机', score: 15200 },
  { nickName: '草地守望者', score: 9800 },
  { nickName: '猎鸭新手', score: 4500 },
  { nickName: '路过的狗', score: 1500 }
];

var ME = '我（预览）';

function load(app) {
  var raw = app.platform.getStorageSync(app.tables.rank.mockStorageKey);
  if (raw) {
    try {
      var list = JSON.parse(raw);
      if (Array.isArray(list) && list.length) return list;
    } catch (e) {
      /* 落到默认数据 */
    }
  }
  return SEED_PLAYERS.map(function (p) {
    return { nickName: p.nickName, score: p.score };
  });
}

function save(app, list) {
  app.platform.setStorageSync(app.tables.rank.mockStorageKey, JSON.stringify(list));
}

function sortDesc(list) {
  return list.slice().sort(function (a, b) {
    return b.score - a.score;
  });
}

module.exports = {
  call: function (action, data, app) {
    var list = load(app);

    if (action === 'submit') {
      var v = verify(app.tables, data.record);
      if (!v.ok) {
        return Promise.resolve({ ok: false, reason: 'verify_failed', server: v.server });
      }
      var score = v.server.score;
      var me = null;
      for (var i = 0; i < list.length; i++) {
        if (list[i].nickName === ME) me = list[i];
      }
      if (!me) {
        me = { nickName: ME, score: 0 };
        list.push(me);
      }
      var isBest = score > me.score;
      if (isBest) me.score = score;
      save(app, list);
      return Promise.resolve({ ok: true, score: score, best: me.score, isBest: isBest });
    }

    if (action === 'list') {
      var sorted = sortDesc(list);
      var offset = data.offset || 0;
      var limit = data.limit || app.tables.rank.pageSize;
      var myRank = null;
      var myScore = 0;
      for (var j = 0; j < sorted.length; j++) {
        if (sorted[j].nickName === ME) {
          myRank = j + 1;
          myScore = sorted[j].score;
        }
      }
      return Promise.resolve({
        ok: true,
        list: sorted.slice(offset, offset + limit).map(function (p, idx) {
          return { nickName: p.nickName, score: p.score, isSelf: p.nickName === ME, rank: offset + idx + 1 };
        }),
        total: sorted.length,
        myRank: myRank,
        myScore: myScore
      });
    }

    return Promise.reject(new Error('未知 action: ' + action));
  },

  /** 假好友榜：把 mock 榜单当作好友（预览用） */
  friends: function (app) {
    return Promise.resolve(
      sortDesc(load(app)).map(function (p) {
        return { nickName: p.nickName, score: p.score, isSelf: p.nickName === ME };
      })
    );
  }
};

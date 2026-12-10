'use strict';

/**
 * 开放数据域（好友榜）。
 *
 * 平台约束（已核对官方文档）：
 * - 好友数据只能在开放数据域读取与绘制，主域拿不到；
 * - 主域与开放数据域代码不能互相 require，所以这里自带一套极简绘制；
 * - 图片只能用本地或微信 CDN 图片（头像属于微信 CDN，可用）；
 * - sharedCanvas 是全局单例，尺寸改动会清空内容，必须收到消息后重绘。
 *
 * 通信协议（主域 → 这里）：
 * - { cmd: 'show', width, height, dpr, key, selfScore }
 * - { cmd: 'scroll', dy }
 * - { cmd: 'hide' }
 */

var shared = wx.getSharedCanvas();
var ctx = shared.getContext('2d');

var COLORS = {
  row: '#1b2436',
  rowSelf: '#3a4f86',
  text: '#ffffff',
  sub: '#b8c4d8',
  highlight: '#ffd23f',
  avatar: '#243a66'
};

var state = {
  visible: false,
  width: 0,
  height: 0,
  dpr: 1,
  key: 'score',
  selfScore: 0,
  selfOpenid: '',
  rows: [],
  scroll: 0,
  loading: false,
  error: false
};

var avatars = {};

function parseScore(kvList, key) {
  if (!kvList) return 0;
  for (var i = 0; i < kvList.length; i++) {
    if (kvList[i].key !== key) continue;
    try {
      var v = JSON.parse(kvList[i].value);
      if (v && v.wxgame && typeof v.wxgame.score === 'number') return v.wxgame.score;
    } catch (e) {
      /* 非 JSON 值忽略 */
    }
  }
  return 0;
}

function rowHeight() {
  return Math.round(36 * state.dpr);
}

function maxScroll() {
  return Math.max(0, state.rows.length * rowHeight() - state.height);
}

function loadAvatar(row) {
  if (!row.avatarUrl || avatars[row.avatarUrl]) return;
  try {
    var img = wx.createImage();
    avatars[row.avatarUrl] = { img: img, ready: false };
    img.onload = function () {
      avatars[row.avatarUrl].ready = true;
      render();
    };
    img.onerror = function () {
      avatars[row.avatarUrl].ready = false;
    };
    img.src = row.avatarUrl;
  } catch (e) {
    /* 头像加载失败用占位 */
  }
}

function fetchFriends() {
  state.loading = true;
  state.error = false;
  render();

  wx.getFriendCloudStorage({
    keyList: [state.key],
    success: function (res) {
      var list = (res.data || []).map(function (u) {
        return {
          openid: u.openid,
          nickName: u.nickname || '微信玩家',
          avatarUrl: u.avatarUrl || '',
          score: parseScore(u.KVDataList, state.key)
        };
      });
      list.sort(function (a, b) {
        return b.score - a.score;
      });
      state.rows = list;
      state.loading = false;
      list.forEach(loadAvatar);
      render();
    },
    fail: function () {
      state.loading = false;
      state.error = true;
      state.rows = [];
      render();
    }
  });
}

function fetchSelf() {
  // 自己的 openid：用于高亮"我"这一行
  wx.getUserCloudStorage({
    keyList: [state.key],
    success: function (res) {
      state.selfOpenid = (res && res.openid) || '';
      render();
    },
    fail: function () {
      /* 拿不到就退化为按分数高亮 */
    }
  });
}

function text(str, x, y, size, color, align, maxWidth) {
  ctx.fillStyle = color;
  ctx.font = 'bold ' + Math.round(size * state.dpr) + 'px sans-serif';
  ctx.textAlign = align || 'left';
  ctx.textBaseline = 'middle';
  if (maxWidth) ctx.fillText(str, x, y, maxWidth);
  else ctx.fillText(str, x, y);
}

function centerText(str, color) {
  text(str, state.width / 2, state.height / 2, 14, color, 'center');
}

function render() {
  if (!state.visible) return;
  ctx.clearRect(0, 0, state.width, state.height);

  if (state.loading) {
    centerText('加载中…', COLORS.sub);
    return;
  }
  if (state.error) {
    centerText('加载失败', '#ff5a4a');
    return;
  }
  if (!state.rows.length) {
    centerText('还没有好友上榜，快去邀请吧', COLORS.sub);
    return;
  }

  var rh = rowHeight();
  var pad = Math.round(8 * state.dpr);
  var av = Math.round(26 * state.dpr);
  if (state.scroll > maxScroll()) state.scroll = maxScroll();
  if (state.scroll < 0) state.scroll = 0;

  for (var i = 0; i < state.rows.length; i++) {
    var row = state.rows[i];
    var y = i * rh - state.scroll;
    if (y + rh < 0 || y > state.height) continue;

    var isSelf = state.selfOpenid ? row.openid === state.selfOpenid : row.score === state.selfScore && state.selfScore > 0;

    ctx.fillStyle = isSelf ? COLORS.rowSelf : COLORS.row;
    ctx.fillRect(pad, y + 1 * state.dpr, state.width - pad * 2, rh - 2 * state.dpr);

    text(String(i + 1), pad + 18 * state.dpr, y + rh / 2, 13, COLORS.highlight, 'center');

    var ax = pad + 46 * state.dpr;
    var a = avatars[row.avatarUrl];
    if (a && a.ready) {
      ctx.drawImage(a.img, ax - av / 2, y + rh / 2 - av / 2, av, av);
    } else {
      ctx.fillStyle = COLORS.avatar;
      ctx.beginPath();
      ctx.arc(ax, y + rh / 2, av / 2, 0, Math.PI * 2);
      ctx.fill();
      text(String(row.nickName).charAt(0), ax, y + rh / 2, 13, COLORS.text, 'center');
    }

    var nameX = ax + av / 2 + 8 * state.dpr;
    text(String(row.nickName), nameX, y + rh / 2, 13, COLORS.text, 'left', state.width - nameX - 80 * state.dpr);
    text(String(row.score), state.width - pad - 10 * state.dpr, y + rh / 2, 14, COLORS.highlight, 'right');
  }
}

wx.onMessage(function (msg) {
  if (!msg || !msg.cmd) return;

  if (msg.cmd === 'show') {
    state.visible = true;
    state.width = msg.width;
    state.height = msg.height;
    state.dpr = msg.dpr || 1;
    state.key = msg.key || 'score';
    state.selfScore = msg.selfScore || 0;
    state.scroll = 0;
    fetchSelf();
    fetchFriends();
    return;
  }

  if (msg.cmd === 'scroll') {
    // 主域传的是手指位移：向上拖动 dy 为负，列表应向上滚（scroll 增大）
    state.scroll -= msg.dy || 0;
    render();
    return;
  }

  if (msg.cmd === 'hide') {
    state.visible = false;
  }
});

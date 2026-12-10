'use strict';

var createSession = require('./session.js').createSession;

/**
 * 确定性重放：客户端与云函数共用。
 * 用同一份配置表 + 同一个种子 + 同一串输入事件流，重跑一遍逻辑得到权威分数。
 * 分数不可伪造；顺带具备"对局回放"能力。
 */
function replay(tables, record) {
  var s = createSession(tables, record.mode, record.seed);
  var inputs = (record.inputs || []).slice().sort(function (a, b) {
    return a.f - b.f;
  });
  var maxFrames = tables.global.session.maxFrames;
  var i = 0;

  while (!s.gameOver && s.frame < maxFrames) {
    while (i < inputs.length && inputs[i].f <= s.frame) {
      s.input(inputs[i].x, inputs[i].y);
      i++;
    }
    s.step();
  }

  return {
    score: s.score,
    round: s.round,
    totalHits: s.totalHits,
    frames: s.frame,
    gameOver: s.gameOver,
    cleared: s.cleared
  };
}

/** 校验客户端上报的分数是否与重放结果一致 */
function verify(tables, record) {
  var server = replay(tables, record);
  var ok = server.score === record.score && server.round === record.round;
  return { ok: ok, server: server };
}

module.exports = { replay: replay, verify: verify };

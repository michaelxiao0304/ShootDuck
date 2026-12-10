'use strict';

/**
 * 配置表校验：构建期（tools/build.js）与运行期（启动加载）共用同一份规则。
 * 校验失败在 dev 直接抛错，避免带着坏数值上线。
 *
 * 规则：
 * - 必填字段、字段类型（整数/数值/布尔/字符串）；
 * - 区间连续且不重叠，必须覆盖 1..maxRounds；
 * - 引用完整性：mode → target、target.spawn → target.rows、score.duck → 鸭子 scoreKey；
 * - 速度档数组长度必须等于 round 表中出现的 speedLevel 数量。
 */

function isInt(v) {
  return typeof v === 'number' && v === Math.floor(v);
}

function isNum(v) {
  return typeof v === 'number' && isFinite(v);
}

function uniqueIds(rows, label, errs) {
  var seen = {};
  rows.forEach(function (r) {
    if (!r || !r.id) {
      errs.push(label + ': 存在缺少 id 的行');
    } else if (seen[r.id]) {
      errs.push(label + ': id 重复 -> ' + r.id);
    } else {
      seen[r.id] = true;
    }
  });
}

function checkRanges(rows, label, maxRound, errs) {
  var sorted = rows.slice().sort(function (a, b) {
    return a.roundFrom - b.roundFrom;
  });
  var expect = 1;
  sorted.forEach(function (r) {
    if (!isInt(r.roundFrom) || !isInt(r.roundTo)) {
      errs.push(label + '.' + r.id + ': roundFrom/roundTo 必须为整数');
      return;
    }
    if (r.roundFrom > r.roundTo) {
      errs.push(label + '.' + r.id + ': roundFrom > roundTo');
    }
    if (r.roundFrom !== expect) {
      errs.push(label + '.' + r.id + ': 区间应从 ' + expect + ' 开始（当前 ' + r.roundFrom + '），要求连续且不重叠');
    }
    expect = r.roundTo + 1;
  });
  if (expect !== maxRound + 1) {
    errs.push(label + ': 区间必须覆盖到第 ' + maxRound + ' 轮（当前最后结束于 ' + (expect - 1) + '）');
  }
}

function validateTables(t) {
  var errs = [];
  if (!t || !t.global) return ['缺少 global 表'];
  var g = t.global;
  if (!g.core || !isInt(g.core.w) || !isInt(g.core.h) || g.core.w <= 0 || g.core.h <= 0) {
    errs.push('global.core 尺寸非法');
  }
  if (!g.session || !isInt(g.session.maxRounds) || g.session.maxRounds < 1) {
    errs.push('global.session.maxRounds 非法');
    return errs;
  }
  var maxRound = g.session.maxRounds;
  var perRound = g.session.targetsPerRound;
  if (!isInt(perRound) || perRound < 1) {
    errs.push('global.session.targetsPerRound 非法');
    return errs;
  }
  if (!g.field || !isNum(g.field.grassTopY) || !isNum(g.field.horizonY) || !isNum(g.field.skyTop)) {
    errs.push('global.field 缺少 skyTop/horizonY/grassTopY');
  }
  if (!g.loop || !isNum(g.loop.stepHz) || !isNum(g.loop.maxDeltaMs)) {
    errs.push('global.loop 缺少 stepHz/maxDeltaMs');
  }
  if (!g.storage || !g.storage.best || !g.storage.mute) {
    errs.push('global.storage 缺少 best/mute 键名');
  }

  // ---- round ----
  if (!t.round || !Array.isArray(t.round.rows)) {
    errs.push('缺少 round.rows');
    return errs;
  }
  uniqueIds(t.round.rows, 'round', errs);
  checkRanges(t.round.rows, 'round', maxRound, errs);
  var levels = {};
  t.round.rows.forEach(function (r) {
    if (!isInt(r.passLine) || r.passLine < 1 || r.passLine > perRound) {
      errs.push('round.' + r.id + ': passLine 必须在 1..' + perRound + ' 之间');
    }
    if (!isInt(r.speedLevel) || r.speedLevel < 1) {
      errs.push('round.' + r.id + ': speedLevel 必须为正整数');
    } else {
      levels[r.speedLevel] = true;
    }
  });
  var levelCount = Object.keys(levels).length;

  // ---- target ----
  if (!t.target || !Array.isArray(t.target.rows) || !Array.isArray(t.target.dirs)) {
    errs.push('缺少 target.rows / target.dirs');
    return errs;
  }
  uniqueIds(t.target.rows, 'target', errs);
  uniqueIds(t.target.dirs, 'target.dirs', errs);
  var dirIds = {};
  t.target.dirs.forEach(function (d) {
    if (!isNum(d.dx) || !isNum(d.dy)) errs.push('target.dirs.' + d.id + ': dx/dy 必须为数值');
    dirIds[d.id] = true;
  });
  var rowsById = {};
  var duckKeys = [];
  t.target.rows.forEach(function (r) {
    rowsById[r.id] = r;
    if (!r.hitBox || !(r.hitBox.w > 0) || !(r.hitBox.h > 0)) {
      errs.push('target.' + r.id + ': hitBox.w/h 必须为正数');
    }
    if (!isNum(r.hitPad) || r.hitPad < 0) errs.push('target.' + r.id + ': hitPad 必须为非负数值');
    if (!isInt(r.hitFreezeFrames) || r.hitFreezeFrames < 0) {
      errs.push('target.' + r.id + ': hitFreezeFrames 必须为非负整数');
    }
    if (!r.colors || !r.colors.body) errs.push('target.' + r.id + ': colors.body 缺失');
    if (r.kind === 'duck') {
      duckKeys.push(r.scoreKey);
      ['speed', 'turnInterval', 'maxTurns', 'escapeFrames'].forEach(function (k) {
        if (!Array.isArray(r[k]) || r[k].length !== levelCount) {
          errs.push('target.' + r.id + ': ' + k + ' 长度必须等于速度档数 ' + levelCount);
        } else {
          r[k].forEach(function (v) {
            if (!isNum(v) || v <= 0) errs.push('target.' + r.id + ': ' + k + ' 含非正数值');
          });
        }
      });
      if (!isNum(r.escapeSpeedMul) || r.escapeSpeedMul <= 0) {
        errs.push('target.' + r.id + ': escapeSpeedMul 必须为正数');
      }
      if (!isNum(r.fallSpeed) || r.fallSpeed <= 0) {
        errs.push('target.' + r.id + ': fallSpeed 必须为正数');
      }
      if (typeof r.fallsOnHit !== 'boolean') errs.push('target.' + r.id + ': fallsOnHit 必须为布尔');
      if (!r.colors.wing || !r.colors.beak) errs.push('target.' + r.id + ': colors 缺少 wing/beak');
    } else if (r.kind === 'clay') {
      if (!Array.isArray(r.lifeFrames) || r.lifeFrames.length !== levelCount) {
        errs.push('target.' + r.id + ': lifeFrames 长度必须等于速度档数 ' + levelCount);
      }
      if (!(r.minScale > 0 && r.minScale < 1)) errs.push('target.' + r.id + ': minScale 必须在 (0,1)');
    } else {
      errs.push('target.' + r.id + ': kind 必须是 duck 或 clay');
    }
  });
  var spawn = t.target.spawn || {};
  if (!Array.isArray(spawn.duckTypeIds) || !spawn.duckTypeIds.length) {
    errs.push('target.spawn.duckTypeIds 缺失');
  } else {
    spawn.duckTypeIds.forEach(function (id) {
      if (!rowsById[id] || rowsById[id].kind !== 'duck') {
        errs.push('target.spawn.duckTypeIds 引用了不存在的鸭子 -> ' + id);
      }
    });
  }
  if (!rowsById[spawn.clayTypeId] || rowsById[spawn.clayTypeId].kind !== 'clay') {
    errs.push('target.spawn.clayTypeId 引用了不存在的泥鸽 -> ' + spawn.clayTypeId);
  }
  ['spawnDirIds', 'escapeDirIds'].forEach(function (k) {
    var list = g.field && g.field[k];
    if (!Array.isArray(list) || !list.length) {
      errs.push('global.field.' + k + ' 缺失');
    } else {
      list.forEach(function (id) {
        if (!dirIds[id]) errs.push('global.field.' + k + ' 引用了不存在的方向 -> ' + id);
      });
    }
  });

  // ---- score ----
  if (!t.score) {
    errs.push('缺少 score 表');
  } else {
    ['duck', 'clay', 'perfect'].forEach(function (k) {
      if (!Array.isArray(t.score[k])) {
        errs.push('缺少 score.' + k);
        return;
      }
      uniqueIds(t.score[k], 'score.' + k, errs);
      checkRanges(t.score[k], 'score.' + k, maxRound, errs);
    });
    (t.score.duck || []).forEach(function (r) {
      duckKeys.forEach(function (key) {
        if (!r.points || !isInt(r.points[key]) || r.points[key] <= 0) {
          errs.push('score.duck.' + r.id + ': 缺少正整数分值 -> ' + key);
        }
      });
    });
    (t.score.clay || []).forEach(function (r) {
      if (!isInt(r.clayPoints) || r.clayPoints <= 0) errs.push('score.clay.' + r.id + ': clayPoints 必须为正整数');
    });
    (t.score.perfect || []).forEach(function (r) {
      if (!isInt(r.bonus) || r.bonus < 0) errs.push('score.perfect.' + r.id + ': bonus 必须为非负整数');
    });
  }

  // ---- mode ----
  if (!t.mode || !Array.isArray(t.mode.rows) || !t.mode.rows.length) {
    errs.push('缺少 mode.rows');
  } else {
    uniqueIds(t.mode.rows, 'mode', errs);
    t.mode.rows.forEach(function (m) {
      if (!isInt(m.targetsPerGroup) || m.targetsPerGroup < 1) errs.push('mode.' + m.id + ': targetsPerGroup 非法');
      if (!isInt(m.groupsPerRound) || m.groupsPerRound < 1) errs.push('mode.' + m.id + ': groupsPerRound 非法');
      if (isInt(m.targetsPerGroup) && isInt(m.groupsPerRound) && m.targetsPerGroup * m.groupsPerRound !== perRound) {
        errs.push('mode.' + m.id + ': 每轮目标数必须等于 ' + perRound);
      }
      if (!isInt(m.shotsPerGroup) || m.shotsPerGroup < 1) errs.push('mode.' + m.id + ': shotsPerGroup 非法');
      if (m.targetKind !== 'duck' && m.targetKind !== 'clay') errs.push('mode.' + m.id + ': targetKind 必须是 duck/clay');
      if (typeof m.hasDog !== 'boolean') {
        errs.push('mode.' + m.id + ': hasDog 必须为布尔');
      }
      if (!t.text || !t.text.modeName || !t.text.modeName[m.id]) errs.push('text.modeName 缺少模式 -> ' + m.id);
    });
  }

  // ---- ui / text / rank / audio ----
  if (!t.ui || !t.ui.colors || !t.ui.anim || !t.ui.hud || !t.ui.layout || !t.ui.banner || !t.ui.font) {
    errs.push('ui 表缺少 colors/anim/hud/layout/banner/font');
  }
  if (!t.ui || !t.ui.escape) {
    errs.push('ui 表缺少 escape（鸭子逃走提示参数）');
  } else {
    var esc = t.ui.escape;
    ['tipFrames', 'tipFadeFrames', 'tipFontPx', 'tipPadX', 'tipPadY', 'tipOffsetY', 'featherCount'].forEach(function (k) {
      if (!isInt(esc[k]) || esc[k] < 1) errs.push('ui.escape.' + k + ' 必须为正整数');
    });
    if (!isInt(esc.featherFrames) || esc.featherFrames < 1) errs.push('ui.escape.featherFrames 必须为正整数');
    if (!isNum(esc.featherFall) || esc.featherFall <= 0) errs.push('ui.escape.featherFall 必须为正数');
    if (!isNum(esc.featherSpread) || esc.featherSpread < 0) errs.push('ui.escape.featherSpread 必须为非负数');
    if (esc.tipFadeFrames > esc.tipFrames) errs.push('ui.escape.tipFadeFrames 不能大于 tipFrames');
  }
  if (!t.text || typeof t.text.title !== 'string' || !t.text.btn || !t.text.rank) {
    errs.push('text 表缺少 title/btn/rank');
  }
  if (!t.text || !Array.isArray(t.text.escapeTips) || !t.text.escapeTips.length) {
    errs.push('text 表缺少 escapeTips（鸭子逃走提示文案）');
  } else if (!t.text.escapeTips.every(function (s) { return typeof s === 'string' && s.length > 0; })) {
    errs.push('text.escapeTips 必须全为非空字符串');
  }
  if (!t.rank || !t.rank.storageKey || !t.rank.cloudFunction || !isInt(t.rank.pageSize)) {
    errs.push('rank 表缺少 storageKey/cloudFunction/pageSize');
  }
  if (!t.audio || !t.audio.sfx || !t.audio.bgm || !Array.isArray(t.audio.bgm.pattern)) {
    errs.push('audio 表缺少 sfx/bgm.pattern');
  }

  return errs;
}

module.exports = { validateTables: validateTables };

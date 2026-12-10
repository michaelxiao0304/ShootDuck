'use strict';

/**
 * 目标系统：鸭子（8 方向飞行 / 随机转向 / 逃走 / 命中坠落）与泥鸽（远去缩小）。
 *
 * 确定性要求（防作弊重放的基础）：
 * - 只用固定步长（每 step 推进一次）与可设种子随机数；
 * - 方向向量来自配置表常量，不使用 Math.sin/cos 等跨引擎可能有差异的函数；
 * - 命中判定只做四则运算与比较。
 */
function createTargetSystem(tables) {
  var coreW = tables.global.core.w;
  var field = tables.global.field;
  var dirs = tables.target.dirs;
  var byId = {};
  var rowsById = {};

  dirs.forEach(function (d) {
    byId[d.id] = d;
  });
  tables.target.rows.forEach(function (r) {
    rowsById[r.id] = r;
  });

  function spawn(typeId, rng, speedLevel) {
    var row = rowsById[typeId];
    var lv = speedLevel - 1;

    if (row.kind === 'clay') {
      var startX = rng.range(field.clayStartXMin, field.clayStartXMax);
      return {
        kind: 'clay',
        typeId: typeId,
        row: row,
        state: 'fly', // fly | shot | gone | landed
        frames: 0,
        life: 0,
        lifeFrames: row.lifeFrames[lv],
        startX: startX,
        startY: field.clayStartY,
        endX: rng.range(field.clayEndXMin, field.clayEndXMax),
        endY: rng.range(field.clayEndYMin, field.clayEndYMax),
        x: startX,
        y: field.clayStartY,
        scale: 1,
        freeze: 0,
        wasHit: false,
        escaped: false
      };
    }

    return {
      kind: 'duck',
      typeId: typeId,
      row: row,
      state: 'fly',
      frames: 0,
      x: rng.range(field.spawnXMin, field.spawnXMax),
      y: field.spawnY,
      dir: byId[rng.pick(field.spawnDirIds)],
      speed: row.speed[lv],
      turnInterval: row.turnInterval[lv],
      maxTurns: row.maxTurns[lv],
      escapeFrames: row.escapeFrames[lv],
      turns: 0,
      lastTurn: 0,
      escaping: false,
      freeze: 0,
      wasHit: false,
      escaped: false
    };
  }

  /** 点击点是否落在目标碰撞盒内（包围盒 + 配置外扩 hitPad） */
  function hitTest(t, x, y) {
    var w = t.row.hitBox.w;
    var h = t.row.hitBox.h;
    if (t.kind === 'clay') {
      w *= t.scale;
      h *= t.scale;
    }
    var pad = t.row.hitPad;
    return Math.abs(x - t.x) <= w / 2 + pad && Math.abs(y - t.y) <= h / 2 + pad;
  }

  function markHit(t) {
    t.state = 'shot';
    t.wasHit = true;
    t.freeze = t.row.hitFreezeFrames;
  }

  /** 随机转向：不掉头；贴近地面时不向下飞 */
  function pickTurnDir(t, rng) {
    var cur = t.dir;
    var list = [];
    for (var i = 0; i < dirs.length; i++) {
      var d = dirs[i];
      if (d.dx === -cur.dx && d.dy === -cur.dy) continue;
      if (d.dy > 0 && t.y >= field.noDownBelowY) continue;
      list.push(d);
    }
    if (!list.length) list = dirs;
    return rng.pick(list);
  }

  function updateDuck(t, rng, emit) {
    if (t.state === 'fly') {
      if (!t.escaping) {
        var mustEscape = t.frames >= t.escapeFrames || t.turns >= t.maxTurns;
        var nearGround = t.dir.dy > 0 && t.y >= field.noDownBelowY;
        if (mustEscape) {
          t.escaping = true;
          t.dir = byId[rng.pick(field.escapeDirIds)];
          emit('flyAway', { x: t.x, y: t.y, kind: 'duck' });
        } else if (nearGround || t.frames - t.lastTurn >= t.turnInterval) {
          t.dir = pickTurnDir(t, rng);
          t.turns++;
          t.lastTurn = t.frames;
        }
      }
      var sp = t.speed * (t.escaping ? t.row.escapeSpeedMul : 1);
      t.x += t.dir.dx * sp;
      t.y += t.dir.dy * sp;
      if (t.y > field.grassTopY - 2) t.y = field.grassTopY - 2;

      // 飞出核心区边界即逃走（与原作"飞出屏幕"一致）
      if (t.x < 0 || t.x > coreW || t.y < field.skyTop) {
        t.state = 'gone';
        t.escaped = true;
        emit('escape', { x: t.x, y: t.y, kind: 'duck' });
      }
      return;
    }

    if (t.state === 'shot') {
      if (t.freeze > 0) {
        t.freeze--;
        return;
      }
      if (!t.row.fallsOnHit) {
        t.state = 'gone';
        emit('shatter', { x: t.x, y: t.y });
        return;
      }
      t.y += t.row.fallSpeed;
      if (t.y >= field.grassTopY) {
        t.state = 'landed';
        emit('land', { x: t.x, y: t.y });
      }
    }
  }

  function updateClay(t, emit) {
    if (t.state === 'fly') {
      t.life++;
      var k = t.life / t.lifeFrames;
      if (k > 1) k = 1;
      t.x = t.startX + (t.endX - t.startX) * k;
      t.y = t.startY + (t.endY - t.startY) * k;
      t.scale = 1 + (t.row.minScale - 1) * k;
      if (t.life >= t.lifeFrames) {
        t.state = 'gone';
        t.escaped = true;
        emit('escape', { x: t.x, y: t.y, kind: 'clay' });
      }
      return;
    }
    if (t.state === 'shot') {
      if (t.freeze > 0) t.freeze--;
      else {
        t.state = 'gone';
        emit('shatter', { x: t.x, y: t.y });
      }
    }
  }

  function update(t, rng, emit) {
    t.frames++;
    if (t.kind === 'clay') updateClay(t, emit);
    else updateDuck(t, rng, emit);
  }

  return { spawn: spawn, update: update, hitTest: hitTest, markHit: markHit };
}

module.exports = { createTargetSystem: createTargetSystem };

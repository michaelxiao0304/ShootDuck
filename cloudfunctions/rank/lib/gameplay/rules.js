'use strict';

/**
 * 规则查询：把配置表按轮次预建索引，运行时只查表、不遍历整表。
 * 代码里只有"查哪张表的哪个字段"，没有任何具体数值。
 */
var cache = typeof WeakMap === 'function' ? new WeakMap() : null;

function buildRangeMap(rows, maxRound) {
  var map = new Array(maxRound + 2);
  rows.forEach(function (r) {
    for (var i = r.roundFrom; i <= r.roundTo; i++) map[i] = r;
  });
  return map;
}

function clampRound(round, maxRound) {
  if (round < 1) return 1;
  if (round > maxRound) return maxRound;
  return round;
}

function createRules(tables) {
  if (cache) {
    var hit = cache.get(tables);
    if (hit) return hit;
  }

  var maxRound = tables.global.session.maxRounds;
  var roundMap = buildRangeMap(tables.round.rows, maxRound);
  var duckMap = buildRangeMap(tables.score.duck, maxRound);
  var clayMap = buildRangeMap(tables.score.clay, maxRound);
  var perfectMap = buildRangeMap(tables.score.perfect, maxRound);

  var rules = {
    roundRow: function (round) {
      return roundMap[clampRound(round, maxRound)];
    },
    passLine: function (round) {
      return rules.roundRow(round).passLine;
    },
    speedLevel: function (round) {
      return rules.roundRow(round).speedLevel;
    },
    duckPoints: function (round, scoreKey) {
      return duckMap[clampRound(round, maxRound)].points[scoreKey];
    },
    clayPoints: function (round) {
      return clayMap[clampRound(round, maxRound)].clayPoints;
    },
    perfectBonus: function (round) {
      return perfectMap[clampRound(round, maxRound)].bonus;
    },
    /** 按目标类型取分：鸭子查 scoreKey，泥鸽查 clayPoints */
    pointsOf: function (round, targetRow) {
      return targetRow.kind === 'clay'
        ? rules.clayPoints(round)
        : rules.duckPoints(round, targetRow.scoreKey);
    }
  };

  if (cache) cache.set(tables, rules);
  return rules;
}

module.exports = { createRules: createRules };

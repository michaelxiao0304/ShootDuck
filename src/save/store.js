'use strict';

/** 本地存档：各模式最高分 + 静音开关（键名来自配置表）。 */
function createSave(platform, tables) {
  var keys = tables.global.storage;

  function get(k) {
    try {
      return platform.getStorageSync(k);
    } catch (e) {
      return null;
    }
  }

  function set(k, v) {
    try {
      platform.setStorageSync(k, v);
    } catch (e) {
      /* 存档失败不影响主流程 */
    }
  }

  function bestMap() {
    var raw = get(keys.best);
    if (!raw) return {};
    try {
      return JSON.parse(raw) || {};
    } catch (e) {
      return {};
    }
  }

  return {
    keys: keys,
    get: get,
    set: set,
    best: function (mode) {
      return bestMap()[mode] || 0;
    },
    /** 写入最高分；刷新了纪录返回 true */
    submitBest: function (mode, score) {
      var m = bestMap();
      if (score > (m[mode] || 0)) {
        m[mode] = score;
        set(keys.best, JSON.stringify(m));
        return true;
      }
      return false;
    }
  };
}

module.exports = { createSave: createSave };

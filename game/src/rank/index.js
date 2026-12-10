'use strict';

/**
 * 排行榜数据层：
 * - 好友榜：微信走开放数据域（数据出不来，只能 postMessage + sharedCanvas）；
 *   网页预览走 mock 数据；
 * - 全服榜：云函数（微信）/ mock（网页预览）。
 * 业务层只调用这里的接口，不直接碰 wx.cloud / 开放数据域。
 */
function createRank(app, mockCloud) {
  var cfg = app.tables.rank;
  var platform = app.platform;

  function call(action, data) {
    if (platform.name === 'web') {
      if (!mockCloud) return Promise.reject(new Error('网页预览未配置 mock 云'));
      return mockCloud.call(action, data, app);
    }
    var payload = { action: action };
    for (var k in data) {
      if (Object.prototype.hasOwnProperty.call(data, k)) payload[k] = data[k];
    }
    return platform.callFunction(cfg.cloudFunction, payload);
  }

  return {
    /**
     * 好友榜数据源。
     * native = true：开放数据域绘制（主域只 drawImage / 转发滚动）。
     * native = false：主域直接绘制 load() 返回的行。
     */
    friendSource: function () {
      var od = platform.getOpenData();
      if (!od) {
        return {
          native: false,
          load: function () {
            return mockCloud ? mockCloud.friends(app) : Promise.resolve([]);
          }
        };
      }
      return {
        native: true,
        attach: function (rect, dpr, selfScore) {
          var c = od.getSharedCanvas();
          c.width = Math.max(1, Math.round(rect.w * dpr));
          c.height = Math.max(1, Math.round(rect.h * dpr));
          od.postMessage({
            cmd: 'show',
            width: c.width,
            height: c.height,
            dpr: dpr,
            key: cfg.storageKey,
            selfScore: selfScore || 0
          });
        },
        draw: function (ctx, rect) {
          ctx.drawImage(od.getSharedCanvas(), rect.x, rect.y, rect.w, rect.h);
        },
        scroll: function (dyCss) {
          od.postMessage({ cmd: 'scroll', dy: Math.round(dyCss) });
        },
        detach: function () {
          od.postMessage({ cmd: 'hide' });
        }
      };
    },

    /** 全服榜：返回 { list, total, myRank, myScore } */
    fetchGlobal: function (offset, limit) {
      return call('list', { offset: offset || 0, limit: limit || cfg.pageSize });
    },

    /** 提交成绩（云函数内重放校验后才落库） */
    submit: function (record) {
      return call('submit', { record: record });
    }
  };
}

module.exports = { createRank: createRank };

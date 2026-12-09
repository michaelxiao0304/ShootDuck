'use strict';

/**
 * 平台适配层入口。
 * 业务代码只依赖这里导出的统一接口，不出现任何 wx.* / wx.cloud.* 调用。
 * - 微信小游戏：platform/wx.js
 * - 网页预览：platform/web.js（全部平台能力用本地 mock 替代）
 */
var isWx = typeof wx !== 'undefined' && typeof wx.getCanvas === 'function';

module.exports = isWx ? require('./wx.js') : require('./web.js');

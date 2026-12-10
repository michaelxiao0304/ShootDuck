'use strict';

/**
 * 平台适配层入口。
 * 业务代码只依赖这里导出的统一接口，不出现任何 wx.* / wx.cloud.* 调用。
 * - 微信小游戏：platform/wx.js
 * - 网页预览：platform/web.js（全部平台能力用本地 mock 替代）
 * 判定依据用 wx.createCanvas（小游戏基础库唯一提供的画布 API）：
 * 小游戏没有 BOM/DOM，也没有 wx.getCanvas，误用它做探测会静默退回 web 适配器，
 * 进而在小游戏里调用 document.* 直接崩溃。
 */
var isWx = typeof wx !== 'undefined' && typeof wx.createCanvas === 'function';

module.exports = isWx ? require('./wx.js') : require('./web.js');

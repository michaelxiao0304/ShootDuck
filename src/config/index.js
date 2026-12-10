'use strict';

var tables = require('../generated/tables.js');
var validateTables = require('./validator.js').validateTables;

/**
 * 配置表加载入口。
 * tables.js 由 tools/build.js 从 config/*.json 生成（数值与代码分离）。
 * 启动即校验：校验不通过直接抛错，不带坏数值进入对局。
 */
function loadTables() {
  var errs = validateTables(tables);
  if (errs.length) {
    throw new Error('配置表校验失败：\n' + errs.join('\n'));
  }
  return tables;
}

module.exports = { loadTables: loadTables, tables: tables };

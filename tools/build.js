#!/usr/bin/env node
'use strict';

/**
 * 构建脚本（零依赖）：
 * 1. 读取 config/*.json → 校验 → 生成 src/generated/tables.js（数值与代码分离）
 * 2. 把玩法核心同步到 cloudfunctions/rank/lib（云函数不能引用目录外文件）
 * 3. 打包网页预览 preview/game.bundle.js（纯静态、零依赖、相对路径）
 *
 * 用法：node tools/build.js
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { validateTables } = require(path.join(ROOT, 'src/config/validator.js'));

const TABLE_NAMES = ['global', 'round', 'score', 'target', 'mode', 'ui', 'text', 'rank', 'audio'];

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function step1Tables() {
  const tables = {};
  for (const name of TABLE_NAMES) tables[name] = readJson(`config/${name}.json`);
  const errs = validateTables(tables);
  if (errs.length) {
    console.error('✗ 配置表校验失败：');
    errs.forEach((e) => console.error('  - ' + e));
    process.exit(1);
  }
  const out =
    '/* 由 tools/build.js 从 config/*.json 生成，请勿手改。改数值只改 config/ 下的表。 */\n' +
    'module.exports = ' +
    JSON.stringify(tables, null, 2) +
    ';\n';
  const dir = path.join(ROOT, 'src/generated');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'tables.js'), out);
  console.log('✓ 配置表校验通过，已生成 src/generated/tables.js');
  return tables;
}

function step2CloudLib() {
  const libDir = path.join(ROOT, 'cloudfunctions/rank/lib');
  fs.rmSync(libDir, { recursive: true, force: true });
  const files = [
    'src/core/rng.js',
    'src/config/validator.js',
    'src/gameplay/rules.js',
    'src/gameplay/targets.js',
    'src/gameplay/session.js',
    'src/gameplay/replay.js',
    'src/generated/tables.js'
  ];
  files.forEach((rel) => {
    const dest = path.join(libDir, rel.replace(/^src\//, ''));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(ROOT, rel), dest);
  });
  console.log('✓ 已同步玩法核心到 cloudfunctions/rank/lib');
}

function step3Bundle() {
  const modules = new Map();

  function resolve(fromAbs, req) {
    let p = path.resolve(path.dirname(fromAbs), req);
    if (!p.endsWith('.js')) p += '.js';
    return p;
  }

  function add(abs) {
    const id = path.relative(ROOT, abs).split(path.sep).join('/');
    if (modules.has(id)) return;
    if (!fs.existsSync(abs)) throw new Error('模块不存在: ' + id);
    const code = fs.readFileSync(abs, 'utf8');
    modules.set(id, code);
    const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(code))) {
      if (m[1].charAt(0) === '.') add(resolve(abs, m[1]));
    }
  }

  const entry = 'src/main.js';
  add(path.join(ROOT, entry));

  let out = '';
  out += '(function(){\n';
  out += 'var __mods = {};\nvar __cache = {};\n';
  out += 'function __resolve(from, p){\n';
  out += '  var base = from.split("/").slice(0, -1);\n';
  out += '  var parts = p.split("/");\n';
  out += '  for (var i = 0; i < parts.length; i++) {\n';
  out += '    var s = parts[i];\n';
  out += '    if (s === "." || s === "") continue;\n';
  out += '    if (s === "..") base.pop(); else base.push(s);\n';
  out += '  }\n';
  out += '  var id = base.join("/");\n';
  out += '  return id.slice(-3) === ".js" ? id : id + ".js";\n';
  out += '}\n';
  out += 'function __req(id){\n';
  out += '  if (__cache[id]) return __cache[id].exports;\n';
  out += '  if (!__mods[id]) throw new Error("模块未打包: " + id);\n';
  out += '  var m = { exports: {} };\n';
  out += '  __cache[id] = m;\n';
  out += '  __mods[id](m, m.exports, function(p){ return __req(__resolve(id, p)); });\n';
  out += '  return m.exports;\n';
  out += '}\n';
  for (const [id, code] of modules) {
    out += '__mods[' + JSON.stringify(id) + '] = function(module, exports, require){\n' + code + '\n};\n';
  }
  out += '__req(' + JSON.stringify(entry) + ');\n';
  out += '})();\n';

  const outPath = path.join(ROOT, 'preview/game.bundle.js');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, out);
  const kb = (Buffer.byteLength(out) / 1024).toFixed(1);
  console.log(`✓ 已打包 preview/game.bundle.js（${modules.size} 个模块，${kb} KB）`);
}

step1Tables();
step2CloudLib();
step3Bundle();

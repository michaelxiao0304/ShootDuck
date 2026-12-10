#!/usr/bin/env node
'use strict';

/**
 * lint 自测：验证 tools/lint.js 的每类检查真的能抓到问题。
 *
 * 做法：把工程复制到临时目录，逐个注入缺陷 → 运行 lint --json → 断言报出对应分组的 error。
 * 这样能防止「规则写错但因为仓库本来是干净的所以一直通过」这种假阳性通过。
 *
 * 用法：node tools/test-lint.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-lint-'));

let pass = 0;
let fail = 0;
function check(name, ok, detail) {
  if (ok) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (detail !== undefined ? '  → ' + JSON.stringify(detail) : ''));
  }
}
function section(t) {
  console.log('\n' + t);
}

/** 复制工程（排除 .git / node_modules）到新目录 */
function clone() {
  const dir = fs.mkdtempSync(path.join(TMP, 'case-'));
  for (const name of fs.readdirSync(ROOT)) {
    if (name === '.git' || name === 'node_modules') continue;
    fs.cpSync(path.join(ROOT, name), path.join(dir, name), { recursive: true });
  }
  return dir;
}

/** 在副本里跑 lint，返回 { ok, errors, warnings, groups } */
function runLint(dir) {
  const r = spawnSync(process.execPath, [path.join(dir, 'tools/lint.js'), '--json'], {
    cwd: dir,
    encoding: 'utf8'
  });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch (e) {
    return { ok: false, errors: [], warnings: [], groups: [], raw: r.stdout + r.stderr };
  }
  return {
    ok: json.ok,
    errors: json.errors,
    warnings: json.warnings,
    groups: json.errors.map((e) => e.group),
    raw: r.stdout
  };
}

function patch(dir, rel, fn) {
  const p = path.join(dir, rel);
  const before = fs.readFileSync(p, 'utf8');
  const after = fn(before);
  if (after === before) throw new Error('补丁未生效：' + rel);
  fs.writeFileSync(p, after);
}

console.log('lint 自测（临时目录：' + TMP + '）');

/* ---------- 基线 ---------- */
section('基线：当前仓库应通过');
{
  const dir = clone();
  const r = runLint(dir);
  check('干净仓库通过校验', r.ok === true, r.errors);
  check('干净仓库零警告（AppID 已配置为真实值）', r.warnings.length === 0, r.warnings);
}

/* ---------- 1. 语法 ---------- */
section('1. 语法检查');
{
  const dir = clone();
  patch(dir, 'game/src/core/events.js', (s) => s + '\nfunction broken( {\n');
  const r = runLint(dir);
  check('语法错误被拦下', !r.ok && r.groups.includes('syntax'), r.groups);
  check('错误定位到具体文件', r.errors.some((e) => e.group === 'syntax' && /events\.js/.test(e.file)), r.errors);
}

/* ---------- 2. 模块 ---------- */
section('2. 模块解析');
{
  const dir = clone();
  patch(dir, 'game/src/scene/play.js', (s) => s.replace("require('../render/font.js')", "require('../render/missing.js')"));
  const r = runLint(dir);
  check('require 目标不存在被拦下', r.groups.includes('module'), r.groups);
}
{
  const dir = clone();
  patch(dir, 'game/src/scene/play.js', (s) => s.replace("'../render/font.js'", "'fs'"));
  const r = runLint(dir);
  check('主域 require 包外模块被拦下', r.groups.includes('module'), r.groups);
}
{
  const dir = clone();
  // 主域 → 开放数据域
  patch(dir, 'game/src/scene/rank.js', (s) => s + "\nrequire('../openDataContext/index.js');\n");
  const r = runLint(dir);
  check('主域 require 开放数据域被拦下', r.errors.some((e) => e.group === 'module' && /开放数据域/.test(e.message)), r.groups);
}
{
  const dir = clone();
  // 开放数据域 → 主域
  patch(dir, 'game/src/openDataContext/index.js', (s) => s + "\nrequire('../core/rng.js');\n");
  const r = runLint(dir);
  check('开放数据域 require 主域被拦下', r.errors.some((e) => e.group === 'module' && /主域/.test(e.message)), r.groups);
}

/* ---------- 3. ES5 ---------- */
section('3. ES5 语法约束');
for (const [label, inject] of [
  ['const 声明', 'const a = 1;'],
  ['let 声明', 'let b = 2;'],
  ['箭头函数', 'var f = function () {}; var g = () => 1;'],
  ['模板字符串', 'var s = `x`;'],
  ['class 声明', 'class K {}'],
  ['展开语法', 'var arr = [1]; var b2 = [...arr];']
]) {
  const dir = clone();
  patch(dir, 'game/src/core/events.js', (s) => s + '\n' + inject + '\n');
  const r = runLint(dir);
  check(label + ' 被拦下', r.groups.includes('es5'), r.groups);
}
{
  // 注释与字符串里的 ES6 字样不应误报
  const dir = clone();
  patch(dir, 'game/src/core/events.js', (s) => s + '\n// 注释里的 => 和 `反引号` 不算\nvar str = "字符串里的 => 也不算";\n/* const x */\n');
  const r = runLint(dir);
  check('注释 / 字符串里的 ES6 字样不误报', !r.groups.includes('es5'), r.groups);
}
{
  // 云函数允许 ES6
  const dir = clone();
  patch(dir, 'cloudfunctions/rank/index.js', (s) => s + '\nconst extra = () => 1;\n');
  const r = runLint(dir);
  check('云函数使用 ES6 不误报', !r.groups.includes('es5'), r.groups);
}

/* ---------- 4. 包体积 ---------- */
section('4. 包体积');
{
  const dir = clone();
  // 造一个 5MB 的假文件并确保它不被 ignore
  fs.writeFileSync(path.join(dir, 'game/src/big.js'), '/*' + 'x'.repeat(5 * 1024 * 1024) + '*/\n');
  const r = runLint(dir);
  check('超过 4MB 被拦下', r.errors.some((e) => e.group === 'package' && /超过上限/.test(e.message)), r.errors);
}
{
  const dir = clone();
  // 把云函数目录挪进 miniprogramRoot：必须被拦下（这正是那 9 条开发者工具警告的根因）
  patch(dir, 'project.config.json', (s) =>
    s.replace('"cloudfunctionRoot": "cloudfunctions/"', '"cloudfunctionRoot": "game/cloudfunctions/"')
  );
  const r = runLint(dir);
  check(
    '云函数目录位于 miniprogramRoot 之内被拦下',
    r.errors.some((e) => e.group === 'config' && /miniprogramRoot/.test(e.message) && /cloudfunctionRoot/.test(e.message)),
    r.errors
  );
}
{
  const dir = clone();
  // 去掉 miniprogramRoot：仓库根会变成运行根，云函数会被当小游戏代码扫描
  patch(dir, 'project.config.json', (s) => s.replace('  "miniprogramRoot": "game/",\n', ''));
  const r = runLint(dir);
  check(
    '缺 miniprogramRoot 被拦下',
    r.errors.some((e) => e.group === 'config' && /miniprogramRoot/.test(e.message)),
    r.errors
  );
}

/* ---------- 5. 配置文件 ---------- */
section('5. 配置文件');
{
  const dir = clone();
  patch(dir, 'project.config.json', (s) => s.replace('"compileType": "minigame"', '"compileType": "game"'));
  const r = runLint(dir);
  check('compileType 非 minigame 被拦下', r.errors.some((e) => e.group === 'config' && /compileType/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'project.config.json', (s) => s.replace('  "cloudfunctionRoot": "cloudfunctions/",\n', ''));
  const r = runLint(dir);
  check('缺 cloudfunctionRoot 被拦下', r.errors.some((e) => e.group === 'config' && /cloudfunctionRoot/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/game.json', (s) => s.replace('"landscape"', '"portrait"'));
  const r = runLint(dir);
  check('竖屏配置被拦下', r.errors.some((e) => e.group === 'config' && /横屏/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/game.json', (s) => s.replace('"disableSetUserStorageFromMiniProgram": true', '"disableSetUserStorageFromMiniProgram": false'));
  const r = runLint(dir);
  check('允许前端写托管数据被拦下', r.errors.some((e) => e.group === 'config' && /托管数据/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/game.json', (s) => s.replace('"src/openDataContext"', '"src/notExist"'));
  const r = runLint(dir);
  check('openDataContext 指向不存在目录被拦下', r.errors.some((e) => e.group === 'config' && /openDataContext/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/game.js', (s) => s.replace("require('./src/main.js');", "require('./src/other.js');"));
  const r = runLint(dir);
  check('入口未引入 main.js 被拦下', r.errors.some((e) => e.group === 'config' && /main\.js/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'project.config.json', (s) => s.replace('"enhance": true', '"enhance": false'));
  const r = runLint(dir);
  check('es6 与 enhance 不一致被拦下', r.errors.some((e) => e.group === 'config' && /enhance/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'project.config.json', (s) => s.replace(/"appid":\s*"[^"]*"/, '"appid": "wx123"'));
  const r = runLint(dir);
  check('appid 格式非法被拦下', r.errors.some((e) => e.group === 'config' && /appid/.test(e.message)), r.errors);
}

/* ---------- 6. 开放数据域 API ---------- */
section('6. 开放数据域 API 白名单');
{
  const dir = clone();
  patch(dir, 'game/src/openDataContext/index.js', (s) => s + '\nwx.request({ url: "https://example.com" });\n');
  const r = runLint(dir);
  check('域内调用 wx.request 被拦下', r.errors.some((e) => e.group === 'opendata' && /request/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/openDataContext/index.js', (s) => s + '\nvar info = wx.getWindowInfo();\n');
  const r = runLint(dir);
  check('域内调用白名单外 API 被拦下', r.errors.some((e) => e.group === 'opendata' && /getWindowInfo/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/openDataContext/index.js', (s) => s + '\nvar img = wx.createImage(); img.src = "https://my-server.com/a.png";\n');
  const r = runLint(dir);
  check('域内使用非微信域名图片给出警告', r.warnings.some((w) => w.group === 'opendata'), r.warnings);
}

/* ---------- 7. 分层 ---------- */
section('7. 平台调用分层');
{
  const dir = clone();
  patch(dir, 'game/src/scene/play.js', (s) => s + '\nvar info = wx.getWindowInfo();\n');
  const r = runLint(dir);
  check('业务代码直调 wx. 被拦下', r.errors.some((e) => e.group === 'layering' && /wx\./.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/scene/play.js', (s) => s + '\nvar info = tt.getSystemInfoSync();\n');
  const r = runLint(dir);
  check('业务代码直调 tt. 被拦下', r.errors.some((e) => e.group === 'layering' && /tt\./.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/platform/wx.js', (s) => s + '\nvar extra = wx.getWindowInfo();\n');
  const r = runLint(dir);
  check('平台适配层内直调不误报', !r.groups.includes('layering'), r.groups);
}

/* ---------- 8. 敏感信息 ---------- */
section('8. 敏感信息');
{
  const dir = clone();
  // 假令牌用拼接构造：避免本测试文件自身被 lint 的敏感信息规则命中
  const fakeToken = 'github' + '_pat_' + '11ABBIPFA0MRS2d2zaS8Id_5jBcumq4U0TK';
  patch(dir, 'game/src/core/events.js', (s) => s + '\nvar token = "' + fakeToken + '";\n');
  const r = runLint(dir);
  check('GitHub 令牌被拦下', r.errors.some((e) => e.group === 'secret'), r.errors);
}
{
  const dir = clone();
  const fakeKey = '-----BEGIN ' + 'RSA PRIVATE KEY' + '-----';
  patch(dir, 'game/src/core/events.js', (s) => s + '\nvar key = "' + fakeKey + '";\n');
  const r = runLint(dir);
  check('私钥被拦下', r.errors.some((e) => e.group === 'secret' && /私钥/.test(e.message)), r.errors);
}
{
  const dir = clone();
  patch(dir, '.gitignore', (s) => s.replace('.env\n', ''));
  const r = runLint(dir);
  check('.gitignore 缺少 .env 被拦下', r.errors.some((e) => e.group === 'secret' && /\.env/.test(e.message)), r.errors);
}
{
  // 官方社区明确「AppID 是公开信息，泄露不会带来安全风险」，因此不应被当敏感信息拦下
  const dir = clone();
  const r = runLint(dir);
  check('真实 AppID 不被当敏感信息拦下（AppID 属公开信息）',
    !r.errors.some((e) => e.group === 'secret') && !r.warnings.some((w) => w.group === 'secret'),
    { errors: r.errors, warnings: r.warnings });
}
{
  // AppSecret 才是真正敏感的数据（官方明确不得出现在小程序包内）
  const dir = clone();
  const fakeSecret = '0123456789abcdef' + '0123456789abcdef';
  patch(dir, 'game/src/core/events.js', (s) => s + '\nvar appSecret = "' + fakeSecret + '";\n');
  const r = runLint(dir);
  check('AppSecret 被拦下', r.errors.some((e) => e.group === 'secret' && /AppSecret/.test(e.message)), r.errors);
}
{
  const dir = clone();
  const fakeSecret = '0123456789abcdef' + '0123456789abcdef';
  patch(dir, 'game/src/core/events.js', (s) => s + '\nvar cfg = { "appSecret": "' + fakeSecret + '" };\n');
  const r = runLint(dir);
  check('JSON 形式的 "appSecret" 也被拦下', r.errors.some((e) => e.group === 'secret'), r.errors);
}

/* ---------- 9. 生成产物 ---------- */
section('9. 生成产物一致性');
{
  const dir = clone();
  patch(dir, 'config/score.json', (s) => s.replace(/500/g, '600'));
  const r = runLint(dir);
  check('config 改动后未重新生成 tables.js 被拦下', r.errors.some((e) => e.group === 'generated' && /tables\.js/.test(e.file)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/gameplay/rules.js', (s) => s + '\n/* 改动后云函数 lib 未同步 */\n');
  const r = runLint(dir);
  check('src 改动后云函数 lib 未同步被拦下', r.errors.some((e) => e.group === 'generated' && /cloudfunctions\/rank\/lib/.test(e.file)), r.errors);
}
{
  const dir = clone();
  patch(dir, 'game/src/core/events.js', (s) => s + '\n/* 改动后预览包未重新打包 */\n');
  const r = runLint(dir);
  check('src 改动后预览包未重新打包被拦下', r.errors.some((e) => e.group === 'generated' && /bundle/.test(e.file)), r.errors);
}
{
  const dir = clone();
  // 改成合法 JSON 但取值非法（负数 / 超出范围），验证引用与取值校验
  patch(dir, 'config/round.json', (s) => s.replace(/"passLine":\s*\d+/, '"passLine": -1'));
  const r = runLint(dir);
  check('配置表取值非法被拦下（校验规则）', r.errors.some((e) => e.group === 'generated' && /config/.test(e.file)), r.errors);
}

/* ---------- --fix ---------- */
section('--fix 自动修复生成产物');
{
  const dir = clone();
  patch(dir, 'game/src/core/events.js', (s) => s + '\n/* 需要重新打包 */\n');
  const before = runLint(dir);
  check('修复前报错', !before.ok && before.groups.includes('generated'), before.groups);
  const r = spawnSync(process.execPath, [path.join(dir, 'tools/lint.js'), '--fix', '--json'], { cwd: dir, encoding: 'utf8' });
  const json = JSON.parse(r.stdout);
  check('--fix 后生成产物恢复一致', json.ok === true, json.errors);
}

/* ---------- 汇总 ---------- */
console.log('\n' + '='.repeat(60));
console.log(fail ? `✗ ${fail} 项失败 / ${pass + fail} 项` : `✓ 全部通过（${pass} 项）`);
fs.rmSync(TMP, { recursive: true, force: true });
process.exit(fail ? 1 : 0);

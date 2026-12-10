#!/usr/bin/env node
'use strict';

/**
 * 静态校验（零依赖）——在没有微信开发者工具的环境里，提前拦掉 IDE 编译期会报的错。
 *
 * 背景：官方开发者工具只有 Windows / macOS 版，Linux 环境（含 CI）无法运行；
 *       miniprogram-ci 可脱离 IDE 上传/预览，但需要代码上传密钥，不适合每次提交都跑。
 *       因此把 IDE「编译」阶段真正会做的检查用脚本复刻一遍：
 *         1. 语法解析（等价 node --check，但按文件批量并给出定位）
 *         2. 模块解析（require 目标是否存在；主域与开放数据域不得互相 require）
 *         3. ES5 语法约束（小游戏靠 IDE 的 es6 设置降级；本项目约定 src/ 直接写 ES5，
 *            避免降级产物与 Node 单测行为不一致）
 *         4. 包体积（主包上限 4MB；按 packOptions.ignore 计算实际会打进包的文件）
 *         5. 配置文件字段（game.json / project.config.json 的必填项与取值）
 *         6. 开放数据域 API 白名单（只允许官方文档列出的 API）
 *         7. 平台调用分层（业务代码不得直调 wx./tt.）
 *         8. 敏感信息（令牌 / 私钥 / AppSecret 不得进仓库；AppID 属公开信息，不拦）
 *         9. 生成产物是否与源一致（tables.js / 云函数 lib / 预览包）
 *
 * 用法：
 *   node tools/lint.js            # 全部检查
 *   node tools/lint.js --json     # 机器可读输出（接 CI）
 *   node tools/lint.js --fix      # 允许自动重写生成产物后再校验（等价先跑 build）
 *
 * 退出码：0 = 全部通过；1 = 有 error（warning 不影响退出码）。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ROOT, GAME, CLOUD_LIB_FILES, loadTables, renderTables, renderBundle } = require('./build.js');

const args = process.argv.slice(2);
const AS_JSON = args.includes('--json');
const FIX = args.includes('--fix');

/** 主包体积上限（小游戏主包 4MB，见 project.config.json 的 bigPackageSizeSupport） */
const MAIN_PACKAGE_LIMIT = 4 * 1024 * 1024;

/** 开放数据域允许调用的 wx API（官方文档「开放数据域 - 限制」章节） */
const OPEN_DATA_ALLOWED = new Set([
  'getSystemInfo',
  'getSystemInfoSync',
  'onTouchStart',
  'onTouchMove',
  'onTouchEnd',
  'onTouchCancel',
  'offTouchStart',
  'offTouchMove',
  'offTouchEnd',
  'offTouchCancel',
  'createCanvas',
  'createImage',
  'getFriendCloudStorage',
  'getGroupCloudStorage',
  'getUserCloudStorage',
  'setUserCloudStorage',
  'removeUserCloudStorage',
  'onMessage',
  'getSharedCanvas'
]);

/** 允许直调平台 API 的目录（相对仓库根） */
const PLATFORM_DIRS = ['game/src/platform', 'game/src/openDataContext'];

/**
 * 需要做「小游戏运行时」校验的代码范围（相对仓库根）。
 * game/ 是小游戏运行根（miniprogramRoot）；cloudfunctions/ 在其之外，但仍需模块解析校验。
 * tools/ 是 Node 构建脚本、preview/ 是网页预览产物，都不会进小游戏包，
 * 它们可以自由使用 Node 内置模块与 ES6+ 语法，不参与模块解析与 ES5 校验。
 */
function isGameCode(rel) {
  return rel === 'game/game.js' || rel.startsWith('game/src/') || rel.startsWith('cloudfunctions/');
}

const problems = []; // { level: 'error'|'warning', group, file, message }
let checks = 0;

function report(level, group, file, message) {
  problems.push({ level, group, file, message });
}
const error = (g, f, m) => report('error', g, f, m);
const warn = (g, f, m) => report('warning', g, f, m);

function pass(group, message) {
  checks++;
  if (!AS_JSON) console.log('  ✓ ' + message);
}

function section(title) {
  if (!AS_JSON) console.log('\n' + title);
}

function rel(abs) {
  return path.relative(ROOT, abs).split(path.sep).join('/');
}

function listFiles(dir, out) {
  out = out || [];
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git') continue;
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
}

function readJsonSafe(abs, group) {
  try {
    return JSON.parse(fs.readFileSync(abs, 'utf8'));
  } catch (e) {
    error(group, rel(abs), 'JSON 解析失败：' + e.message);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* 1. 语法解析                                                          */
/* ------------------------------------------------------------------ */
function checkSyntax(files) {
  section('1. 语法解析（等价 IDE 编译期的语法检查）');
  let bad = 0;
  let n = 0;
  for (const abs of files) {
    if (!abs.endsWith('.js')) continue;
    n++;
    const code = fs.readFileSync(abs, 'utf8');
    try {
      // 用 vm.Script 编译但不执行：与 node --check 同源，能报出行列号
      new vm.Script(code, { filename: abs });
    } catch (e) {
      bad++;
      const loc = e.stack && e.stack.split('\n')[0];
      error('syntax', rel(abs), '语法错误：' + (loc || e.message));
    }
  }
  if (!bad) pass('syntax', n + ' 个 JS 文件语法全部正确');
}

/* ------------------------------------------------------------------ */
/* 2. 模块解析 + 主域/开放数据域隔离                                     */
/* ------------------------------------------------------------------ */
function checkModules(files) {
  section('2. 模块解析（require 目标存在 + 主域与开放数据域不互相 require）');
  const odDir = path.join(GAME, 'src/openDataContext');
  let total = 0;
  let bad = 0;
  for (const abs of files) {
    if (!abs.endsWith('.js')) continue;
    const r = rel(abs);
    if (!isGameCode(r)) continue;
    const code = fs.readFileSync(abs, 'utf8');
    const re = /require\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    const inOpenData = abs.startsWith(odDir + path.sep);
    while ((m = re.exec(code))) {
      total++;
      const spec = m[1];
      if (spec.charAt(0) !== '.') {
        // 小游戏主域/开放数据域只能 require 包内文件；云函数可 require npm 包（wx-server-sdk）
        const isCloud = r.startsWith('cloudfunctions/');
        if (!isCloud) {
          bad++;
          error('module', r, '不得 require 包外模块：' + spec + '（小游戏只能 require 包内相对路径）');
        }
        continue;
      }
      const target = path.resolve(path.dirname(abs), spec);
      if (!fs.existsSync(target)) {
        bad++;
        error('module', r, 'require 目标不存在：' + spec);
        continue;
      }
      // 官方文档：主域与开放数据域代码不能相互 require
      const targetInOpenData = target.startsWith(odDir + path.sep);
      if (!inOpenData && targetInOpenData) {
        bad++;
        error('module', r, '主域不得 require 开放数据域文件：' + spec);
      }
      if (inOpenData && !targetInOpenData) {
        bad++;
        error('module', r, '开放数据域不得 require 主域文件：' + spec);
      }
    }
  }
  if (!bad) pass('module', total + ' 条 require 全部可解析，且主域/开放数据域无交叉引用');
}

/* ------------------------------------------------------------------ */
/* 3. ES5 语法约束                                                     */
/* ------------------------------------------------------------------ */
/**
 * 剥离注释与字符串字面量，避免把注释里的反引号/箭头误判为 ES6 语法。
 * 只做粗粒度剥离：足以让下面的关键字正则不误报。
 * 返回 { code, hasTemplate }：hasTemplate 记录是否出现过模板字符串（反引号），
 * 因为剥离后模板字符串会消失，必须单独标记，否则该规则形同虚设。
 */
function stripCommentsAndStrings(code) {
  let out = '';
  let hasTemplate = false;
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const next = code[i + 1];
    if (c === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      const quote = c;
      if (quote === '`') hasTemplate = true;
      i++;
      while (i < n) {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === quote) {
          i++;
          break;
        }
        // 模板字符串里的 ${} 内部仍可能含代码，这里保守地整段当字符串处理
        i++;
      }
      out += '""';
      continue;
    }
    out += c;
    i++;
  }
  return { code: out, hasTemplate };
}

const ES6_PATTERNS = [
  { re: /(^|[^\w$.])let\s+[\w$]/, name: 'let 声明' },
  { re: /(^|[^\w$.])const\s+[\w$]/, name: 'const 声明' },
  { re: /(^|[^\w$.])class\s+[\w$]/, name: 'class 声明' },
  { re: /=>/, name: '箭头函数' },
  { re: /(^|[^\w$.])async\s/, name: 'async' },
  { re: /(^|[^\w$.])await\s/, name: 'await' },
  { re: /\.\.\./, name: '展开/剩余语法' },
  { re: /(^|[^\w$.])import\s/, name: 'import' },
  { re: /(^|[^\w$.])export\s/, name: 'export' },
  { re: /for\s*\([^)]*\sof\s/, name: 'for...of' }
];

function checkEs5(files) {
  section('3. ES5 语法约束（game/src/ 与 game.js 直接写 ES5，不依赖 IDE 降级）');
  let bad = 0;
  let scanned = 0;
  for (const abs of files) {
    const r = rel(abs);
    // 云函数运行在 Node 上、tools 是构建脚本，均允许 ES6+
    if (!r.startsWith('game/src/') && r !== 'game/game.js') continue;
    if (r.startsWith('game/src/generated/')) continue; // 纯数据产物
    if (!r.endsWith('.js')) continue;
    scanned++;
    const stripped = stripCommentsAndStrings(fs.readFileSync(abs, 'utf8'));
    for (const p of ES6_PATTERNS) {
      if (p.re.test(stripped.code)) {
        bad++;
        error('es5', r, '出现 ES6+ 语法：' + p.name + '（game/src/ 约定写 ES5，避免 IDE 降级产物与单测行为不一致）');
      }
    }
    if (stripped.hasTemplate) {
      bad++;
      error('es5', r, '出现 ES6+ 语法：模板字符串（game/src/ 约定写 ES5，避免 IDE 降级产物与单测行为不一致）');
    }
  }
  if (!bad) pass('es5', scanned + ' 个主域文件均为 ES5 语法');
}

/* ------------------------------------------------------------------ */
/* 4. 包体积                                                            */
/* ------------------------------------------------------------------ */
/** 把 packOptions.ignore 规则编译成匹配函数（支持 folder/file/suffix/prefix/regexp/glob） */
function compileIgnore(rules) {
  const matchers = [];
  for (const rule of rules || []) {
    const value = String(rule.value || '');
    const type = rule.type;
    if (type === 'folder') {
      matchers.push((p) => p === value || p.startsWith(value + '/'));
    } else if (type === 'file') {
      matchers.push((p) => p === value);
    } else if (type === 'suffix') {
      matchers.push((p) => p.toLowerCase().endsWith(value.toLowerCase()));
    } else if (type === 'prefix') {
      matchers.push((p) => path.basename(p).toLowerCase().startsWith(value.toLowerCase()));
    } else if (type === 'regexp') {
      const re = new RegExp(value);
      matchers.push((p) => re.test(p));
    } else if (type === 'glob') {
      // 简化 glob：仅支持 ** / * / ?，足够覆盖常见写法
      const GLOBSTAR = '@@GLOBSTAR@@';
      const src = value
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*\*/g, GLOBSTAR)
        .replace(/\*/g, '[^/]*')
        .replace(/\?/g, '.')
        .replace(new RegExp(GLOBSTAR, 'g'), '.*');
      const re = new RegExp('^' + src + '$');
      matchers.push((p) => re.test(p));
    } else {
      warn('package', 'project.config.json', '未知的 packOptions.ignore type：' + type);
    }
  }
  return (p) => matchers.some((m) => m(p));
}

function checkPackageSize(projectConfig) {
  section('4. 包体积（小游戏主包上限 4MB）');
  const ignore = compileIgnore(projectConfig && projectConfig.packOptions && projectConfig.packOptions.ignore);
  // 官方文档：packOptions.ignore 的路径以 miniprogramRoot 为根。
  // 只有 miniprogramRoot 内的文件才会进包——cloudfunctions/ 与 tools/ 都在其外，天然不会被打包。
  const gameRoot = (projectConfig && projectConfig.miniprogramRoot) || '.';
  const gameDir = path.resolve(ROOT, gameRoot);
  const files = listFiles(gameDir, []).filter((abs) => {
    const r = path.relative(gameDir, abs).split(path.sep).join('/');
    if (r.startsWith('.git/') || r.startsWith('node_modules/')) return false;
    return !ignore(r);
  });
  let bytes = 0;
  const byDir = new Map();
  for (const abs of files) {
    const size = fs.statSync(abs).size;
    bytes += size;
    const top = path.relative(gameDir, abs).split(path.sep)[0];
    byDir.set(top, (byDir.get(top) || 0) + size);
  }
  const kb = (bytes / 1024).toFixed(1);
  const pct = ((bytes / MAIN_PACKAGE_LIMIT) * 100).toFixed(1);
  if (bytes > MAIN_PACKAGE_LIMIT) {
    error('package', '（整包）', `主包 ${kb} KB 超过上限 4096 KB`);
  } else if (bytes > MAIN_PACKAGE_LIMIT * 0.8) {
    warn('package', '（整包）', `主包 ${kb} KB 已达上限的 ${pct}%，注意余量`);
  } else {
    pass('package', `主包 ${kb} KB（上限 4096 KB，占 ${pct}%），共 ${files.length} 个文件`);
  }
  // 提示：不该进包的大目录（若有人误把它们放进 miniprogramRoot）
  const suspicious = ['tools', 'preview', 'docs', '.github', 'cloudfunctions'].filter((d) => byDir.has(d));
  if (suspicious.length) {
    const detail = suspicious.map((d) => `${d} ${(byDir.get(d) / 1024).toFixed(1)}KB`).join('、');
    warn(
      'package',
      'project.config.json',
      `以下目录位于 miniprogramRoot 内，会被打进上传包：${detail}。` +
        'tools/ 与 preview/ 不参与小游戏运行，cloudfunctions/ 必须在 miniprogramRoot 之外（否则开发者工具会逐文件报警告）'
    );
  }
  return { bytes, files: files.length };
}

/* ------------------------------------------------------------------ */
/* 5. 配置文件                                                          */
/* ------------------------------------------------------------------ */
function checkGameJson() {
  section('5. game.json / project.config.json 字段');
  const g = readJsonSafe(path.join(GAME, 'game.json'), 'config');
  if (g) {
    const validOrientation = ['portrait', 'landscape', 'landscapeLeft', 'landscapeRight'];
    if (!validOrientation.includes(g.deviceOrientation)) {
      error('config', 'game/game.json', 'deviceOrientation 缺失或非法：' + g.deviceOrientation);
    } else if (g.deviceOrientation !== 'landscape') {
      error('config', 'game/game.json', '本项目要求横屏，当前为 ' + g.deviceOrientation);
    } else {
      pass('config', 'game.json 横屏配置正确（landscape）');
    }

    if (g.openDataContext) {
      // openDataContext 相对 miniprogramRoot 解析
      const dir = path.join(GAME, g.openDataContext);
      if (!fs.existsSync(path.join(dir, 'index.js'))) {
        error('config', 'game/game.json', 'openDataContext 目录缺少 index.js：' + g.openDataContext);
      } else {
        pass('config', 'openDataContext 指向有效入口（' + g.openDataContext + '/index.js）');
      }
    } else {
      error('config', 'game/game.json', '缺少 openDataContext（好友榜依赖开放数据域）');
    }

    if (g.disableSetUserStorageFromMiniProgram !== true) {
      error('config', 'game/game.json', '应开启 disableSetUserStorageFromMiniProgram（防止前端直写托管数据）');
    } else {
      pass('config', '已禁止前端直写托管数据（全服榜只由云函数落库）');
    }
  }

  const p = readJsonSafe(path.join(ROOT, 'project.config.json'), 'config');
  if (p) {
    // 官方文档：compileType 有效值为 minigame / gamePlugin
    if (p.compileType !== 'minigame') {
      error(
        'config',
        'project.config.json',
        `compileType 应为 "minigame"（普通小游戏），当前为 ${JSON.stringify(p.compileType)}；` +
          '有效值只有 minigame / gamePlugin'
      );
    } else {
      pass('config', 'compileType = minigame');
    }

    // miniprogramRoot：决定小游戏运行根。缺了它，仓库根就是运行根，
    // 云函数目录会被开发者工具当小游戏代码扫描，逐文件报「在 cloudfunctionRoot 指定的目录」告警。
    if (!p.miniprogramRoot) {
      error(
        'config',
        'project.config.json',
        '缺少 miniprogramRoot：仓库根会成为小游戏运行根，cloudfunctions/ 会被开发者工具当小游戏代码扫描并逐文件报警告。' +
          '应把 game.js / game.json / src/ 放进独立目录并用 miniprogramRoot 指向它'
      );
    } else if (!fs.existsSync(path.join(ROOT, p.miniprogramRoot))) {
      error('config', 'project.config.json', 'miniprogramRoot 指向的目录不存在：' + p.miniprogramRoot);
    } else if (!fs.existsSync(path.join(ROOT, p.miniprogramRoot, 'game.js'))) {
      error('config', 'project.config.json', 'miniprogramRoot 内缺少小游戏入口 game.js：' + p.miniprogramRoot);
    } else {
      pass('config', 'miniprogramRoot = ' + p.miniprogramRoot + '（小游戏运行根）');
    }

    if (!p.cloudfunctionRoot) {
      error('config', 'project.config.json', '缺少 cloudfunctionRoot（云函数目录未声明，开发者工具不会识别云函数）');
    } else if (!fs.existsSync(path.join(ROOT, p.cloudfunctionRoot))) {
      error('config', 'project.config.json', 'cloudfunctionRoot 指向的目录不存在：' + p.cloudfunctionRoot);
    } else {
      pass('config', 'cloudfunctionRoot = ' + p.cloudfunctionRoot);
    }

    // 云函数目录必须位于 miniprogramRoot 之外——这正是那 9 条警告的根因，必须守住
    if (p.miniprogramRoot && p.cloudfunctionRoot) {
      const gameDir = path.resolve(ROOT, p.miniprogramRoot);
      const cloudDir = path.resolve(ROOT, p.cloudfunctionRoot);
      const inside =
        cloudDir === gameDir || cloudDir.startsWith(gameDir + path.sep);
      if (inside) {
        error(
          'config',
          'project.config.json',
          `cloudfunctionRoot（${p.cloudfunctionRoot}）位于 miniprogramRoot（${p.miniprogramRoot}）之内：` +
            '开发者工具会把云函数当小游戏代码扫描，逐文件报「在 cloudfunctionRoot 指定的目录」告警。' +
            '请把云函数目录移到 miniprogramRoot 之外'
        );
      } else {
        pass('config', '云函数目录位于小游戏运行根之外（不会触发目录结构告警）');
      }
    }

    if (!p.appid) {
      error('config', 'project.config.json', '缺少 appid');
    } else if (p.appid === 'touristappid') {
      warn(
        'config',
        'project.config.json',
        'appid 仍是 touristappid（游客模式）：云开发与开放数据域不可用，需换成真实小游戏 AppID'
      );
    } else if (!/^wx[0-9a-f]{16}$/.test(p.appid)) {
      error('config', 'project.config.json', 'appid 格式非法：' + p.appid);
    } else {
      // AppID 属公开信息（官方社区明确「AppID 是公开信息，泄露不会带来安全风险」），可入库
      pass('config', 'appid 已配置（' + p.appid + '）');
    }

    const s = p.setting || {};
    if (s.es6 !== s.enhance) {
      error('config', 'project.config.json', 'setting.es6 与 setting.enhance 必须同时为 true 或 false');
    } else {
      pass('config', 'setting.es6 / enhance 一致（' + s.es6 + '）');
    }
  }

  // 入口文件（位于 miniprogramRoot 内）
  const entry = path.join(GAME, 'game.js');
  if (!fs.existsSync(entry)) {
    error('config', 'game/game.js', '缺少小游戏主域入口 game.js');
  } else {
    const code = fs.readFileSync(entry, 'utf8');
    if (!/require\(\s*['"]\.\/src\/main\.js['"]\s*\)/.test(code)) {
      error('config', 'game/game.js', '未找到 require("./src/main.js")，主域入口不完整');
    } else {
      pass('config', 'game.js 正确引入 ./src/main.js');
    }
  }
  return p;
}

/* ------------------------------------------------------------------ */
/* 6. 开放数据域 API 白名单                                              */
/* ------------------------------------------------------------------ */
function checkOpenDataApis() {
  section('6. 开放数据域 API 白名单（只能用官方文档列出的 API）');
  const dir = path.join(GAME, 'src/openDataContext');
  const files = listFiles(dir, []).filter((f) => f.endsWith('.js'));
  if (!files.length) {
    error('opendata', 'game/src/openDataContext', '开放数据域目录下没有 JS 文件');
    return;
  }
  const used = new Set();
  let bad = 0;
  for (const abs of files) {
    const raw = fs.readFileSync(abs, 'utf8');
    const code = stripCommentsAndStrings(raw).code;
    const re = /\bwx\.([A-Za-z_]\w*)/g;
    let m;
    while ((m = re.exec(code))) {
      used.add(m[1]);
      if (!OPEN_DATA_ALLOWED.has(m[1])) {
        bad++;
        error('opendata', rel(abs), '开放数据域不得调用 wx.' + m[1] + '（不在官方白名单内）');
      }
    }
    // 域内不得使用网络请求（文档未提供 wx.request）
    if (/wx\.request/.test(code)) {
      bad++;
      error('opendata', rel(abs), '开放数据域不得发起网络请求');
    }
  }
  if (!bad) pass('opendata', '开放数据域使用的 API 均在白名单内：' + [...used].sort().join(', '));

  // 头像只能用本地或微信 CDN 图片
  for (const abs of files) {
    const code = fs.readFileSync(abs, 'utf8');
    if (/https?:\/\/(?![\w.-]*\.(?:weixin|qq)\.com)/.test(code)) {
      warn('opendata', rel(abs), '开放数据域出现非微信域名的图片/资源地址，头像只能来自本地或微信 CDN');
    }
  }
}

/* ------------------------------------------------------------------ */
/* 7. 平台调用分层                                                      */
/* ------------------------------------------------------------------ */
function checkLayering(files) {
  section('7. 平台调用分层（业务代码不得直调 wx. / tt.）');
  let bad = 0;
  let scanned = 0;
  for (const abs of files) {
    const r = rel(abs);
    if (!r.startsWith('game/src/') || !r.endsWith('.js')) continue;
    if (PLATFORM_DIRS.some((d) => r.startsWith(d + '/'))) continue;
    scanned++;
    const code = stripCommentsAndStrings(fs.readFileSync(abs, 'utf8')).code;
    const hit = code.match(/\b(wx|tt)\.[A-Za-z_]\w*/g);
    if (hit) {
      bad++;
      error('layering', r, '业务代码出现平台直调：' + [...new Set(hit)].join(', ') + '（应经 game/src/platform 适配层）');
    }
  }
  if (!bad) pass('layering', scanned + ' 个业务文件均无平台直调');
}

/* ------------------------------------------------------------------ */
/* 8. 敏感信息                                                          */
/* ------------------------------------------------------------------ */
const SECRET_PATTERNS = [
  { re: /github_pat_[A-Za-z0-9_]{20,}/, name: 'GitHub Fine-grained 令牌' },
  { re: /\bghp_[A-Za-z0-9]{30,}/, name: 'GitHub 令牌' },
  { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, name: '私钥' },
  { re: /\bAKID[A-Za-z0-9]{12,}/, name: '腾讯云密钥' },
  // AppSecret 是真正的敏感数据（官方明确不得出现在小程序包内，泄露需重置）。
  // 键名可能带 app 前缀、可能带引号，大小写与分隔符不统一，这里统一放宽匹配。
  {
    re: /["']?\b(?:app[_-]?secret|secret)\b["']?\s*[:=]\s*["'][A-Za-z0-9_-]{16,}["']/i,
    name: 'AppSecret / secret'
  }
];

function checkSecrets(files) {
  section('8. 敏感信息（令牌 / 私钥 / AppSecret 不得进仓库；AppID 属公开信息，不拦）');
  let bad = 0;
  for (const abs of files) {
    const r = rel(abs);
    if (r.startsWith('.git/')) continue;
    let code;
    try {
      code = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      continue;
    }
    for (const p of SECRET_PATTERNS) {
      if (p.re.test(code)) {
        bad++;
        error('secret', r, '检测到疑似敏感信息：' + p.name);
      }
    }
  }
  if (!bad) pass('secret', '未发现令牌 / 私钥 / AppSecret');

  // .env 类文件不得被提交
  const gitignore = path.join(ROOT, '.gitignore');
  if (fs.existsSync(gitignore)) {
    const gi = fs.readFileSync(gitignore, 'utf8');
    for (const must of ['node_modules/', 'project.private.config.json', '.env']) {
      if (!gi.split('\n').some((l) => l.trim() === must)) {
        error('secret', '.gitignore', '缺少忽略规则：' + must);
      }
    }
    pass('secret', '.gitignore 覆盖 node_modules / project.private.config.json / .env');
  } else {
    error('secret', '.gitignore', '缺少 .gitignore');
  }
}

/* ------------------------------------------------------------------ */
/* 9. 生成产物一致性                                                     */
/* ------------------------------------------------------------------ */
function checkGenerated() {
  section('9. 生成产物与源一致（tables.js / 云函数 lib / 预览包）');
  let tables;
  try {
    tables = loadTables();
  } catch (e) {
    error('generated', 'config/', e.message);
    return;
  }
  pass('generated', 'config/*.json 校验通过');

  const tablesPath = path.join(GAME, 'src/generated/tables.js');
  const expectTables = renderTables(tables);
  if (!fs.existsSync(tablesPath)) {
    error('generated', 'game/src/generated/tables.js', '文件不存在，请运行 npm run build');
  } else if (fs.readFileSync(tablesPath, 'utf8') !== expectTables) {
    if (FIX) {
      fs.writeFileSync(tablesPath, expectTables);
      pass('generated', 'game/src/generated/tables.js 已按 config 重写');
    } else {
      error('generated', 'game/src/generated/tables.js', '与 config/*.json 不一致，请运行 npm run build');
    }
  } else {
    pass('generated', 'game/src/generated/tables.js 与 config/*.json 一致');
  }

  // 云函数 lib 必须是 game/src 的逐字节副本（云函数不能引用目录外文件）
  let libBad = 0;
  for (const src of CLOUD_LIB_FILES) {
    const from = path.join(GAME, src);
    const to = path.join(ROOT, 'cloudfunctions/rank/lib', src.replace(/^src\//, ''));
    if (!fs.existsSync(to)) {
      libBad++;
      error('generated', rel(to), '云函数 lib 缺少同步文件，请运行 npm run build');
      continue;
    }
    if (!fs.readFileSync(from).equals(fs.readFileSync(to))) {
      libBad++;
      error('generated', rel(to), '与 game/' + src + ' 不一致，请运行 npm run build');
    }
  }
  if (!libBad) pass('generated', CLOUD_LIB_FILES.length + ' 个云函数 lib 文件与 game/src 一致');

  // 预览包
  const bundlePath = path.join(ROOT, 'preview/game.bundle.js');
  if (!fs.existsSync(bundlePath)) {
    warn('generated', 'preview/game.bundle.js', '预览包不存在，请运行 npm run build');
  } else {
    // renderBundle 会沿着 require 递归读源码；模块缺失时抛错。
    // 必须兜住：否则 lint 会在这一步崩溃退出，前面所有检查结果都拿不到。
    let expect = null;
    try {
      expect = renderBundle();
    } catch (e) {
      error('generated', 'preview/game.bundle.js', '无法重新打包（源码不可解析）：' + e.message);
    }
    if (expect) {
      if (fs.readFileSync(bundlePath, 'utf8') !== expect.code) {
        if (FIX) {
          fs.writeFileSync(bundlePath, expect.code);
          pass('generated', 'preview/game.bundle.js 已重新打包');
        } else {
          error('generated', 'preview/game.bundle.js', '与 src 不一致（源码已改动但未重新打包），请运行 npm run build');
        }
      } else {
        pass('generated', 'preview/game.bundle.js 与 src 一致（' + expect.modules + ' 个模块）');
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
/* ------------------------------------------------------------------ */
const allFiles = listFiles(ROOT, []);
const projectConfig = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT, 'project.config.json'), 'utf8'));
  } catch (e) {
    return null;
  }
})();

if (!AS_JSON) console.log('静态校验（替代微信开发者工具的编译期检查）' + (FIX ? ' —— 已启用 --fix' : ''));

// 任何一项检查自身抛错都必须记为 error，而不是让整个 lint 崩溃退出——
// 否则会出现「看起来没报错」但实际什么都没检查的假通过。
const STEPS = [
  ['syntax', () => checkSyntax(allFiles)],
  ['module', () => checkModules(allFiles)],
  ['es5', () => checkEs5(allFiles)],
  ['package', () => checkPackageSize(projectConfig)],
  ['config', () => checkGameJson()],
  ['opendata', () => checkOpenDataApis()],
  ['layering', () => checkLayering(allFiles)],
  ['secret', () => checkSecrets(allFiles)],
  ['generated', () => checkGenerated()]
];
for (const [group, fn] of STEPS) {
  try {
    fn();
  } catch (e) {
    error(group, '（lint 内部）', '该检查执行时抛出异常：' + (e && e.message));
  }
}

const errors = problems.filter((p) => p.level === 'error');
const warnings = problems.filter((p) => p.level === 'warning');

if (AS_JSON) {
  console.log(JSON.stringify({ ok: errors.length === 0, checks, errors, warnings }, null, 2));
} else {
  console.log('\n' + '='.repeat(72));
  if (warnings.length) {
    console.log('警告（' + warnings.length + '）');
    warnings.forEach((w) => console.log('  ! [' + w.group + '] ' + w.file + '：' + w.message));
  }
  if (errors.length) {
    console.log('错误（' + errors.length + '）');
    errors.forEach((e) => console.log('  ✗ [' + e.group + '] ' + e.file + '：' + e.message));
  }
  console.log('='.repeat(72));
  console.log(
    errors.length
      ? `✗ 静态校验失败：${errors.length} 个错误，${warnings.length} 个警告（通过 ${checks} 项）`
      : `✓ 静态校验通过：${checks} 项检查，${warnings.length} 个警告`
  );
}

process.exit(errors.length ? 1 : 0);

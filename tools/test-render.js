#!/usr/bin/env node
'use strict';

/**
 * 渲染层 / 音频 / UI 组件 自测（Node + 假画布，不需要浏览器）。
 *
 * 覆盖：
 * - render/shapes.js：像素椭圆 / 矩形的绘制范围与边界
 * - render/font.js：字形完整性、宽度测量、缩放、未知字符兜底、居中
 * - render/sprites.js：鸭子（8 方向 × 3 帧 × 3 配色 × 闪白）烘焙与缓存、
 *                      猎狗各姿态、泥鸽缩放、blit 锚点
 * - render/background.js：分层预渲染、延展区填充、未构建时的降级
 * - render/hud.js：面板 / 子弹 / 命中格 / 及格线 / 文本
 * - audio/synth.js：静音、噪声与音符合成、波形映射、BGM 步进、解锁与挂起
 * - ui/widgets.js：圆角按钮四态、面板、文本、命中判定、按压反馈、字号自适应
 *
 * 用法：node tools/test-render.js
 */
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const { makeCtx, makeCanvas, makePlatform } = require(path.join(__dirname, 'helpers/fake.js'));

const tables = require(path.join(ROOT, 'game', 'src/generated/tables.js'));
const shapes = require(path.join(ROOT, 'game', 'src/render/shapes.js'));
const font = require(path.join(ROOT, 'game', 'src/render/font.js'));
const { createSprites } = require(path.join(ROOT, 'game', 'src/render/sprites.js'));
const { createBackground } = require(path.join(ROOT, 'game', 'src/render/background.js'));
const { createHud } = require(path.join(ROOT, 'game', 'src/render/hud.js'));
const { createAudio } = require(path.join(ROOT, 'game', 'src/audio/synth.js'));
const { createUI } = require(path.join(ROOT, 'game', 'src/ui/widgets.js'));

let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) {
    pass++;
    console.log('  ✓ ' + name);
  } else {
    fail++;
    console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : ''));
  }
}
function section(t) {
  console.log('\n' + t);
}

// ---------- 1. 形状 ----------
section('1. 像素形状（render/shapes.js）');
{
  const ctx = makeCtx();
  shapes.ellipse(ctx, 10, 10, 4, 3, '#f00');
  check('椭圆按 1 逻辑像素 = 1 格绘制', ctx.rects.every((r) => r.w === 1 && r.h === 1));
  check('椭圆有像素输出', ctx.rects.length > 20, ctx.rects.length);
  const inBox = ctx.rects.every((r) => r.x >= 6 && r.x <= 14 && r.y >= 7 && r.y <= 13);
  check('像素全部落在包围盒内', inBox);
  check('中心点被填充', ctx.rects.some((r) => r.x === 10 && r.y === 10));
  check('填充色来自参数', ctx.rects[0].color === '#f00');
  check('椭圆上下左右对称', (() => {
    const set = new Set(ctx.rects.map((r) => r.x + ',' + r.y));
    return ctx.rects.every((r) => set.has(20 - r.x + ',' + r.y) && set.has(r.x + ',' + (20 - r.y)));
  })());

  const c2 = makeCtx();
  shapes.ellipse(c2, 5, 5, 0, 3, '#0f0');
  shapes.ellipse(c2, 5, 5, 3, -1, '#0f0');
  check('半径 <= 0 时不绘制（不抛错）', c2.rects.length === 0);

  const c3 = makeCtx();
  shapes.rect(c3, 2, 3, 10, 4, '#00f');
  check('矩形一次 fillRect', c3.rects.length === 1 && c3.rects[0].x === 2 && c3.rects[0].w === 10 && c3.rects[0].color === '#00f');
}

// ---------- 2. 点阵字体 ----------
section('2. 点阵字体（render/font.js）');
{
  check('字符尺寸常量 6×7', font.CHAR_W === 6 && font.CHAR_H === 7);
  check('空串宽度为 0', font.measure('') === 0);
  check('单字符宽度 = 5', font.measure('A') === 5);
  check('多字符宽度 = n*6-1', font.measure('ABC') === 17);
  check('缩放后宽度按倍数放大', font.measure('ABC', 2) === 34);
  check('数字也能测量', font.measure('12345') === 29);

  const drawCount = (text, scale) => {
    const ctx = makeCtx();
    font.draw(ctx, text, 0, 0, '#fff', scale);
    return ctx;
  };

  const zero = drawCount('0');
  check('数字 0 有像素输出', zero.rects.length > 10, zero.rects.length);
  check('所有像素宽度 = scale', zero.rects.every((r) => r.w === 1 && r.h === 1));

  // 每个字形都必须能画出像素（空格除外）
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ!.+-/?%*=';
  const empty = [];
  for (const ch of chars) {
    const c = drawCount(ch);
    if (c.rects.length === 0) empty.push(ch);
  }
  check('全部数字 / 大写字母 / 符号都有像素', empty.length === 0, empty);

  const sp = drawCount(' ');
  check('空格不绘制像素', sp.rects.length === 0);

  const lower = drawCount('abc');
  const upper = drawCount('ABC');
  check('小写自动转大写', lower.rects.length === upper.rects.length && lower.rects[0].x === upper.rects[0].x);

  const unknown = drawCount('#');
  const q = drawCount('?');
  check('未收录字符回退为 ?', unknown.rects.length === q.rects.length && unknown.rects.length > 0);

  const s2 = drawCount('A', 2);
  const s1 = drawCount('A');
  check('scale=2 时每个像素放大为 2×2', s2.rects.every((r) => r.w === 2 && r.h === 2) && s2.rects.length === s1.rects.length);
  check('scale=2 时字符间距按倍数拉开', (() => {
    const c = drawCount('AB', 2);
    const xs = c.rects.map((r) => r.x);
    return Math.max(...xs) - Math.min(...xs) >= 12;
  })());

  const c = makeCtx();
  font.draw(c, 'AB', 10, 20, '#abc', 1);
  check('绘制起点 = 参数 (x, y)', Math.min(...c.rects.map((r) => r.x)) === 10 && Math.min(...c.rects.map((r) => r.y)) === 20);
  check('颜色来自参数', c.rects[0].color === '#abc');

  const cc = makeCtx();
  font.drawCentered(cc, 'ABCD', 100, 50, '#fff', 1);
  const minX = Math.min(...cc.rects.map((r) => r.x));
  const maxX = Math.max(...cc.rects.map((r) => r.x));
  const w = font.measure('ABCD');
  check('drawCentered 水平居中', Math.abs(minX - (100 - w / 2)) <= 1 && maxX <= 100 + w / 2, { minX, maxX, w });

  // 离屏烘焙：注入画布工厂后每字符一次 drawImage，不再逐像素 fillRect
  const fp = makePlatform();
  font.setCanvasFactory(fp.createOffscreenCanvas);
  const cb1 = makeCtx();
  font.draw(cb1, 'AB', 10, 20, '#fff', 2);
  check('烘焙路径每字符一次 drawImage 且无逐像素调用', cb1.images.length === 2 && cb1.rects.length === 0);
  check('烘焙产物尺寸 = 字模宽高 × 字号', cb1.images[0].img.width === font.CHAR_W * 2 && cb1.images[0].img.height === font.CHAR_H * 2);
  check('相邻字符按字宽错开', cb1.images[1].x - cb1.images[0].x === font.CHAR_W * 2);
  const cb2 = makeCtx();
  font.draw(cb2, 'A', 0, 0, '#fff', 2);
  check('同字符同字号命中缓存（复用离屏画布）', cb2.images[0].img === cb1.images[0].img);
  const cb3 = makeCtx();
  font.draw(cb3, 'A', 0, 0, '#000', 2);
  check('不同颜色分别烘焙，不会串色', cb3.images[0].img !== cb1.images[0].img);
  font.setCanvasFactory(null);
  const cb4 = makeCtx();
  font.draw(cb4, 'A', 0, 0, '#fff', 1);
  check('撤销工厂后回到逐像素路径', cb4.rects.length > 0 && cb4.images.length === 0);
}

// ---------- 3. 精灵 ----------
section('3. 像素精灵（render/sprites.js）');
{
  const platform = makePlatform();
  const sprites = createSprites(platform, tables);

  const d1 = sprites.duck('black', 'E', 0, false);
  check('鸭子精灵 24×24', d1.canvas.width === 24 && d1.canvas.height === 24);
  check('鸭子锚点 (12,12)', d1.ox === 12 && d1.oy === 12);
  check('鸭子有像素输出', d1.canvas._ctx.rects.length > 30, d1.canvas._ctx.rects.length);
  check('烘焙时关闭平滑（保持颗粒感）', d1.canvas._ctx.imageSmoothingEnabled === false);
  check('同一 key 命中缓存', sprites.duck('black', 'E', 0, false) === d1);
  check('不同帧不共用缓存', sprites.duck('black', 'E', 1, false) !== d1);
  check('闪白与普通不同', sprites.duck('black', 'E', 0, true) !== d1);

  const dirIds = tables.target.dirs.map((d) => d.id);
  let allOk = true;
  let minPx = 1e9;
  for (const typeId of tables.target.spawn.duckTypeIds) {
    for (const dirId of dirIds) {
      for (let f = 0; f < 3; f++) {
        for (const flash of [false, true]) {
          const s = sprites.duck(typeId, dirId, f, flash);
          const n = s.canvas._ctx.rects.length;
          if (n === 0) allOk = false;
          minPx = Math.min(minPx, n);
        }
      }
    }
  }
  check('3 配色 × 8 方向 × 3 帧 × 闪白 全部烘焙成功', allOk, { minPx });
  check('每帧都有足够像素', minPx >= 20, minPx);

  const flashSprite = sprites.duck('blue', 'N', 0, true);
  check('闪白帧只使用白色', flashSprite.canvas._ctx.rects.every((r) => r.color === '#ffffff'));
  const normalSprite = sprites.duck('blue', 'N', 0, false);
  check('普通帧使用配置表配色', normalSprite.canvas._ctx.rects.some((r) => r.color === tables.target.rows.find((r) => r.id === 'blue').colors.body));

  // 三个方向分支：水平 / 垂直 / 斜向
  const sig = (canvas) => canvas._ctx.rects.map((r) => r.x + ',' + r.y + ',' + r.color).join('|');
  const beakColor = tables.target.rows.find((r) => r.id === 'red').colors.beak;
  const beakOffset = (canvas) => {
    const pts = canvas._ctx.rects.filter((r) => r.color === beakColor);
    const dx = pts.reduce((s, r) => s + (r.x + (r.w || 1) / 2 - 12), 0) / pts.length;
    const dy = pts.reduce((s, r) => s + (r.y + (r.h || 1) / 2 - 12), 0) / pts.length;
    return { dx, dy };
  };
  const horiz = sprites.duck('red', 'E', 0, false).canvas;
  const vert = sprites.duck('red', 'N', 0, false).canvas;
  const diag = sprites.duck('red', 'NE', 0, false).canvas;
  check('水平 / 垂直 / 斜向三种画法都产出像素且互不相同',
    horiz._ctx.rects.length > 0 && vert._ctx.rects.length > 0 && diag._ctx.rects.length > 0 &&
      new Set([sig(horiz), sig(vert), sig(diag)]).size === 3);
  const hb = beakOffset(horiz);
  const vb = beakOffset(vert);
  check('水平飞行喙朝右、垂直飞行喙朝上', Math.abs(hb.dx) > Math.abs(hb.dy) && Math.abs(vb.dy) > Math.abs(vb.dx), { hb, vb });
  check('朝左飞与朝右飞镜像（喙的 dx 符号相反）', (() => {
    const w = beakOffset(sprites.duck('red', 'W', 0, false).canvas);
    return Math.sign(w.dx) === -Math.sign(hb.dx) && Math.abs(w.dx) === Math.abs(hb.dx);
  })());
  check('翅膀三帧像素不同（扇翅动画有效）', (() => {
    const a = sig(sprites.duck('black', 'E', 0, false).canvas);
    const b = sig(sprites.duck('black', 'E', 2, false).canvas);
    return a !== b;
  })());
  check('未知方向回退为 E（画面一致）', sig(sprites.duck('black', 'UP', 0, false).canvas) === sig(sprites.duck('black', 'E', 0, false).canvas));
  let threw = false;
  try {
    sprites.duck('ghost', 'E', 0, false);
  } catch (e) {
    threw = true;
  }
  check('未知鸭子配色直接抛错（暴露配置错误）', threw);

  // 猎狗
  const poses = ['walk1', 'walk2', 'jump', 'hold1', 'hold2', 'laugh1', 'laugh2'];
  let dogOk = true;
  for (const pose of poses) {
    const s = sprites.dog(pose, null);
    if (s.canvas.width !== 36 || s.canvas.height !== 26 || s.canvas._ctx.rects.length === 0) dogOk = false;
  }
  check('猎狗 7 个姿态全部烘焙成功（36×26）', dogOk);
  check('猎狗锚点 (18,24)', sprites.dog('walk1', null).ox === 18 && sprites.dog('walk1', null).oy === 24);
  check('姿态缓存生效', sprites.dog('walk1', null) === sprites.dog('walk1', null));
  check('同一姿态叼鸭与不叼鸭不同', sprites.dog('hold1', 'black') !== sprites.dog('hold1', null));
  check('叼鸭帧出现鸭子配色', (() => {
    const c = sprites.dog('hold1', 'red').canvas._ctx;
    const col = tables.target.rows.find((r) => r.id === 'red').colors.body;
    return c.rects.some((r) => r.color === col);
  })());
  check('叼不存在的鸭子配色时退化为不叼（画面一致）', sig(sprites.dog('hold1', 'ghost').canvas) === sig(sprites.dog('hold1', null).canvas));
  check('猎狗颜色来自配置表', (() => {
    const c = sprites.dog('walk1', null).canvas._ctx;
    return c.rects.some((r) => r.color === tables.ui.colors.dogBody);
  })());
  check('走 / 跳 / 叼 / 笑 四类姿态画面互不相同', (() => {
    const sig = (pose) => sprites.dog(pose, null).canvas._ctx.rects.map((r) => r.x + ',' + r.y).join('|');
    const s = new Set(['walk1', 'jump', 'hold1', 'laugh1'].map(sig));
    return s.size === 4;
  })());

  // 泥鸽
  const clayRow = tables.target.rows.find((r) => r.kind === 'clay');
  const cc = makeCtx();
  sprites.drawClay(cc, 100, 50, 1, clayRow.colors, false);
  const full = cc.rects.length;
  const c2 = makeCtx();
  sprites.drawClay(c2, 100, 50, 0.5, clayRow.colors, false);
  check('泥鸽按缩放实时绘制（缩放越小像素越少）', full > c2.rects.length && c2.rects.length > 0, { full, half: c2.rects.length });
  check('泥鸽使用配置表配色', cc.rects.some((r) => r.color === clayRow.colors.body));
  const c3 = makeCtx();
  sprites.drawClay(c3, 100, 50, 1, clayRow.colors, true);
  check('泥鸽闪白帧全白', c3.rects.every((r) => r.color === '#ffffff'));
  check('泥鸽绘制位置以 (x,y) 为中心', (() => {
    const xs = cc.rects.map((r) => r.x);
    const ys = cc.rects.map((r) => r.y);
    return Math.min(...xs) >= 90 && Math.max(...xs) <= 110 && Math.min(...ys) >= 45 && Math.max(...ys) <= 56;
  })());

  // blit
  const b = makeCtx();
  sprites.blit(b, d1, 100.4, 50.6);
  check('blit 按锚点取整后绘制', b.images.length === 1 && b.images[0].x === 100 - 12 && b.images[0].y === 51 - 12, b.images[0]);
}

// ---------- 4. 背景 ----------
section('4. 分层背景（render/background.js）');
{
  const platform = makePlatform();
  const bg = createBackground(platform, tables);

  const ctx0 = makeCtx();
  bg.drawBack(ctx0);
  bg.drawFront(ctx0);
  check('未构建时绘制不抛错、不画任何东西', ctx0.images.length === 0 && ctx0.rects.length === 0);

  const vp = {
    logicalW: 256 + 80,
    ext: { left: 40, right: 40, top: 6, bottom: 4 }
  };
  bg.rebuild(vp);

  const cb = makeCtx();
  bg.drawBack(cb);
  check('背景层一次 drawImage', cb.images.length === 1);
  check('背景层绘制在核心区坐标系原点（x 偏移 = -延展左宽）', cb.images[0].x === -40 && cb.images[0].y === 0, cb.images[0]);
  const topFill = cb.rects.find((r) => r.y < 0);
  check('顶部延展区用天空色填充', topFill && topFill.color === tables.ui.colors.skyBands[0], topFill);
  const bottomFill = cb.rects.find((r) => r.y >= tables.global.core.h);
  check('底部延展区用地面色填充', bottomFill && bottomFill.color === tables.ui.colors.ground, bottomFill);

  const cf = makeCtx();
  bg.drawFront(cf);
  check('前景层一次 drawImage', cf.images.length === 1);
  check('前景层不再重复填顶部（避免把天空盖成地面）', !cf.rects.some((r) => r.y < 0));
  check('前景层只补底部延展', cf.rects.some((r) => r.y >= tables.global.core.h));

  const vp2 = { logicalW: 256, ext: { left: 0, right: 0, top: 0, bottom: 0 } };
  bg.rebuild(vp2);
  const c2 = makeCtx();
  bg.drawBack(c2);
  bg.drawFront(c2);
  check('无延展区时不产生额外填充矩形', c2.rects.length === 0 && c2.images.length === 2);

  // 预渲染内容：天空色带 + 远山 + 树 + 草 + 地面都在离屏画布上
  const back = cb.images[0].img._ctx;
  const front = cf.images[0].img._ctx;
  const colors = new Set(back.rects.map((r) => r.color));
  check('背景层包含天空色带 / 云 / 远山 / 树 / 草',
    [tables.ui.colors.skyBands[0], tables.ui.colors.cloud, tables.ui.colors.hill, tables.ui.colors.treeLeaf, tables.ui.colors.grassBack].every((c) => colors.has(c)),
    [...colors]);
  check('前景层包含前景草与地面', (() => {
    const fc = new Set(front.rects.map((r) => r.color));
    return fc.has(tables.ui.colors.grassFront) && fc.has(tables.ui.colors.ground);
  })());
  check('离屏画布关闭平滑', back.imageSmoothingEnabled === false && front.imageSmoothingEnabled === false);
}

// ---------- 5. HUD ----------
section('5. HUD（render/hud.js）');
{
  const hud = createHud(tables);
  const H = tables.ui.hud;
  const C = tables.ui.colors;
  const st = { round: 3, shotsLeft: 2, shotsPerGroup: 3, hits: 4, passLine: 6, targetsPerRound: 10, score: 12500 };
  const ctx = makeCtx();
  hud.draw(ctx, st);

  // HUD 文字用点阵字体绘制（不经过 fillText），按各标签所在区域统计像素
  const y1 = H.panelY + 5;
  const y2 = H.panelY + 21;
  const inBox = (x0, x1, y0, y1b) => ctx.rects.filter((r) => r.x >= x0 && r.x < x1 && r.y >= y0 && r.y < y1b).length;
  const w = (t) => font.measure(t);
  check('ROUND 标签区域有像素', inBox(H.marginX, H.marginX + w('ROUND'), y1, y1 + 7) > 0);
  check('轮次数字画在 ROUND 之后', inBox(H.marginX + 32, H.marginX + 32 + w(String(st.round)), y1, y1 + 7) > 0);
  check('SHOT 标签区域有像素', inBox(78, 78 + w('SHOT'), y1, y1 + 7) > 0);
  check('SCORE 标签区域有像素', inBox(168, 168 + w('SCORE'), y1, y1 + 7) > 0);
  check('HIT 标签区域有像素', inBox(H.marginX, H.marginX + w('HIT'), y2, y2 + 7) > 0);
  const scoreX = tables.global.core.w - H.marginX - w(String(st.score));
  check('分数右对齐到核心区右边缘', inBox(scoreX, tables.global.core.w - H.marginX, y1, y1 + 7) > 0 && scoreX > 168 + w('SCORE'));
  const step = H.hitCellW + H.hitCellGap;
  const ratioX = H.hitStartX + st.targetsPerRound * step + 4;
  check('命中数文本画在命中格之后', inBox(ratioX, ratioX + w(st.hits + '/' + st.targetsPerRound), y2, y2 + 7) > 0);
  check('标签用 hudLabel 色、数值用 hudText 色', (() => {
    const labelPx = ctx.rects.filter((r) => r.y >= y1 && r.y < y1 + 7 && r.x >= H.marginX && r.x < H.marginX + w('ROUND'));
    const valuePx = ctx.rects.filter((r) => r.y >= y1 && r.y < y1 + 7 && r.x >= scoreX);
    return labelPx.length > 0 && labelPx.every((r) => r.color === C.hudLabel) && valuePx.every((r) => r.color === C.hudText);
  })());
  const panel = ctx.rects.find((r) => r.y === H.panelY && r.w === tables.global.core.w);
  check('底部信息面板铺满核心区宽度', !!panel && panel.color === C.hudBg);

  const bullets = ctx.rects.filter((r) => r.w === H.bulletSize && r.h === H.bulletSize + 2);
  check('子弹图标数量 = 每组子弹数', bullets.length === st.shotsPerGroup, bullets.length);
  check('剩余子弹用亮色、已消耗用暗色', bullets.filter((b) => b.color === C.bullet).length === st.shotsLeft && bullets.filter((b) => b.color === C.bulletEmpty).length === 1);

  const cells = ctx.rects.filter((r) => r.w === H.hitCellW && r.h === H.hitCellH);
  check('命中格数量 = 每轮目标数', cells.length === st.targetsPerRound, cells.length);
  check('已命中格数 = hits', cells.filter((c) => c.color === C.hitMark).length === st.hits);
  check('未命中格用暗色', cells.filter((c) => c.color === C.hitEmpty).length === st.targetsPerRound - st.hits);
  check('命中格按顺序排列', cells.every((c, i) => i === 0 || c.x > cells[i - 1].x));

  const pass = ctx.rects.find((r) => r.color === C.hudPass);
  const expectedX = Math.round(H.hitStartX + st.passLine * (H.hitCellW + H.hitCellGap) - H.hitCellGap / 2);
  check('及格线画在第 passLine 格之后', pass && pass.x === expectedX && pass.w === 1, { pass, expectedX });

  const c2 = makeCtx();
  hud.draw(c2, Object.assign({}, st, { shotsLeft: 0, hits: 0, score: 0, round: 1 }));
  check('零状态也能正常绘制', (() => {
    const y1b = H.panelY + 5;
    const y2b = H.panelY + 21;
    const scoreX0 = tables.global.core.w - H.marginX - font.measure('0');
    const ratioX0 = H.hitStartX + st.targetsPerRound * step + 4;
    const cnt = (x0, x1, y0, y1c) => c2.rects.filter((r) => r.x >= x0 && r.x < x1 && r.y >= y0 && r.y < y1c).length;
    return cnt(scoreX0, tables.global.core.w - H.marginX, y1b, y1b + 7) > 0 && cnt(ratioX0, ratioX0 + font.measure('0/10'), y2b, y2b + 7) > 0;
  })());
}

// ---------- 6. 音频 ----------
section('6. 8-bit 音频合成（audio/synth.js）');
{
  const mkSave = (muted) => {
    const mem = {};
    return {
      keys: tables.global.storage,
      get: (k) => (k in mem ? mem[k] : muted && k === tables.global.storage.mute ? '1' : null),
      set: (k, v) => {
        mem[k] = String(v);
      },
      _mem: mem
    };
  };
  const vol = tables.global.audio;

  // 默认（未静音）
  let platform = makePlatform();
  let save = mkSave(false);
  let audio = createAudio(platform, tables, save);
  check('初始未静音', audio.isMuted() === false);

  audio.play('shot');
  const log = platform._audio._log;
  check('噪声音效创建 buffer 与 bufferSource', log.buffers.length === 1 && log.sources.length === 1);
  check('噪声长度 = 采样率 × 时长', log.buffers[0].length === Math.floor(8000 * tables.audio.sfx.shot.dur));
  check('噪声数据带衰减（非全零）', (() => {
    const d = log.buffers[0].getChannelData(0);
    return d.length > 0 && Math.abs(d[0]) > 0;
  })());
  check('噪声音量 = 配置 vol × sfxVolume', log.gains[log.gains.length - 1].gain.value === tables.audio.sfx.shot.vol * vol.sfxVolume);

  audio.play('hit');
  const oscs = log.oscillators.slice();
  check('音符音效按 notes 数量创建振荡器', oscs.length === tables.audio.sfx.hit.notes.length, oscs.length);
  check('振荡器频率来自配置表', oscs[0].frequency.value === tables.audio.sfx.hit.notes[0] && oscs[1].frequency.value === tables.audio.sfx.hit.notes[1]);
  check('square 波形映射正确', oscs[0].type === 'square');
  check('音符按 noteDur 错开起始时间', oscs[1]._start > oscs[0]._start);
  check('音符带指数衰减包络', oscs[0]._to.gain._ramp === 0.0001);

  audio.play('escape'); // triangle
  check('triangle 波形映射正确', log.oscillators[log.oscillators.length - 1].type === 'triangle');

  // 犬吠：两声"汪—汪"——中频起音、上扬峰值、维持段、尾部下滑。
  // 旧版从起音就滑到 180Hz 且立即衰减，是打击式包络，真机上听成"咚咚"。
  audio.play('bark');
  const barks = log.oscillators.slice(-2);
  const bc = tables.audio.sfx.bark;
  check('汪汪声 = 两声锯齿波', barks.length === 2 && barks[0].type === 'sawtooth' && barks[1].type === 'sawtooth');
  const f0 = barks[0].frequency._events;
  check('频率：起音→上扬峰值→维持→下滑收尾',
    f0.length === 4 &&
    f0[0][0] === 'set' && f0[0][1] === bc.start[0] &&
    f0[1][0] === 'ramp' && f0[1][1] === bc.peak[0] &&
    f0[2][0] === 'set' && f0[2][1] === bc.peak[0] &&
    f0[3][0] === 'ramp' && f0[3][1] === bc.end[0], f0);
  check('下滑终点保持中频（>=300Hz，不会闷成咚）', bc.end[0] >= 300 && bc.end[1] >= 300);
  check('上扬与维持都发生在下滑之前', f0[1][2] < f0[2][2] && f0[2][2] < f0[3][2], f0);
  const g0 = barks[0]._to.gain._events;
  check('包络有持续段（非打击式立即衰减）',
    g0.length === 4 &&
    g0[0][0] === 'set' && g0[0][1] === 0.0001 &&
    g0[1][0] === 'ramp' &&
    g0[2][0] === 'set' && g0[2][1] === g0[1][1] &&
    g0[3][0] === 'ramp' && g0[3][1] === 0.0001 &&
    g0[2][2] > g0[1][2] && g0[3][2] > g0[2][2], g0);
  check('两声按配置间隔错开', Math.abs((barks[1]._start - barks[0]._start) - bc.gap) < 1e-6);

  let threw = false;
  try {
    audio.play('不存在的音效');
  } catch (e) {
    threw = true;
  }
  check('未知音效名不抛错', !threw);

  // 静音
  const p2 = makePlatform();
  const a2 = createAudio(p2, tables, mkSave(true));
  check('存档为静音时启动即静音', a2.isMuted() === true);
  a2.play('shot');
  check('静音时不创建任何音频节点', p2._audio._log.oscillators.length === 0 && p2._audio._log.buffers.length === 0);
  a2.setMuted(false);
  check('setMuted(false) 解除静音并写存档', a2.isMuted() === false && a2._saved === undefined);
  a2.play('ui');
  check('解除静音后恢复发声', p2._audio._log.oscillators.length === 1);
  a2.setMuted(true);
  check('setMuted(true) 再次静音', a2.isMuted() === true);

  // 主音量
  a2.setMuted(false);
  a2.play('ui');
  const g = p2._audio._log.gains;
  check('主增益节点接到 destination', g[0]._to === p2._audio.destination);

  // 无音频上下文
  const p3 = makePlatform({ createAudioContext: () => null });
  const a3 = createAudio(p3, tables, mkSave(false));
  threw = false;
  try {
    a3.play('shot');
    a3.unlock();
    a3.startBgm();
    a3.stopBgm();
    a3.suspend();
    a3.resume();
  } catch (e) {
    threw = true;
  }
  check('平台不支持音频时全部接口静默降级', !threw);

  // BGM
  const p4 = makePlatform();
  const a4 = createAudio(p4, tables, mkSave(false));
  a4.unlock();
  a4.startBgm();
  const iv = p4._timers.intervals;
  const ids = Object.keys(iv);
  check('startBgm 注册一个定时器', ids.length === 1);
  check('BGM 步进间隔来自配置表', iv[ids[0]].ms === tables.audio.bgm.stepSec * 1000);
  a4.startBgm();
  check('重复 startBgm 不重复注册', Object.keys(p4._timers.intervals).length === 1);

  const before = p4._audio._log.oscillators.length;
  iv[ids[0]].fn();
  const afterFirst = p4._audio._log.oscillators.length;
  check('BGM 每步创建一个振荡器', afterFirst === before + 1);
  const firstNote = p4._audio._log.oscillators[afterFirst - 1];
  check('BGM 音高 = root × 2^(半音/12)', firstNote.frequency.value === tables.audio.bgm.root * Math.pow(2, tables.audio.bgm.pattern[0] / 12));
  check('BGM 音量 = 配置 vol × bgmVolume', firstNote._to.gain._v === tables.audio.bgm.vol * vol.bgmVolume);

  // 走到 pattern 里的 null：应跳过不创建振荡器
  const nullIdx = tables.audio.bgm.pattern.indexOf(null);
  const cur = p4._audio._log.oscillators.length;
  for (let i = 1; i <= nullIdx; i++) iv[ids[0]].fn();
  const atNull = p4._audio._log.oscillators.length;
  check('pattern 中的 null 表示休止（不发声）', atNull === cur + nullIdx - 1, { nullIdx, created: atNull - cur });

  a4.stopBgm();
  check('stopBgm 清除定时器', Object.keys(p4._timers.intervals).length === 0);
  a4.stopBgm();
  check('重复 stopBgm 不抛错', true);

  // 切后台：清掉 BGM 定时器，避免挂起期间 currentTime 冻结导致恢复瞬间音符齐鸣
  const p7 = makePlatform();
  const a7 = createAudio(p7, tables, mkSave(false));
  a7.unlock();
  a7.startBgm();
  const id7 = Object.keys(p7._timers.intervals)[0];
  const tick7 = p7._timers.intervals[id7].fn;
  a7.suspend();
  check('切后台清除 BGM 定时器', Object.keys(p7._timers.intervals).length === 0);
  const osc7 = p7._audio._log.oscillators.length;
  tick7(); // 竞态：挂起瞬间已入队的回调仍执行一次
  check('挂起期间旧回调不再排音符（避免恢复瞬间齐鸣）', p7._audio._log.oscillators.length === osc7);
  a7.resume();
  check('回前台恢复挂起前的 BGM', Object.keys(p7._timers.intervals).length === 1 && p7._audio.state === 'running');

  const p8 = makePlatform();
  const a8 = createAudio(p8, tables, mkSave(false));
  a8.unlock();
  a8.startBgm();
  a8.stopBgm();
  a8.suspend();
  a8.resume();
  check('显式 stopBgm 后切后台不自动恢复', Object.keys(p8._timers.intervals).length === 0);

  // 解锁与挂起
  const p5 = makePlatform();
  p5._audio.state = 'suspended';
  const a5 = createAudio(p5, tables, mkSave(false));
  a5.unlock();
  check('首次触摸解锁：suspended 时调用 resume', p5._audio._log.resumed === 1 && p5._audio.state === 'running');
  a5.unlock();
  check('重复解锁不重复创建上下文', p5._audio._log.resumed === 1);
  a5.suspend();
  check('切后台挂起音频', p5._audio._log.suspended === 1 && p5._audio.state === 'suspended');
  a5.resume();
  check('回前台恢复音频', p5._audio.state === 'running');
  a5.play('ui');
  check('挂起状态下 play 会自动 resume', p5._audio._log.resumed >= 2);

  // 静音时 BGM 不发声
  const p6 = makePlatform();
  const a6 = createAudio(p6, tables, mkSave(true));
  a6.unlock();
  a6.startBgm();
  const id6 = Object.keys(p6._timers.intervals)[0];
  p6._timers.intervals[id6].fn();
  check('静音时 BGM 步进不发声', p6._audio._log.oscillators.length === 0);
}

// ---------- 7. UI 组件 ----------
section('7. UI 组件（ui/widgets.js）');
{
  const ui = createUI(tables);
  const C = tables.ui.colors;

  const c1 = makeCtx();
  ui.roundRect(c1, 0, 0, 100, 40, 8);
  const ops = c1.paths.map((p) => p.op);
  check('roundRect 路径：begin → moveTo/lineTo/arcTo → closePath',
    ops[0] === 'begin' && ops.filter((o) => o === 'arcTo').length === 4 && ops[ops.length - 1] === 'close');

  const c2 = makeCtx();
  ui.label(c2, '中文', 10, 20, 16, '#fff', 'center');
  check('label 使用系统字体 + 粗体 + 配置字号', /bold 16px/.test(c2.font) && c2.font.indexOf(tables.ui.font.family) >= 0);
  check('label 默认居中对齐、垂直居中', c2.textAlign === 'center' && c2.textBaseline === 'middle');
  check('label 不传 maxWidth 时为 4 参数调用', c2.texts[0].maxWidth === undefined);
  ui.label(c2, '长文本', 10, 20, 12, '#fff', 'left', 80);
  check('label 支持 maxWidth 压缩', c2.texts[1].maxWidth === 80 && c2.texts[1].align === 'left');
  check('label 字号取整', /bold 12px/.test(c2.font));

  const base = { x: 10, y: 20, w: 100, h: 44, label: '按钮' };
  const b1 = makeCtx();
  ui.button(b1, Object.assign({}, base), 1000);
  check('普通按钮用 uiButton 填充', b1.fills === 1 && b1.fillColors[0] === C.uiButton);
  check('普通按钮描边用 uiButtonBorder', b1.strokeColors[0] === C.uiButtonBorder);

  const b2 = makeCtx();
  ui.button(b2, Object.assign({}, base, { primary: true }), 1000);
  check('主按钮用 uiButtonPrimary 填充', b2.fillColors[0] === C.uiButtonPrimary);
  check('主按钮描边用 uiPanelBorder', b2.strokeColors[0] === C.uiPanelBorder);

  const b3 = makeCtx();
  ui.button(b3, Object.assign({}, base, { pressedUntil: 2000 }), 1000);
  check('按压态用 uiButtonDown', b3.fillColors[0] === C.uiButtonDown);
  const yPressed = b3.paths.find((p) => p.op === 'moveTo').y;
  check('按压态整体下移 2px（不改布局）', yPressed === base.y + 2, yPressed);

  const b4 = makeCtx();
  ui.button(b4, Object.assign({}, base, { disabled: true }), 1000);
  check('禁用态用 uiButtonDisabled', b4.fillColors[0] === C.uiButtonDisabled);
  check('禁用态优先于按压态', (() => {
    const c = makeCtx();
    ui.button(c, Object.assign({}, base, { disabled: true, pressedUntil: 2000 }), 1000);
    return c.fillColors[0] === C.uiButtonDisabled;
  })());

  const b5 = makeCtx();
  ui.button(b5, Object.assign({}, base, { fontPx: 22 }), 1000);
  check('fontPx 覆盖默认字号', /bold 22px/.test(b5.font));
  const b6 = makeCtx();
  ui.button(b6, Object.assign({}, base), 1000);
  check('未指定 fontPx 时用配置 cjkPx', /bold /.test(b6.font) && b6.font.indexOf(tables.ui.font.cjkPx + 'px') >= 0);
  check('按压过期后回到普通态', (() => {
    const c = makeCtx();
    ui.button(c, Object.assign({}, base, { pressedUntil: 900 }), 1000);
    return c.fillColors[0] === C.uiButton;
  })());

  const p = makeCtx();
  ui.panel(p, 5, 6, 200, 100);
  check('面板：填充 + 描边', p.fills === 1 && p.strokes === 1 && p.fillColors[0] === C.uiPanel && p.strokeColors[0] === C.uiPanelBorder && p.lineWidth === 2);

  const d = makeCtx();
  ui.dim(d, 844, 390);
  check('dim 铺满全屏', d.rects.length === 1 && d.rects[0].w === 844 && d.rects[0].h === 390 && d.rects[0].color === C.uiDim);

  const btn = { x: 10, y: 20, w: 100, h: 44 };
  check('hit：内部命中', ui.hit(btn, 50, 40) === true);
  check('hit：边界算命中', ui.hit(btn, 10, 20) && ui.hit(btn, 110, 64));
  check('hit：外部不命中', !ui.hit(btn, 9, 40) && !ui.hit(btn, 111, 40) && !ui.hit(btn, 50, 65));

  const pb = {};
  ui.press(pb, 1000);
  check('press 设置 pressedUntil = now + 配置时长', pb.pressedUntil === 1000 + tables.ui.anim.buttonPressMs);

  check('fit：高度充足时不超过 1', ui.fit(800, 390) === 1);
  check('fit：在 0.7~1 之间按比例缩放', Math.abs(ui.fit(300, 390) - 300 / 390) < 1e-9);
  check('fit：下限 0.7', ui.fit(100, 390) === 0.7 && ui.fit(195, 390) === 0.7);
  check('暴露 colors / layout / anim 配置', ui.colors === C && ui.layout === tables.ui.layout && ui.anim === tables.ui.anim);
}

console.log(`\n结果：通过 ${pass} 项，失败 ${fail} 项`);
process.exit(fail ? 1 : 0);

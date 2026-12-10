#!/usr/bin/env node
'use strict';

/**
 * 统一测试入口：依次跑完所有单测文件，汇总通过/失败数。
 * 任意一个文件失败，整体退出码为 1（可直接接 CI）。
 *
 * 用法：
 *   node tools/test-all.js
 *   NODE_V8_COVERAGE=/tmp/sd-cov node tools/test-all.js && node tools/coverage.js
 */
const path = require('path');
const { spawnSync } = require('child_process');

const FILES = [
  'tools/test-logic.js', // 玩法逻辑 + 配置表 + 防作弊重放
  'tools/test-framework.js', // 主循环 / 事件总线 / 横屏布局 / 云函数 lib / 分层约束
  'tools/test-platform.js', // 平台适配层 / 存档 / 配置加载 / 随机数
  'tools/test-render.js', // 渲染（形状 / 字体 / 精灵 / 背景 / HUD）+ 音频 + UI 组件
  'tools/test-scene.js', // 场景管理 + 标题 / 对局 / 结算 / 排行榜场景
  'tools/test-rank.js', // 排行榜数据层 + mock 云 + 开放数据域 + 云函数入口
  'tools/test-main.js', // 组合根：装配、平台接线、启动参数、主循环、启动失败兜底
  'tools/test-lint.js' // lint 自测：验证静态校验规则真的能抓到问题
];

let failed = 0;
const results = [];
for (const rel of FILES) {
  const abs = path.resolve(__dirname, '..', rel);
  console.log('\n' + '='.repeat(72));
  console.log('▶ ' + rel);
  console.log('='.repeat(72));
  const r = spawnSync(process.execPath, [abs], { stdio: 'inherit', env: process.env });
  const ok = r.status === 0;
  if (!ok) failed++;
  results.push({ file: rel, ok });
}

console.log('\n' + '='.repeat(72));
console.log('汇总');
console.log('='.repeat(72));
for (const r of results) console.log((r.ok ? '  ✓ ' : '  ✗ ') + r.file);
console.log(failed ? `\n✗ ${failed} 个测试文件失败` : '\n✓ 全部测试文件通过');
process.exit(failed ? 1 : 0);

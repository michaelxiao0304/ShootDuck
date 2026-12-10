#!/usr/bin/env node
'use strict';

/**
 * 零依赖行覆盖率统计（基于 Node 内置 V8 覆盖率，不需要安装 c8 / istanbul）。
 *
 * 用法：
 *   NODE_V8_COVERAGE=/tmp/sd-cov node tools/test-all.js   # 先跑测试并产出原始覆盖率
 *   node tools/coverage.js [--dir=/tmp/sd-cov] [--check=70] [--json]
 *
 * 统计范围：game/src 目录下的 .js（不含 generated/tables.js 这类纯数据产物）
 *          + cloudfunctions/rank/index.js（不含 lib/ 同步副本，避免重复计数）
 *
 * 口径说明：只有被 V8 判定为"可执行"的行（出现在 coverage ranges 里的行）计入分母，
 * 空行与注释行不计；count > 0 记为已覆盖。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const opt = (name, def) => {
  const hit = args.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : def;
};
const COV_DIR = opt('dir', '/tmp/sd-cov');
const CHECK = Number(opt('check', 0));
const AS_JSON = args.includes('--json');

function listJs(dir, out) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) listJs(p, out);
    else if (name.endsWith('.js')) out.push(p);
  }
  return out;
}

function targetFiles() {
  const files = listJs(path.join(ROOT, 'game/src'), []).filter(
    (p) => !p.includes(path.join('src', 'generated'))
  );
  files.push(path.join(ROOT, 'cloudfunctions/rank/index.js'));
  return files;
}

function lineIndex(src) {
  const starts = [];
  let acc = 0;
  for (const line of src.split('\n')) {
    starts.push(acc);
    acc += line.length + 1;
  }
  return starts;
}

function offsetToLine(starts, off) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** 合并多次运行的覆盖率：同一行取最大 count */
function collect() {
  const map = new Map(); // absPath -> { counts: Map(line -> count), covered: Set(line) }
  if (!fs.existsSync(COV_DIR)) {
    console.error('✗ 未找到覆盖率目录：' + COV_DIR + '（请先带 NODE_V8_COVERAGE 跑测试）');
    process.exit(1);
  }
  const files = fs.readdirSync(COV_DIR).filter((f) => f.endsWith('.json'));
  for (const f of files) {
    let json;
    try {
      json = JSON.parse(fs.readFileSync(path.join(COV_DIR, f), 'utf8'));
    } catch (e) {
      continue;
    }
    for (const res of json.result || []) {
      if (!res.url || !res.url.startsWith('file://')) continue;
      const abs = decodeURIComponent(res.url.slice('file://'.length));
      if (!fs.existsSync(abs)) continue;
      let entry = map.get(abs);
      if (!entry) {
        entry = { counts: new Map(), executable: new Set() };
        map.set(abs, entry);
      }
      const src = fs.readFileSync(abs, 'utf8');
      const starts = lineIndex(src);
      for (const fn of res.functions || []) {
        // V8 的 ranges 按"外层在前、内层在后"排列，依次覆盖即可得到每行最终 count
        for (const r of fn.ranges || []) {
          const end = Math.max(r.startOffset, r.endOffset - 1);
          const l0 = offsetToLine(starts, r.startOffset);
          const l1 = offsetToLine(starts, end);
          for (let l = l0; l <= l1; l++) {
            entry.executable.add(l);
            const prev = entry.counts.get(l) || 0;
            if (r.count > prev) entry.counts.set(l, r.count);
          }
        }
      }
    }
  }
  return map;
}

function main() {
  const map = collect();
  const rows = [];
  let totalLines = 0;
  let totalHit = 0;
  for (const abs of targetFiles()) {
    const entry = map.get(abs);
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    if (!entry) {
      rows.push({ file: rel, lines: 0, hit: 0, pct: null, note: '未加载' });
      continue;
    }
    const lines = entry.executable.size;
    let hit = 0;
    for (const l of entry.executable) if ((entry.counts.get(l) || 0) > 0) hit++;
    rows.push({ file: rel, lines, hit, pct: lines ? (hit / lines) * 100 : null });
    totalLines += lines;
    totalHit += hit;
  }
  rows.sort((a, b) => (a.pct === null ? -1 : a.pct) - (b.pct === null ? -1 : b.pct));
  const totalPct = totalLines ? (totalHit / totalLines) * 100 : 0;

  if (AS_JSON) {
    console.log(JSON.stringify({ rows, total: { lines: totalLines, hit: totalHit, pct: totalPct } }, null, 2));
  } else {
    console.log('\n行覆盖率（仅统计可执行行）\n');
    console.log('文件'.padEnd(42) + '已覆盖/可执行'.padStart(16) + '覆盖率');
    console.log('-'.repeat(72));
    for (const r of rows) {
      const left = r.file.padEnd(42);
      const mid = (r.note ? r.note : r.hit + '/' + r.lines).padStart(16);
      const right = r.pct === null ? '—' : r.pct.toFixed(1) + '%';
      console.log(left + mid + right.padStart(10));
    }
    console.log('-'.repeat(72));
    console.log('合计'.padEnd(42) + (totalHit + '/' + totalLines).padStart(16) + totalPct.toFixed(1).padStart(9) + '%');
  }

  if (CHECK > 0 && totalPct < CHECK) {
    console.error(`\n✗ 覆盖率 ${totalPct.toFixed(1)}% 低于要求 ${CHECK}%`);
    process.exit(1);
  }
}

main();

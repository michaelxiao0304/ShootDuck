'use strict';

/**
 * 可设种子的确定性随机数（mulberry32）。
 * 只使用整数运算与 Math.imul，不依赖 Math.sin/cos 等跨引擎可能有差异的函数，
 * 保证「客户端跑一遍、云函数重放一遍」得到完全相同的结果（防作弊的基础）。
 */
function createRng(seed) {
  var a = (seed >>> 0) || 1;

  function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    var t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  function int(n) {
    return Math.floor(next() * n);
  }

  function range(min, max) {
    return min + next() * (max - min);
  }

  function pick(arr) {
    return arr[int(arr.length)];
  }

  return { next: next, int: int, range: range, pick: pick };
}

module.exports = { createRng: createRng };

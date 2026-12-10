'use strict';

/**
 * 固定步长主循环。
 * - 逻辑按 stepHz 固定推进（本作 60Hz），渲染每帧一次；
 * - delta 超过 maxDeltaMs 时钳制，避免切后台回来"追帧爆炸"；
 * - 单帧最多补 maxSteps 步，超出则丢弃积压。
 */
function createLoop(opts) {
  var stepMs = 1000 / opts.stepHz;
  var maxSteps = opts.maxStepsPerFrame || 8;
  var last = 0;
  var hasLast = false;
  var acc = 0;
  var running = false;
  var handle = 0;

  function frame(now) {
    if (!running) return;
    handle = opts.requestFrame(frame);

    // 用 hasLast 而不是 `if (!last)`：时间戳可能恰好为 0（首帧），
    // 否则会连续两帧都被当成"第一帧"而丢掉一帧时间差。
    var delta = 0;
    if (hasLast) {
      delta = now - last;
      if (delta < 0) delta = 0;
      if (delta > opts.maxDeltaMs) delta = opts.maxDeltaMs;
    }
    last = now;
    hasLast = true;

    acc += delta;
    var steps = 0;
    while (acc >= stepMs && steps < maxSteps) {
      opts.update();
      acc -= stepMs;
      steps++;
    }
    if (steps === maxSteps) acc = 0;
    opts.render();
  }

  return {
    start: function () {
      if (running) return;
      running = true;
      hasLast = false;
      acc = 0;
      handle = opts.requestFrame(frame);
    },
    stop: function () {
      running = false;
      opts.cancelFrame(handle);
    },
    /** 切后台回来时调用：丢弃时间差，避免一次补很多帧 */
    reset: function () {
      hasLast = false;
      acc = 0;
    }
  };
}

module.exports = { createLoop: createLoop };

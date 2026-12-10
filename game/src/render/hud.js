'use strict';

var font = require('./font.js');

/**
 * HUD：ROUND / SHOT（子弹）/ HIT（10 格 + 及格线）/ SCORE。
 * 信息项与原作一致（功能性信息），具体美术为原创排版。
 */
function createHud(tables) {
  var C = tables.ui.colors;
  var H = tables.ui.hud;
  var core = tables.global.core;

  function draw(ctx, st) {
    ctx.fillStyle = C.hudBg;
    ctx.fillRect(0, H.panelY, core.w, core.h - H.panelY);

    var y1 = H.panelY + 5;
    var y2 = H.panelY + 21;

    font.draw(ctx, 'ROUND', H.marginX, y1, C.hudLabel);
    font.draw(ctx, String(st.round), H.marginX + 32, y1, C.hudText);

    font.draw(ctx, 'SHOT', 78, y1, C.hudLabel);
    for (var i = 0; i < st.shotsPerGroup; i++) {
      ctx.fillStyle = i < st.shotsLeft ? C.bullet : C.bulletEmpty;
      ctx.fillRect(104 + i * (H.bulletSize + H.bulletGap), y1 + 1, H.bulletSize, H.bulletSize + 2);
    }

    font.draw(ctx, 'SCORE', 168, y1, C.hudLabel);
    var s = String(st.score);
    font.draw(ctx, s, core.w - H.marginX - font.measure(s), y1, C.hudText);

    font.draw(ctx, 'HIT', H.marginX, y2, C.hudLabel);
    var step = H.hitCellW + H.hitCellGap;
    for (var j = 0; j < st.targetsPerRound; j++) {
      ctx.fillStyle = j < st.hits ? C.hitMark : C.hitEmpty;
      ctx.fillRect(H.hitStartX + j * step, y2, H.hitCellW, H.hitCellH);
    }
    // 及格线：画在第 passLine 格之后
    ctx.fillStyle = C.hudPass;
    ctx.fillRect(Math.round(H.hitStartX + st.passLine * step - H.hitCellGap / 2), y2 - 2, 1, H.hitCellH + 4);

    font.draw(ctx, st.hits + '/' + st.targetsPerRound, H.hitStartX + st.targetsPerRound * step + 4, y2, C.hudText);
  }

  return { draw: draw };
}

module.exports = { createHud: createHud };

'use strict';

/**
 * 8-bit 风格音频：全部实时合成（原创旋律与音效，不使用原作音乐/采样，也不需要音频文件）。
 * - 音效：WebAudio 振荡器 / 噪声，短促零延迟；
 * - BGM：按配置表的音符序列步进播放（原创旋律）；
 * - 首次触摸后解锁（iOS 自动播放限制）；切后台挂起、回前台恢复。
 * 音符与音量全部来自 config/audio.json，代码里没有具体数值。
 */
function createAudio(platform, tables, save) {
  var cfg = tables.audio;
  var vol = tables.global.audio;
  var ctx = null;
  var master = null;
  var muted = !!save.get(save.keys.mute);
  var unlocked = false;
  var bgmTimer = null;
  var bgmWasPlaying = false; // 挂起前 BGM 是否在播，回前台据此恢复
  var step = 0;

  function ensure() {
    if (ctx) return ctx;
    ctx = platform.createAudioContext();
    if (!ctx) return null;
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 1;
    master.connect(ctx.destination);
    return ctx;
  }

  function tone(wave, freq, when, dur, gain) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = wave === 'triangle' ? 'triangle' : wave === 'sine' ? 'sine' : 'square';
    o.frequency.value = freq;
    g.gain.setValueAtTime(gain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    o.connect(g);
    g.connect(master);
    o.start(when);
    o.stop(when + dur + 0.02);
  }

  /**
   * 犬吠：两声"汪—汪"。
   *
   * 声学特征（缺一就会变成"咚"或"哔"）：
   * - 频率中频起音后先微微上扬到峰值，再维持一段，最后才下滑收尾；
   * - 终点不低于 300Hz——手机小喇叭对更低频响应很弱，滑太低就成闷响；
   * - 包络必须有持续段：快起音 → 保持 → 尾部衰减。
   *   起音后立刻衰减是打击式包络，听感是"咚"而不是叫声。
   */
  function bark(when, d, gain) {
    for (var i = 0; i < d.start.length; i++) {
      var t = when + i * d.gap;
      var attackAt = t + d.attack;
      var slideAt = t + d.dur * d.slide;
      var holdAt = t + d.dur * d.hold;
      var endAt = t + d.dur;
      var o = ctx.createOscillator();
      var g = ctx.createGain();
      o.type = 'sawtooth';
      // 起音 → 上扬（"汪"的开口）→ 维持 → 下滑收尾
      o.frequency.setValueAtTime(d.start[i], t);
      o.frequency.exponentialRampToValueAtTime(d.peak[i], attackAt);
      o.frequency.setValueAtTime(d.peak[i], slideAt);
      o.frequency.exponentialRampToValueAtTime(d.end[i], endAt);
      // 快起音 → 保持中频主体（"汪"的持续段）→ 尾部才衰减
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(gain, attackAt);
      g.gain.setValueAtTime(gain, holdAt);
      g.gain.exponentialRampToValueAtTime(0.0001, endAt);
      o.connect(g);
      g.connect(master);
      o.start(t);
      o.stop(endAt + 0.02);
    }
  }

  function noise(when, dur, gain) {
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var g = ctx.createGain();
    g.gain.value = gain;
    src.connect(g);
    g.connect(master);
    src.start(when);
  }

  function play(name) {
    if (muted) return;
    var d = cfg.sfx[name];
    if (!d) return;
    if (!ensure()) return;
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume();
    var t0 = ctx.currentTime + 0.01;
    if (d.wave === 'bark') {
      bark(t0, d, d.vol * vol.sfxVolume);
      return;
    }
    if (d.wave === 'noise') {
      noise(t0, d.dur, d.vol * vol.sfxVolume);
      return;
    }
    for (var i = 0; i < d.notes.length; i++) {
      tone(d.wave, d.notes[i], t0 + i * d.noteDur, d.noteDur * 1.6, d.vol * vol.sfxVolume);
    }
  }

  function bgmTick() {
    // 挂起期间 currentTime 冻结：若定时器仍在跑，每个音符都会被排到同一时刻，
    // 恢复瞬间会一起炸响。suspend() 已清定时器，这里是第二道保险。
    if (!ctx || muted || ctx.state === 'suspended') return;
    var b = cfg.bgm;
    var n = b.pattern[step % b.pattern.length];
    step++;
    if (n === null || n === undefined) return;
    tone(b.wave, b.root * Math.pow(2, n / 12), ctx.currentTime + 0.01, b.stepSec * 0.9, b.vol * vol.bgmVolume);
  }

  function startBgm() {
    if (bgmTimer) return;
    bgmTimer = platform.setInterval(bgmTick, cfg.bgm.stepSec * 1000);
  }

  function stopBgm() {
    if (bgmTimer) {
      platform.clearInterval(bgmTimer);
      bgmTimer = null;
    }
    bgmWasPlaying = false; // 显式停止后，回前台不再自动恢复
  }

  return {
    play: play,
    startBgm: startBgm,
    stopBgm: stopBgm,

    /** 首次触摸时调用：创建/恢复 AudioContext */
    unlock: function () {
      if (unlocked) return;
      unlocked = true;
      if (ensure() && ctx.state === 'suspended' && ctx.resume) ctx.resume();
    },

    isMuted: function () {
      return muted;
    },
    setMuted: function (m) {
      muted = !!m;
      save.set(save.keys.mute, muted ? '1' : '0');
      if (master) master.gain.value = muted ? 0 : 1;
    },

    /** 切后台：停掉 BGM 定时器，记住是否要恢复 */
    suspend: function () {
      if (bgmTimer) {
        platform.clearInterval(bgmTimer);
        bgmTimer = null;
        bgmWasPlaying = true;
      }
      if (ctx && ctx.suspend) ctx.suspend();
    },
    /** 回前台：恢复上下文；只有挂起前在播的 BGM 才自动恢复 */
    resume: function () {
      if (ctx && ctx.resume) ctx.resume();
      if (bgmWasPlaying && !bgmTimer) {
        bgmWasPlaying = false;
        startBgm();
      }
    }
  };
}

module.exports = { createAudio: createAudio };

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
    if (d.wave === 'noise') {
      noise(t0, d.dur, d.vol * vol.sfxVolume);
      return;
    }
    for (var i = 0; i < d.notes.length; i++) {
      tone(d.wave, d.notes[i], t0 + i * d.noteDur, d.noteDur * 1.6, d.vol * vol.sfxVolume);
    }
  }

  function bgmTick() {
    if (!ctx || muted) return;
    var b = cfg.bgm;
    var n = b.pattern[step % b.pattern.length];
    step++;
    if (n === null || n === undefined) return;
    tone(b.wave, b.root * Math.pow(2, n / 12), ctx.currentTime + 0.01, b.stepSec * 0.9, b.vol * vol.bgmVolume);
  }

  return {
    play: play,

    startBgm: function () {
      if (bgmTimer) return;
      bgmTimer = platform.setInterval(bgmTick, cfg.bgm.stepSec * 1000);
    },
    stopBgm: function () {
      if (!bgmTimer) return;
      platform.clearInterval(bgmTimer);
      bgmTimer = null;
    },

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

    suspend: function () {
      if (ctx && ctx.suspend) ctx.suspend();
    },
    resume: function () {
      if (ctx && ctx.resume) ctx.resume();
    }
  };
}

module.exports = { createAudio: createAudio };

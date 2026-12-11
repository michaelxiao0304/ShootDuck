'use strict';

/**
 * 测试用假对象（零依赖）：
 * - makeCtx / makeCanvas：记录绘制调用的 2D 上下文与画布
 * - makeAudioContext：记录节点创建与 start/stop 的 WebAudio 假实现
 * - makePlatform：渲染层 / 场景层测试用的假平台适配器
 * - makeDom：web.js 需要的最小 window / document / navigator
 */

function makeCtx() {
  const ctx = {
    // 记录
    rects: [],
    texts: [],
    images: [],
    transforms: [],
    paths: [],
    fills: 0,
    strokes: 0,
    fillColors: [],
    strokeColors: [],
    clips: 0,
    clears: 0,
    saves: 0,
    restores: 0,
    // 状态
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    imageSmoothingEnabled: true,
    globalAlpha: 1,
    // 简易变换：只累积 translate（setTransform 会清零），让精灵烘焙的坐标与真实 canvas 一致
    _tx: 0,
    _ty: 0,

    fillRect(x, y, w, h) {
      this.rects.push({ x: x + this._tx, y: y + this._ty, w, h, color: this.fillStyle });
    },
    clearRect(x, y, w, h) {
      this.clears++;
      this.rects.push({ x: x + this._tx, y: y + this._ty, w, h, color: null, clear: true });
    },
    drawImage(img, x, y, w, h) {
      this.images.push({ img, x: x + this._tx, y: y + this._ty, w, h });
    },
    fillText(text, x, y, maxWidth) {
      this.texts.push({ text, x: x + this._tx, y: y + this._ty, maxWidth, color: this.fillStyle, font: this.font, align: this.textAlign });
    },
    measureText(text) {
      return { width: String(text).length * 8 };
    },
    setTransform(a, b, c, d, e, f) {
      this.transforms.push({ a, b, c, d, e, f });
      this._tx = 0;
      this._ty = 0;
    },
    translate(x, y) {
      this.transforms.push({ translate: true, x, y });
      this._tx += x;
      this._ty += y;
    },
    save() {
      this.saves++;
    },
    restore() {
      this.restores++;
    },
    beginPath() {
      this.paths.push({ op: 'begin' });
    },
    closePath() {
      this.paths.push({ op: 'close' });
    },
    moveTo(x, y) {
      this.paths.push({ op: 'moveTo', x: x + this._tx, y: y + this._ty });
    },
    lineTo(x, y) {
      this.paths.push({ op: 'lineTo', x: x + this._tx, y: y + this._ty });
    },
    arcTo(x1, y1, x2, y2, r) {
      this.paths.push({ op: 'arcTo', x1: x1 + this._tx, y1: y1 + this._ty, x2: x2 + this._tx, y2: y2 + this._ty, r });
    },
    arc(x, y, r, a0, a1) {
      this.paths.push({ op: 'arc', x: x + this._tx, y: y + this._ty, r, a0, a1 });
    },
    rect(x, y, w, h) {
      this.paths.push({ op: 'rect', x: x + this._tx, y: y + this._ty, w, h });
    },
    clip() {
      this.clips++;
    },
    fill() {
      this.fills++;
      this.fillColors.push(this.fillStyle);
    },
    stroke() {
      this.strokes++;
      this.strokeColors.push(this.strokeStyle);
    }
  };
  return ctx;
}

function makeCanvas(w, h) {
  const ctx = makeCtx();
  return {
    width: w || 0,
    height: h || 0,
    _ctx: ctx,
    getContext() {
      return ctx;
    }
  };
}

function makeAudioContext() {
  const log = { oscillators: [], gains: [], buffers: [], sources: [], resumed: 0, suspended: 0 };
  const ctx = {
    state: 'running',
    currentTime: 0,
    sampleRate: 8000,
    destination: { tag: 'destination' },
    _log: log,
    createGain() {
      const g = {
        gain: {
          value: 1,
          _events: [],
          setValueAtTime(v, t) {
            this._v = v;
            this._t = t;
            this._events.push(['set', v, t]);
          },
          exponentialRampToValueAtTime(v, t) {
            this._ramp = v;
            this._rampT = t;
            this._events.push(['ramp', v, t]);
          }
        },
        connect(node) {
          this._to = node;
        }
      };
      log.gains.push(g);
      return g;
    },
    createOscillator() {
      const o = {
        type: 'square',
        frequency: {
          value: 0,
          _events: [],
          setValueAtTime(v, t) {
            this.value = v;
            this._set = v;
            this._events.push(['set', v, t]);
          },
          exponentialRampToValueAtTime(v, t) {
            this.value = v;
            this._ramp = v;
            this._events.push(['ramp', v, t]);
          }
        },
        connect(node) {
          this._to = node;
        },
        start(t) {
          this._start = t;
        },
        stop(t) {
          this._stop = t;
        }
      };
      log.oscillators.push(o);
      return o;
    },
    createBuffer(ch, len, sr) {
      const data = new Float32Array(len);
      const buf = { length: len, sampleRate: sr, getChannelData: () => data };
      log.buffers.push(buf);
      return buf;
    },
    createBufferSource() {
      const s = {
        buffer: null,
        connect(node) {
          this._to = node;
        },
        start(t) {
          this._start = t;
        }
      };
      log.sources.push(s);
      return s;
    },
    resume() {
      log.resumed++;
      this.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      log.suspended++;
      this.state = 'suspended';
      return Promise.resolve();
    }
  };
  return ctx;
}

/** 假平台适配器：接口与 src/platform/*.js 保持一致 */
function makePlatform(over) {
  const store = {};
  const timers = { next: 1, timeouts: {}, intervals: {} };
  const audioCtx = makeAudioContext();
  const p = {
    name: 'test',
    _store: store,
    _timers: timers,
    _audio: audioCtx,
    _vibrates: 0,
    _info: {
      windowWidth: 844,
      windowHeight: 390,
      pixelRatio: 3,
      safeArea: { left: 0, top: 0, right: 844, bottom: 390, width: 844, height: 390 }
    },
    _capsule: null,
    _frames: [],
    _resizeCbs: [],
    _showCbs: [],
    _hideCbs: [],
    _touch: {},

    getCanvas: () => makeCanvas(2532, 1170),
    createOffscreenCanvas: (w, h) => makeCanvas(w, h),
    requestFrame: (cb) => {
      p._frames.push(cb);
      return p._frames.length;
    },
    cancelFrame: () => {},
    now: () => p._now || 1000,
    setTimeout: (fn, ms) => {
      const id = timers.next++;
      timers.timeouts[id] = fn;
      return id;
    },
    clearTimeout: (id) => {
      delete timers.timeouts[id];
    },
    setInterval: (fn, ms) => {
      const id = timers.next++;
      timers.intervals[id] = { fn, ms };
      return id;
    },
    clearInterval: (id) => {
      delete timers.intervals[id];
    },
    getWindowInfo: () => p._info,
    getMenuButtonRect: () => p._capsule,
    getDevicePlatform: () => 'test',
    onTouchStart: (cb) => {
      p._touch.start = cb;
    },
    onTouchMove: (cb) => {
      p._touch.move = cb;
    },
    onTouchEnd: (cb) => {
      p._touch.end = cb;
    },
    onWindowResize: (cb) => {
      p._resizeCbs.push(cb);
    },
    onShow: (cb) => {
      p._showCbs.push(cb);
    },
    onHide: (cb) => {
      p._hideCbs.push(cb);
    },
    vibrateShort: () => {
      p._vibrates++;
    },
    getStorageSync: (k) => (k in store ? store[k] : null),
    setStorageSync: (k, v) => {
      store[k] = String(v);
    },
    createAudioContext: () => audioCtx,
    initCloud: () => true,
    callFunction: () => Promise.resolve({ ok: true }),
    getOpenData: () => null,
    authorize: () => Promise.resolve(true),
    share: () => {},
    showShareMenu: () => {},
    getLaunchOptions: () => ({ query: {} }),
    keepScreenOn: () => {}
  };
  return Object.assign(p, over || {});
}

/** web.js 需要的最小 DOM（必须在 require web.js 之前装到 global 上） */
function makeDom(over) {
  const listeners = { window: {}, document: {} };
  const winListeners = listeners.window;
  const docListeners = listeners.document;

  function makeEl(tag) {
    const ls = {};
    const el = {
      tagName: String(tag).toUpperCase(),
      id: '',
      width: 0,
      height: 0,
      style: { cssText: '' },
      children: [],
      _listeners: ls,
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      removeChild(c) {
        const i = this.children.indexOf(c);
        if (i >= 0) this.children.splice(i, 1);
        return c;
      },
      addEventListener(type, fn) {
        (ls[type] = ls[type] || []).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = ls[type] || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      },
      dispatch(type, ev) {
        (ls[type] || []).forEach((fn) => fn(ev || {}));
      },
      getContext() {
        return makeCtx();
      }
    };
    return el;
  }

  const body = makeEl('body');
  const document = {
    hidden: false,
    body,
    createElement: (tag) => makeEl(tag),
    getElementById: (id) => body.children.find((c) => c.id === id) || null,
    addEventListener(type, fn) {
      (docListeners[type] = docListeners[type] || []).push(fn);
    },
    dispatch(type) {
      (docListeners[type] || []).forEach((fn) => fn({}));
    }
  };

  const storage = {
    data: {},
    getItem(k) {
      return k in this.data ? this.data[k] : null;
    },
    setItem(k, v) {
      this.data[k] = String(v);
    }
  };

  const win = {
    innerWidth: 844,
    innerHeight: 390,
    devicePixelRatio: 3,
    location: { search: '' },
    localStorage: storage,
    _frame: null,
    requestAnimationFrame(cb) {
      this._frame = cb;
      return 7;
    },
    cancelAnimationFrame() {
      this._frame = null;
    },
    setTimeout: (fn) => 11,
    clearTimeout: () => {},
    setInterval: (fn) => 12,
    clearInterval: () => {},
    getComputedStyle: () => ({ paddingLeft: '0px', paddingRight: '0px', paddingTop: '0px', paddingBottom: '0px' }),
    addEventListener(type, fn) {
      (winListeners[type] = winListeners[type] || []).push(fn);
    },
    dispatch(type) {
      (winListeners[type] || []).forEach((fn) => fn({}));
    }
  };

  const navigator = { vibrate: null };
  return { window: win, document, navigator, body, storage };
}

module.exports = {
  makeCtx,
  makeCanvas,
  makeAudioContext,
  makePlatform,
  makeDom
};

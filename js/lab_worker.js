// 진화 연구소 웹 워커 (t355u): 게임 스크립트(화면 전용 제외)를 불러와 LAB.run 을 돌림.
// DOM 가짜 객체는 tools/headless.js 와 같음 → 메인 스레드·Node 와 같은 시드면 같은 결과.
let ctl = { pause: false }, busy = false;
function setup() {
  const noop = new Proxy(function () {}, { get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'canvas' ? fakeCanvas() : k === 'measureText' ? () => ({ width: 0 }) : k === 'getImageData' || k === 'createImageData' ? (x, y, w, h) => ({ data: new Uint8ClampedArray(Math.max(4, (w | 0) * (h | 0) * 4)), width: w, height: h }) : noop, apply: () => noop, set: () => true });
  const fakeCanvas = () => ({ width: 0, height: 0, style: {}, getContext: () => noop, toDataURL: () => '', addEventListener() {} });
  const el = () => Object.assign(fakeCanvas(), { classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, setAttribute() {}, querySelector: () => null, querySelectorAll: () => [] });
  self.window = self; self.globalThis = self;
  self.document = { createElement: el, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], body: el(), head: el(), addEventListener() {} };
  self.Image = class { constructor() { this.width = 16; this.height = 16; } set src(v) { this._s = v; if (this.onload) setTimeout(() => this.onload(), 0); } get src() { return this._s; } };
  self.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  self.Audio = class { play() { return Promise.resolve(); } };
  self.requestAnimationFrame = () => 0; self.setInterval = () => 0;
  try { Object.defineProperty(self, 'performance', { value: { now: () => 0 }, configurable: true }); } catch (e) {}
}
self.onmessage = async e => {
  const m = e.data;
  if (m.type === 'init') {
    try { setup(); importScripts(...m.scripts); if (!self.LAB) throw new Error('LAB 없음'); postMessage({ type: 'ready' }); }
    catch (err) { postMessage({ type: 'fail', error: String((err && err.message) || err) }); }
  } else if (m.type === 'run') {
    if (busy) return; busy = true; ctl = { pause: false };
    try { await self.LAB.run(m.state, m.until, ev => postMessage(ev), ctl); } catch (err) { postMessage({ type: 'fail', error: String((err && err.message) || err) }); }
    busy = false;
  } else if (m.type === 'pause') ctl.pause = true;
};

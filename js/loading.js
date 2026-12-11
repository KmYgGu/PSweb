/* 시작 로딩화면 (index.html #loading, css/style.css "시작 로딩화면")
 * - 모바일에서 캐릭터 그림이 다 받아지기 전에 게임이 시작되면 기본(절차적) 스프라이트로 보이던 문제를 막기 위해, 처음 열 때
 *   모든 캐릭터·몬스터 그림(Sprites.preload / DuelSprites.preload 가 쓰는 바로 그 Image)을 받고 나서 첫 화면으로 넘어감.
 * - 진행률 = (받기 끝난 그림 수) / (전체 그림 수). 실패는 각 preload 가 한 번 재시도하고, 그래도 안 되면 건너뜀 (그 캐릭터만 절차적 스프라이트).
 * - 최소 표시 0.7초(캐시로 바로 끝나도 깜빡이지 않게), 최대 20초(넘으면 그대로 진입 — 받던 그림은 뒤에서 계속 받음).
 * - 연출: 받아진 영웅 스프라이트가 진행바 끝에서 하나씩 튀어나와 달림. 끝나면 계단식(픽셀) 페이드아웃.
 * 전역 Loading: add(n) 총 개수 추가, tick(info) 하나 끝남, finish() 전부 끝남. 게임 로직·난수와 무관. */
const Loading = (() => {
  const MIN_MS = 700, MAX_MS = 20000, OUT_MS = 560, POP_GAP = 95, BAR_W = 288, LEAD_H = 44;
  const TIPS = ['캐릭터 둘을 골라 자동 전투를 시작해요', '전투는 0.5배속부터 4배속까지 볼 수 있어요', '직접 플레이로 캐릭터를 조종해 볼 수 있어요', '멋진 장면은 리플레이로 저장할 수 있어요', '스테이지마다 다른 규칙이 숨어 있어요'];
  const TITLE = '픽셀 오토 배틀';
  const t0 = performance.now(), $ = s => document.querySelector('#loading ' + s);
  let timedOut = false, el = null, total = 0, done = 0, shown = 0, finished = false, closed = false, raf = 0, tipI = 0, tipT = 0, popT = 0, lead = null, leadX = 0;
  const queue = [], seenHero = new Set();
  function setup() {
    el = document.getElementById('loading'); if (!el) return;
    const t = $('.ldTitle'); if (t) t.innerHTML = [...TITLE].map((c, i) => c === ' ' ? '<i class="sp"></i>' : `<span style="animation-delay:${(i * 0.09).toFixed(2)}s">${c}</span>`).join('');
    const st = $('.ldStars'); if (st) { let h = ''; for (let i = 0; i < 26; i++) h += `<i style="left:${(i * 53 + 17) % 100}%;top:${(i * 37 + (i * i) % 29) % 100}%;animation-delay:${((i * 0.37) % 2).toFixed(2)}s"></i>`; st.innerHTML = h; }
    nextTip(); tipT = setInterval(nextTip, 1700);
    raf = requestAnimationFrame(frame);
    setTimeout(() => { if (!closed) { finished = true; timedOut = true; } }, Math.max(0, MAX_MS - (performance.now() - t0)));
  }
  function nextTip() { const e = $('.ldTip'); if (!e) return; e.classList.remove('in'); void e.offsetWidth; e.textContent = TIPS[tipI++ % TIPS.length]; e.classList.add('in'); }
  const px = n => Math.round(n * 2) / 2;
  // 영웅 스프라이트 첫 프레임을 작은 캔버스로
  function heroCanvas(info) {
    const img = info.img, cfg = info.def && info.def.sprite, fw = (cfg && typeof cfg === 'object' && cfg.frameW) || img.naturalWidth, fh = (cfg && typeof cfg === 'object' && cfg.frameH) || img.naturalHeight;
    if (!fw || !fh) return null;
    const c = document.createElement('canvas'); c.width = fw; c.height = fh; c.className = 'ldHero';
    c.style.height = LEAD_H + 'px'; c.style.width = Math.min(60, Math.round(fw * LEAD_H / fh)) + 'px';
    try { const x = c.getContext('2d'); x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, fw, fh, 0, 0, fw, fh); } catch (e) { return null; }
    return c;
  }
  function placeLead() { if (lead) lead.style.transform = `translateX(${px(leadX)}px)`; }
  function popNext() {
    const lane = $('.ldLane'), host = $('.ldLead'); if (!lane || !host || !queue.length || closed) return;
    const c = heroCanvas(queue.shift()); if (!c) return;
    if (lead) { // 지금 선두는 앞으로 통통 튀며 달려 사라짐
      const old = lead, cv = old.querySelector('canvas'), o = document.createElement('div'), run = document.createElement('div'), hop = document.createElement('div');
      o.className = 'ldRun'; o.style.transform = old.style.transform; run.className = 'ldRunIn'; hop.className = 'ldRunHop';
      if (cv) hop.appendChild(cv); run.appendChild(hop); o.appendChild(run); host.appendChild(o); setTimeout(() => o.remove(), 1300); old.remove();
    }
    lead = document.createElement('div'); lead.className = 'ldLeadBox'; const w = document.createElement('div'); w.className = 'ldPop'; w.appendChild(c); lead.appendChild(w); host.appendChild(lead); placeLead();
  }
  function frame(now) {
    if (closed) return;
    const el_ = now - t0, real = finished ? 1 : total ? done / total : 0;
    const target = Math.min(real, el_ / MIN_MS); // 최소 표시 시간 동안 천천히 차오름
    if (target > shown) shown = Math.min(target, shown + Math.max((target - shown) * 0.22, 0.004));
    const pct = Math.min(100, Math.floor(shown * 100));
    const f = $('.ldFill'), n = $('.ldNum'), cnt = $('.ldCnt');
    if (f) f.style.width = (shown * 100).toFixed(1) + '%';
    if (n) n.textContent = pct + '%';
    if (cnt) cnt.textContent = total ? `${Math.min(done, total)} / ${total}` : '';
    leadX = shown * BAR_W - 14; placeLead();
    if (queue.length && now - popT > POP_GAP) { popT = now; popNext(); }
    if (finished && shown >= 0.9995) { close(); return; }
    raf = requestAnimationFrame(frame);
  }
  function close() {
    if (closed) return; closed = true; clearInterval(tipT);
    const n = $('.ldNum'); if (n) n.textContent = '100%'; const f = $('.ldFill'); if (f) f.style.width = '100%';
    const tip = $('.ldTip'); if (tip) tip.textContent = timedOut ? '일부 그림은 계속 받는 중이에요…' : '준비 완료!';
    el.classList.add('ready');
    setTimeout(() => { el.classList.add('out'); setTimeout(() => { el.classList.add('gone'); el.innerHTML = ''; }, OUT_MS); }, 260);
  }
  return {
    add(n) { total += n | 0; },
    tick(info) { done++; if (info && info.hero && info.img && !seenHero.has(info.def)) { seenHero.add(info.def); if (queue.length < 8) queue.push(info); } },
    finish() { finished = true; },
    get open() { return !closed; },
    _start() { setup(); },
  };
})();
Loading._start(); // 스크립트는 body 끝에 있어 #loading 은 이미 있음

// ===== 진화 연구소 화면 (t355u, DOM 전용; 코어는 js/lab_core.js, AI 점수는 js/aimode.js) =====
// 흐름: 홈 → 캐릭터 선택 → 포인트 분배 → 진화 실행 → 결과(저장·한 판) / 내 저장 목록. 터치 버튼은 높이 44px 이상.
(function () {
  if (typeof document === 'undefined' || !window.LAB) return;
  const $ = s => document.querySelector(s), G = AIMODE.GENE, IT = G.ITEMS, LS_SAVES = 'psLabGenes', LS_RUN = 'psLabRun';
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const sgn = v => (v > 0 ? '+' : '') + v; // 기본 AI 대비 점수 표시
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chr = id => CHARACTERS.find(c => c.id === id);
  const css = document.createElement('style'); css.textContent = `
#lab{position:absolute;inset:0;z-index:30;background:#161824;display:flex;flex-direction:column;color:#c9cee0;font-size:13px;overflow:hidden}
#lab.hidden{display:none}
#lab .hd{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #2a2f44;min-height:52px}
#lab .hd .tt{flex:1;min-width:0;font-size:15px;font-weight:bold;color:#e2ccff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lab .bd{flex:1 1 0;min-height:0;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
#lab .mid{flex:1 1 0;min-height:0;position:relative;display:flex;flex-direction:column}
#lab .mid .bd{flex:1 1 0;padding:8px 10px;gap:6px}
#lab .moreHint{position:absolute;left:0;right:0;bottom:0;height:36px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:5px;font-size:11px;color:#d8d6ee;background:linear-gradient(transparent,#161824 55%);pointer-events:none;z-index:2}
#lab .moreHint.off{display:none}
#lab .ft{flex:none;display:flex;gap:8px;padding:8px 10px;border-top:1px solid #2a2f44;background:#1b1e2d}
#lab button,#lab select,#lab input{font-family:inherit}
#lab .lb{min-height:44px;min-width:44px;padding:0 12px;border-radius:8px;border:0;background:#2e3346;color:#d6daea;font-size:14px;box-shadow:0 2px 0 #14151f;cursor:pointer}
#lab .lb:disabled{opacity:.35;cursor:default}
#lab .lb.go{background:#7a52d0;color:#fff;font-weight:bold}
#lab .lb.ok{background:#3bbf7a;color:#08200f;font-weight:bold}
#lab .lb.bad{background:#7a3030;color:#ffd6d6}
#lab .lb.big{min-height:56px;font-size:16px}
#lab .ft .lb{flex:1 1 0;min-width:0}
#lab .card2{background:#1f2335;border:1px solid #2f3550;border-radius:8px;padding:9px 10px}
#lab .muted{color:#8a90a8;font-size:12px;line-height:1.4}
#lab .gr{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
#lab .gr .ch{background:#262a3c;border:2px solid #34394f;border-radius:6px;padding:5px 0 4px;text-align:center;min-height:62px;cursor:pointer}
#lab .gr .ch img{width:40px;height:40px;display:block;margin:0 auto 2px;border-radius:4px}
#lab .gr .ch .n{font-size:11px}
#lab .row{display:flex;align-items:center;gap:6px}
#lab .it{display:flex;align-items:center;gap:6px;background:#1f2335;border:1px solid #2f3550;border-radius:8px;padding:2px 6px}
#lab .it .nm{flex:1;min-width:0}
#lab .it .nm b{display:block;font-size:12px;color:#e8ebf7;line-height:1.25}
#lab .it .nm span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;white-space:normal;overflow:hidden;text-overflow:ellipsis;word-break:keep-all;overflow-wrap:break-word;font-size:10px;line-height:1.25;color:#8a90a8}
#lab .it .v{width:28px;text-align:center;font-size:16px;font-weight:bold;color:#ffe27a;flex:none}
#lab .it .v.d{color:#9fd2ff}
#lab .bar{height:3px;border-radius:3px;background:#2b3048;margin-top:2px;overflow:hidden}
#lab .bar i{display:block;height:100%;background:#8f6be0}
#lab .pm{width:44px;height:44px;min-width:44px;min-height:44px;font-size:22px;padding:0;flex:none}
#lab .sum{flex:none;font-size:15px;font-weight:bold;text-align:center;padding:6px;border-radius:8px;background:#232840}
#lab .sum.ok{color:#7cf0b0}#lab .sum.no{color:#ffb070}
#lab canvas{width:100%;height:auto;background:#12141f;border:1px solid #2f3550;border-radius:6px;display:block}
#lab .pbar{height:12px;border-radius:6px;background:#2b3048;overflow:hidden}
#lab .pbar i{display:block;height:100%;background:linear-gradient(90deg,#7a52d0,#b48cff);width:0}
#lab input[type=text],#lab select{height:44px;font-size:14px;background:#262a3c;color:#e0e4f0;border:1px solid #3a4058;border-radius:6px;padding:0 8px;width:100%;box-sizing:border-box}
#lab .tag{display:inline-block;font-size:10px;padding:1px 5px;border-radius:4px;background:#8a5a2a;color:#ffe6c0;margin-left:4px}
#lab .li{display:flex;gap:8px;align-items:center;cursor:pointer;min-height:56px}
#lab .li img{width:44px;height:44px;border-radius:6px}
#lab .li .tx{flex:1;min-width:0}
#lab .li .tx b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lab .msg{color:#ffe08a;font-size:12px;min-height:16px}
#lab .hint{flex:0 0 auto;flex-shrink:0;align-self:stretch;display:block;height:auto;min-height:min-content;max-height:none;color:#a8b0c8;font-size:12px;line-height:1.5;background:#1a1e2e;border:1px dashed #3a4058;border-radius:8px;padding:9px 10px;word-break:keep-all;overflow-wrap:break-word;overflow:visible;box-sizing:content-box}
#lab .lb.hb{min-height:46px;font-size:15px}
#lab .hm{display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto 1fr;gap:8px}
#lab .hmL{grid-row:1/3;display:flex;flex-direction:column;align-items:center;background:#1a1e2e;border:1px solid #2f3550;border-radius:8px;padding:6px 4px 6px;min-width:0}
#lab .hmL canvas{width:100%;height:auto;display:block}
#lab .hmN{font-size:12px;color:#c9cee0;margin-top:2px;text-align:center}
#lab .hmW{min-width:0;padding:7px 8px;display:flex;flex-direction:column;justify-content:center;overflow:visible}
#lab .hmW b{font-size:20px;color:#ffe27a;line-height:1.2;flex:none}
#lab .hmW .muted{font-size:11px;line-height:1.35;word-break:keep-all;overflow-wrap:break-word;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
#lab .hmX{min-width:0;padding:4px}
#lab .hmX canvas{width:100%;height:auto;display:block}
#labTut{position:absolute;inset:0;z-index:40;pointer-events:auto;background:transparent}
#labTut.hidden{display:none}
#labTut .labTutDim{position:absolute;inset:0;background:rgba(8,10,18,.72);pointer-events:none;z-index:0}
#labTut .labTutDim.hidden{display:none}
#labTut .labTutHole{position:absolute;box-sizing:border-box;border:3px solid #ffd75e;border-radius:12px;box-shadow:0 0 0 9999px rgba(8,10,18,.72);pointer-events:none;z-index:1}
#labTut .labTutHole.hidden{display:none}
#labTut .labTutCard{position:absolute;z-index:2;left:8px;width:calc(100% - 16px);max-width:344px;display:flex;flex-direction:column;overflow:hidden;background:#262a3c;border:3px solid #ffd75e;border-radius:12px;padding:10px 12px 8px;box-shadow:0 8px 30px rgba(0,0,0,.5);box-sizing:border-box}
#labTut .labTutCard.flip{animation:labTutIn .2s ease-out}
@keyframes labTutIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
#labTut .tutTop{font-size:11px;color:#9aa3c0;margin-bottom:4px;text-align:center;flex:none;line-height:1.35}
#labTut h3{margin:4px 0 6px;font-size:16px;color:#ffe27a;text-align:center;line-height:1.3;flex:none}
#labTut .tutMid{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch}
#labTut .tutBody{margin:0;font-size:13px;line-height:1.55;color:#dfe3f0;word-break:keep-all;overflow-wrap:break-word}
#labTut .tutBody b{color:#ffe27a}
#labTut .tutFig{margin:8px 0 0}
#labTut .tutFig img{width:100%;height:auto;max-height:280px;object-fit:contain;display:block;border-radius:8px;border:2px solid #14151f;background:#0e1018}
#labTut .tutDots{display:flex;justify-content:center;gap:5px;margin:8px 0 0;flex-wrap:wrap;flex:none}
#labTut .tutDots i{width:6px;height:6px;border-radius:50%;background:#4a5070}
#labTut .tutDots i.on{background:#ffd75e;width:16px;border-radius:3px}
#labTut .tutBar{position:absolute;z-index:5;left:8px;right:8px;height:44px;display:flex;gap:6px;pointer-events:auto}
#labTut .tutBar button{flex:1;height:44px;min-height:44px;min-width:44px;font-size:14px;border-radius:8px;border:0;font-family:inherit;cursor:pointer;box-shadow:0 2px 0 #14151f;padding:0 8px;touch-action:manipulation}
#labTut .tutPrev,#labTut .tutSkip{background:#2e3346;color:#d6daea}
#labTut .tutNext{background:#7a52d0;color:#fff;font-weight:bold}
`; document.head.appendChild(css);
  const P = document.createElement('div'); P.id = 'lab'; P.className = 'hidden'; $('#stage').appendChild(P);

  // ---------- 상태 ----------
  const GENS = [10, 50, 100, 300, 1000], LS_SPD = 'psLabSpd2'; // t370u: 세대당 판 수가 늘어 예전 속도 기록(psLabSpd)은 쓰지 않음
  let view = 'home', S = { char: null, p: G.defaults(), base: G.defaults(), gens: 100, opp: null, map: 'arena', name: '', author: load('psLabAuthor', ''), nick: load('psLabNick', ''), run: null, result: null, detail: null, srcId: null, msg: '' };
  let POOL = undefined, wMode = '', mainCtl = null, resumeOnShow = false, running = false, wantResult = false, lastUpd = 0, lastGraph = 0, lastSave = 0;
  const saves = () => load(LS_SAVES, []);
  const ver = () => window.APP_VERSION || '';
  const sum = p => IT.reduce((s, it) => s + p[it.id], 0);
  const fmtT = s => !isFinite(s) ? '' : s < 90 ? `약 ${Math.max(1, Math.round(s))}초` : s < 5400 ? `약 ${Math.round(s / 60)}분` : `약 ${(s / 3600).toFixed(1)}시간`;
  const spd = () => { const v = +load(LS_SPD, 0); return v > 0 ? v : 0; }; // 이 기기에서 지난번에 잰 세대당 초
  const nWorkers = () => Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) >> 1)); // 코어 절반, 최대 4개

  // ---------- 계산 실행: 웹 워커 여러 개 → 안 되면 메인 스레드에서 나눠 돌림 ----------
  function scriptList() {
    return [...document.scripts].map(s => s.src).filter(u => u && !/(^|\/)(main|escape_ui|escape_net|escape_config|sfxchar2?|lab_ui)\.js(\?|$)/.test(u));
  }
  function killPool() { if (POOL) POOL.forEach(w => { try { w.terminate(); } catch (e) {} }); POOL = null; wMode = '화면에서 나눠 계산'; }
  function ensurePool() {
    if (POOL !== undefined) return POOL && POOL.ready ? POOL.ready : Promise.resolve(POOL);
    if (typeof Worker === 'undefined') { POOL = null; wMode = '화면에서 나눠 계산'; return Promise.resolve(null); }
    const n = nWorkers(), list = [];
    POOL = list; // 준비 끝나면 list 에 채움
    list.ready = Promise.all(Array.from({ length: n }, () => new Promise(res => {
      let w; try { w = new Worker('js/lab_worker.js' + (ver() ? '?v=' + ver() : '')); } catch (e) { return res(null); }
      const t = setTimeout(() => { try { w.terminate(); } catch (e) {} res(null); }, 30000);
      w.onmessage = e => { if (e.data.type === 'ready') { clearTimeout(t); res(w); } else if (e.data.type === 'fail') { clearTimeout(t); try { w.terminate(); } catch (x) {} res(null); } };
      w.onerror = () => { clearTimeout(t); try { w.terminate(); } catch (x) {} res(null); };
      w.postMessage({ type: 'init', scripts: scriptList() });
    }))).then(ws => {
      const ok = ws.filter(Boolean); list.length = 0; ok.forEach(w => list.push(w));
      if (!ok.length) { POOL = null; wMode = '화면에서 나눠 계산'; return null; }
      wMode = `백그라운드 계산 (워커 ${ok.length}개)`; return list;
    });
    return list.ready;
  }
  // 개체들을 워커에 나눠 줌 (놀고 있는 워커에 다음 개체). 일시정지면 진행 중인 개체만 끝내고 null. 결과는 개체 번호 순서대로
  function mkEvaluator(ws) {
    return (char, ps, gen, env, ctl, onDone) => new Promise((resolve, reject) => {
      const out = new Array(ps.length), base = (evalSeq += 1) * 100; let next = 0, left = ps.length, flying = 0, dead = false; // id = base+번호: 일시정지 때 남은 옛 결과가 새 계산에 섞이지 않게
      const fin = () => { if (dead) return; if (left === 0) { dead = true; resolve(out); } else if (flying === 0 && (ctl.pause || next >= ps.length)) { dead = true; resolve(ctl.pause ? null : out); } };
      ws.forEach(w => {
        const pump = () => { if (dead) return; if (ctl.pause || next >= ps.length) return fin(); const k = next++; flying++; w.postMessage({ type: 'eval', id: base + k, char, p: ps[k], env }); };
        w.onmessage = e => { const m = e.data; if (m.type === 'fit') { if (m.id < base || m.id >= base + ps.length || dead) return; out[m.id - base] = m.fit; left--; flying--; onDone(1); if (left === 0) fin(); else pump(); } else if (m.type === 'fail') { dead = true; reject(new Error(m.error || '워커 오류')); } };
        w.onerror = () => { if (!dead) { dead = true; reject(new Error('워커 오류')); } };
        pump();
      });
    });
  }
  const elapsed = () => performance.now();
  let evalSeq = 0;
  async function startJob() {
    if (tut.on) return; const R = S.run; if (!R || running) return; running = true; R.status = 'running'; R.prog = R.prog || { done: 0, n: LAB.POP }; R.t0 = elapsed(); R.ema = 0; R.lastT = R.t0; R.started = R.state.gen; mainCtl = { pause: false }; const ctl = mainCtl; render();
    const ws = await ensurePool();
    const on = e => {
      const now = elapsed();
      if (e.type === 'prog') { R.prog = { done: e.done, n: e.n, val: !!e.val }; if (now - lastUpd > 120) { lastUpd = now; upd(); } }
      else if (e.type === 'gen') {
        R.state = e.state; R.prog = { done: 0, n: LAB.POP }; const dt = (now - R.lastT) / 1000; R.lastT = now; R.ema = R.ema ? R.ema * 0.85 + dt * 0.15 : dt;
        if (now - lastSave > 2000) { lastSave = now; save(LS_RUN, { state: R.state, until: R.until, name: R.name, src: R.src }); save(LS_SPD, +R.ema.toFixed(3)); }
        if (now - lastUpd > 120) { lastUpd = now; upd(); }
      }
      else if (e.type === 'done') { R.state = e.state; running = false; R.status = 'done'; if (R.ema) save(LS_SPD, +R.ema.toFixed(3)); finish(); }
      else if (e.type === 'paused') { running = false; R.status = 'paused'; save(LS_RUN, { state: R.state, until: R.until, name: R.name, src: R.src }); if (R.ema) save(LS_SPD, +R.ema.toFixed(3)); if (wantResult) { wantResult = false; finish(); } else if (view === 'run') render(); }
      else if (e.type === 'fail') { running = false; if (POOL) { killPool(); startJob(); } else { R.status = 'paused'; S.msg = '계산 오류: ' + e.error; render(); } }
    };
    LAB.run(R.state, R.until, on, ctl, ws && ws.length ? mkEvaluator(ws) : undefined).catch(err => on({ type: 'fail', error: String((err && err.message) || err) }));
  }
  function pauseJob(thenResult) { // thenResult = '그만두고 결과 보기': 진행 중 세대는 버리고 최종 검증을 한 뒤 결과로
    if (thenResult && !running) { const R = S.run; if (!R) return; R.until = R.state.gen; startJob(); return; } // 멈춰 있던 연구: 세대는 더 안 돌리고 검증만 (이미 검증했으면 바로 결과)
    if (thenResult) wantResult = true;
    if (!running) return;
    if (mainCtl) { if (thenResult) mainCtl.stop = true; mainCtl.pause = true; }
  }
  function finish() { // 마지막 완료 세대의 1위 유전자로 결과 (누적 세대·개체군·그래프 요약 포함)
    if (tut.on) return;
    const R = S.run; if (!R.state.stats || R.state.stats.gen !== R.state.gen) { try { R.state = { ...R.state, stats: LAB.measure(R.state) }; } catch (e) { console.warn('[lab] 통계 계산 실패', e); } } // 통계(승률·육각형): 최종 1위를 8판 관찰 (진화 계산과 별개, 결과 영향 없음)
    const st = R.state; S.srcId = R.src || null; S.result = { gene: LAB.makeGene(st.char, st.top.p), gens: st.gen, state: st, fit: st.top.fit, val: st.top.val || 0 };
    S.name = S.name || `${chr(st.char).name} ${st.gen}세대`; save(LS_RUN, null); S.run = null; go('result');
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (running) { resumeOnShow = true; pauseJob(); } }
    else if (resumeOnShow && S.run && view === 'run') { resumeOnShow = false; startJob(); }
    if (!document.hidden && view === 'home' && !P.classList.contains('hidden')) {
      if (spinArgs && spinArgs[0].isConnected && !spinRaf) startSpin(spinArgs[0], spinArgs[1]);
      if (homeCur && homeCur.study && homeCur.study.stats && !animRaf) startHomeAnim(homeCur.study.stats);
    }
  });
  addEventListener('pagehide', () => { if (running) pauseJob(); });

  // ---------- 그리기 ----------
  const portrait = id => { try { return Sprites.get(chr(id)).portrait; } catch (e) { return ''; } };
  const bars = (p, base) => IT.map(it => { const d = base ? p[it.id] - base[it.id] : 0; return `<div class="it"><div class="nm"><b>${it.name}</b><div class="bar"><i style="width:${p[it.id] / G.MAX * 100}%"></i></div></div><div class="v${d ? ' d' : ''}">${p[it.id]}</div><div class="muted" style="width:34px;text-align:right">${d > 0 ? '+' + d : d < 0 ? d : ''}</div></div>`; }).join('');
  const oppSel = () => `<div><div class="muted" style="margin-bottom:4px">상대 (기본 AI로 움직여요)</div><select id="lbOpp">${CHARACTERS.map(c => `<option value="${c.id}"${c.id === (S.opp || S.char || (S.detail && S.detail.gene.char)) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>`;
  const mapSel = () => `<div><div class="muted" style="margin-bottom:4px">시험 맵</div><select id="lbMap">${LAB.MAPS.map(id => `<option value="${id}"${id === (S.map || 'arena') ? ' selected' : ''}>${esc(LAB.mapName(id))}</option>`).join('')}</select></div>`;
  const bindMap = () => { const e = $('#lbOpp'); if (e) e.onchange = ev => { S.opp = ev.target.value; }; const m = $('#lbMap'); if (m) m.onchange = ev => { S.map = ev.target.value; }; };
  const mapsNote = (st) => { const mv = st && st.mapVer, multi = (mv || 0) >= (LAB.MAP_VER || 1); if (!multi) return '<div class="muted">평가 맵: 기본 아레나 (옛 연구)</div>'; const env = st ? LAB.envOf(st.char, st.seed, st.gen, st.mapVer, st.ev) : null, n = env ? [...new Set((env.sets || [env]).flatMap(x => x.maps))].map(LAB.mapName) : []; return `<div class="muted">평가 맵: 여러 스테이지 순환${n.length ? ` · 지금 ${n.map(esc).join(' · ')}` : ''}</div>`; };

  function graph(cv, hist, total, h0, rel) { // hist 는 LAB.histView(state) (최대 257점으로 합쳐진 기록), total = 누적 세대 수, h0 = 그래프가 시작한 세대(옛 연구를 새 방식으로 이어 한 곳), rel = 기본 AI 대비 점수(ev 2)
    hist = hist || [];
    const x = cv.getContext('2d'), w = cv.width, h = cv.height; x.clearRect(0, 0, w, h); x.fillStyle = '#12141f'; x.fillRect(0, 0, w, h);
    const L = 34, T = 10, R = w - 8, B = h - 20; x.strokeStyle = '#2a2f44'; x.fillStyle = '#8a90a8'; x.font = '11px sans-serif'; x.lineWidth = 1;
    let lo = -100, hi = 150; if (hist.length) { lo = Math.min(...hist.map(q => Math.min(q.avg, q.best))); hi = Math.max(...hist.map(q => Math.max(q.avg, q.best))); const m = Math.max(10, (hi - lo) * 0.15); lo -= m; hi += m; }
    const X = i => L + (hist.length > 1 ? i / (hist.length - 1) : 0.5) * (R - L), Y = v => B - (v - lo) / (hi - lo) * (B - T);
    for (let k = 0; k <= 2; k++) { const v = lo + (hi - lo) * k / 2, y = Y(v); x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke(); x.fillText(Math.round(v), 2, y + 4); }
    x.fillText(total ? (h0 ? h0 + '~' : '') + total + '세대' : '세대', R - (total ? (h0 ? 70 : 44) : 26), h - 4); if (!hist.length) { x.fillText('첫 세대가 끝나면 그래프가 그려져요', L + 10, h / 2); return; }
    const line = (key, col) => { x.strokeStyle = col; x.lineWidth = hist.length > 80 ? 1.5 : 2; x.beginPath(); hist.forEach((q, i) => { const px = X(i), py = Y(q[key]); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); if (hist.length <= 40) { x.fillStyle = col; hist.forEach((q, i) => { x.beginPath(); x.arc(X(i), Y(q[key]), 3, 0, 7); x.fill(); }); } };
    if (rel && lo < 0 && hi > 0) { const y = Y(0); x.strokeStyle = '#7a8099'; x.setLineDash([4, 3]); x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke(); x.setLineDash([]); x.fillStyle = '#9aa0b8'; x.fillText('기본 AI', R - 40, y - 3); }
    line('avg', '#6fb6ff'); line('best', '#ffd24a');
    x.font = '11px sans-serif'; x.fillStyle = '#ffd24a'; x.fillText(rel ? '● 1위(누적)' : '● 최고', L + 4, T + 8); x.fillStyle = '#6fb6ff'; x.fillText(rel ? '● 세대 평균' : '● 평균', L + (rel ? 74 : 50), T + 8);
  }
  const valT = s => s * (LAB.VSETS / LAB.SETS) * 0.5; // 마지막 검증 ≈ (16판×약 4후보) / (6판×8개체) 세대분
  const est = n => {
    const s = spd(), phone = '휴대전화에서는 더 걸릴 수 있어요';
    if (!s) return `처음 돌려 보면 이 기기의 예상 시간을 알려 드려요. 끝나면 최종 검증(${LAB.VSETS * 2}판)이 한 번 더 있고, ${phone}`;
    return `예상 ${fmtT(n * s + valT(s))} (마지막 검증 포함, 이 기기 기준). ${phone}`;
  };
  const noteGraphReset = st => { if (st && (st.ev || 1) < (LAB.EV || 2)) S.note = '평가 방식이 바뀌어, 점수 그래프는 지금부터 새로 시작해요.'; };
  function bindMore() {
    const bd = P.querySelector('.mid .bd') || P.querySelector('.bd'), hint = $('#lbMore'); if (!bd || !hint) return;
    const upd = () => { const more = bd.scrollHeight > bd.clientHeight + 4 && bd.scrollTop + bd.clientHeight < bd.scrollHeight - 8; hint.classList.toggle('off', !more); };
    bd.addEventListener('scroll', upd, { passive: true }); requestAnimationFrame(upd);
  }
  const gensUI = (cur, more) => `<div><div class="muted" style="margin-bottom:4px">${more ? '이어서 진화할 세대 수' : '진화 세대 수 (한 번에 최대 1000)'}</div><div class="row" id="lbGens">${GENS.map(n => `<button class="lb${n === cur ? ' go' : ''}" data-g="${n}" style="flex:1 1 0;min-width:0;padding:0">${n}</button>`).join('')}</div><div class="muted" id="lbEst" style="margin-top:4px">${est(cur)}</div></div>`;
  const bindGens = () => P.querySelectorAll('#lbGens button').forEach(b => b.onclick = () => { S.gens = +b.dataset.g; P.querySelectorAll('#lbGens button').forEach(x => x.classList.toggle('go', x === b)); const e = $('#lbEst'); if (e) e.textContent = est(S.gens); });
  // 저장된 연구·완료한 결과에서 이어서 진화: 마지막 개체군·누적 세대·그래프에서 계속 (현재 캐릭터 버전에 맞춰 개체군 보정)
  function contRun(state, srcId, name) {
    noteGraphReset(state);
    const st = LAB.upgradeState(state); if (!st.mapVer) st.mapVer = LAB.MAP_VER; // 옛 저장을 이어서 진화하면 지금부터 여러 스테이지 순환 (진행 중 재개는 기존 mapVer 유지)
    S.srcId = srcId || null; S.char = st.char; S.name = name || S.name; S.run = { state: st, until: st.gen + S.gens, status: 'idle', prog: { done: 0, n: LAB.POP }, src: S.srcId, name: S.name };
    save(LS_RUN, { state: st, until: S.run.until, name: S.name, src: S.srcId }); go('run'); startJob();
  }
  const contCard = (gens) => `<div class="card2" style="display:flex;flex-direction:column;gap:8px"><b style="color:#e2ccff">이어서 진화 · 지금까지 ${gens}세대</b>${gensUI(S.gens, true)}<button class="lb go big" id="lbCont">▶ 이어서 진화</button></div>`;
  // ---------- 온라인 (3·4단계): 등록 = 왕위 쟁탈전, 랭킹 (서버: ESCAPE_CONFIG.ESCAPE_SERVER_URL 의 /lab, 목록: 맵 저장소 lab/ranks.json) ----------
  const CFG = () => window.ESCAPE_CONFIG || {};
  const SRV = () => String(CFG().ESCAPE_SERVER_URL || '').replace(/\/+$/, '');
  const RAWB = () => { const C = CFG(), R = C.MAPS_REPO || {}; return String(C.MAPS_RAW_BASE || `https://raw.githubusercontent.com/${R.owner}/${R.repo}/${R.branch || 'main'}`).replace(/\/+$/, ''); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const offMsg = () => navigator.onLine === false ? '인터넷에 연결되어 있지 않아요. 연결을 확인해 주세요' : '';
  async function net(path, { method = 'GET', body, timeout = 20000 } = {}) {
    if (!SRV()) return { ok: false, error: '서버가 아직 연결되지 않았어요' };
    const ac = new AbortController(), tm = setTimeout(() => ac.abort(), timeout);
    try {
      const r = await fetch(SRV() + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined, signal: ac.signal, cache: 'no-store' });
      const j = await r.json().catch(() => null); return j ? { ...j, status: r.status } : { ok: false, status: r.status, error: `서버 응답이 이상해요 (${r.status})` };
    } catch (e) { return { ok: false, net: true, error: offMsg() || (e && e.name === 'AbortError' ? '서버 응답이 늦어요' : '서버에 연결하지 못했어요') }; }
    finally { clearTimeout(tm); }
  }
  async function wake(say) { // 무료 서버는 잠들면 깨는 데 ~1분
    let r = await net('/health', { timeout: 8000 }); if (r.ok || offMsg()) return r;
    const t0 = Date.now();
    while (Date.now() - t0 < 75000) { say(`서버를 깨우는 중… 무료 서버라 처음엔 최대 1분 걸려요 (${Math.round((Date.now() - t0) / 1000)}초)`); await sleep(3000); r = await net('/health', { timeout: 10000 }); if (r.ok) return r; if (offMsg()) return r; }
    return { ok: false, error: '서버가 응답하지 않아요. 잠시 후 다시 시도해 주세요' };
  }
  const RK = { data: null, at: 0, fresh: {}, err: '' }; // fresh: 방금 등록 응답으로 받은 캐릭터별 최신 순위 (raw 파일은 몇 분 캐시됨)
  async function loadRanks(force) {
    if (RK.data && !force && Date.now() - RK.at < 60000) return RK.data;
    RK.err = ''; let d = null;
    try { const ac = new AbortController(), tm = setTimeout(() => ac.abort(), 15000); const r = await fetch(`${RAWB()}/lab/ranks.json`, { cache: 'no-cache', signal: ac.signal }); clearTimeout(tm); if (r.status === 404) d = { chars: {} }; else if (r.ok) d = await r.json(); } catch (e) {}
    if (!d) { const r = await net('/lab/ranks', { timeout: 20000 }); if (r.ok) d = r; else RK.err = r.error || '랭킹을 불러오지 못했어요'; }
    if (d) { RK.data = d; RK.at = Date.now(); }
    return RK.data;
  }
  const ranksOf = char => { const f = RK.fresh[char]; if (f && Date.now() - f.at < 600000) return f.list; return (RK.data && RK.data.chars && RK.data.chars[char]) || []; };
  const verTag = (char, v) => (v || 1) < LAB.charVer(char) ? `<span class="tag">구버전 v${v || 1}</span>` : '';
  const REASON = { ko: '쓰러뜨림·탈락', timeout: '시간 초과 → 남은 체력 비율', tie: '시간 초과·체력 같음 → 방어자 승' };
  const pct = v => Math.round((v || 0) * 100) + '%';
  // 대결 다시 보기: 서버와 같은 시드·맵·유전자 (P1 = 방어자, P2 = 도전자)
  const replayDuel = (defChar, defP, chalChar, chalP, seed, map) => { if (!window.startLabBattle) return; P.classList.add('hidden'); if (!window.startLabBattle(defChar, chalChar, [{ p: defP }, { p: chalP }], map, { seed, duel: true })) { P.classList.remove('hidden'); S.msg = '⚠ 시작하지 못했어요'; render(); } };
  const openReg = (gene, gens, name) => { S.reg = { gene: LAB.upgrade(gene).gene, gens: gens || 0, name: name || '', back: view }; go('reg'); };
  // 순위 카드 (1~3위). play: 한 판·왕위 다시 보기 버튼
  const rankCards = (ch, list, play) => !list.length ? '<div class="card2 muted" style="text-align:center;padding:18px 8px">아직 등록된 AI가 없어요. 첫 번째 왕이 되어 보세요!</div>' : list.map((e, i) => `<div class="card2" style="display:flex;flex-direction:column;gap:6px"><div class="li" style="cursor:default;min-height:44px"><b style="font-size:20px;width:30px;text-align:center;color:${['#ffd24a', '#cfd6e6', '#d9945a'][i] || '#8a90a8'}">${i + 1}</b><img src="${portrait(e.char)}" alt=""><div class="tx"><b>${esc(e.nick)}${verTag(e.char, e.charVer)}</b><span class="muted">${esc(String(e.created || '').slice(0, 10))} · 캐릭터 v${e.charVer || 1}${e.gens ? ` · ${e.gens}세대` : ''}${e.defends ? ` · 방어 ${e.defends}회` : ''}</span></div></div>${play ? `<div class="row"><button class="lb go" data-play="${esc(e.id)}" style="flex:1">한 판</button>${e.via ? `<button class="lb" data-via="${esc(e.id)}" style="flex:1">왕위 다시 보기</button>` : ''}</div>` : ''}</div>`).join('');
  const hd = (title, back) => `<div class="hd"><button class="lb" id="lbBack" aria-label="뒤로">←</button><span class="tt">${title}</span>${back || ''}<button class="lb" id="lbHelp" aria-label="도움말">❓</button></div>`;
  // ---------- 홈: 회전 캐릭터(팽이 경기장과 같은 4프레임 앞/뒤·좌/우 번갈아 그리기) + 승률 + 육각형 (t368u) ----------
  const AXES = [['hit', '명중'], ['dodge', '회피'], ['move', '이동력'], ['surv', '생존력'], ['adapt', '적응력'], ['dom', '우세도']];
  function studyTag(name, gens) { // 이름에 이미 'N세대'가 있으면 한 번만
    const n = String(name || '이름 없는 연구').trim(), g = gens != null && gens !== '' ? String(gens) + '세대' : '';
    if (!g) return n;
    if (n === g || n.endsWith(g) || n.endsWith(' ' + g) || n.endsWith('·' + g) || n.endsWith('· ' + g)) return n;
    return n + ' · ' + g;
  }
  function homePick() { // 연구가 있으면 연구가 있는 캐릭터 중 무작위(그 캐릭터의 가장 최근 저장, 없으면 진행 중 연구), 없으면 전체 중 무작위. 통계 없는 연구는 stats = null (가짜 수치 없음)
    const list = saves(), run = load(LS_RUN, null), set = new Set();
    list.forEach(s => { if (s.gene && chr(s.gene.char)) set.add(s.gene.char); }); if (run && run.state && chr(run.state.char)) set.add(run.state.char);
    const arr = [...set];
    if (!arr.length) return { id: CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].id, study: null };
    const id = arr[Math.floor(Math.random() * arr.length)], s = list.find(x => x.gene && x.gene.char === id);
    if (s) return { id, study: { name: s.name || '이름 없는 연구', gens: s.gens, stats: (s.state && s.state.stats) || null } };
    return { id, study: { name: (run && run.name) || '진행 중인 연구', gens: run.state.gen, stats: run.state.stats || null } };
  }
  let homeSeen = false, homeCur = null, spinRaf = 0, spinArgs = null, animRaf = 0;
  function stopSpin() { if (spinRaf) cancelAnimationFrame(spinRaf); spinRaf = 0; }
  function stopAnim() { if (animRaf) cancelAnimationFrame(animRaf); animRaf = 0; }
  function reduceMotion() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function spriteReady(s) { const im = s && s.img; return !!(s && im && (im.naturalWidth || im.width) > 0 && s.dw > 0 && s.dh > 0); }
  function spriteOf(id) {
    const def = chr(id); if (!def || typeof Sprites === 'undefined') return { def, s: null };
    try { const s = Sprites.get(def); return { def, s: spriteReady(s) ? s : null }; } catch (e) { return { def, s: null }; }
  }
  // 팽이 경기장과 같은 4프레임. 스프라이트가 아직 없으면 매 프레임 다시 읽고, 로드가 끝나면 그리기 시작 (캐시된 빈 그림을 붙잡지 않음)
  function startSpin(cv, id) {
    stopSpin(); if (!cv) return; spinArgs = [cv, id];
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, t0 = performance.now(), SQ = [[0, 1], [1, 1], [1, -1], [0, -1]];
    ctx.imageSmoothingEnabled = false; let asked = false;
    const loop = now => {
      if (!cv.isConnected || P.classList.contains('hidden') || view !== 'home' || document.hidden) { spinRaf = 0; return; }
      try {
        ctx.clearRect(0, 0, W, H);
        const got = spriteOf(id), def = got.def, s = got.s;
        const fi = ((Math.floor(Math.max(0, (now || 0) - t0) / 100) % 4) + 4) % 4, F = SQ[fi];
        let sp = s, back = false;
        if (sp && F[0] && spriteReady(sp.back)) { sp = sp.back; back = true; }
        const dw = sp ? sp.dw : 54, dh = sp ? sp.dh : 54;
        const kk = Math.min(3.2, H * 0.62 / Math.max(8, dh), W * 0.82 / Math.max(8, dw));
        const cx = W / 2, fy = H * 0.82;
        ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(cx, fy + 3, 16 * kk, 5.5 * kk, 0, 0, 6.3); ctx.fill();
        ctx.strokeStyle = 'rgba(143,107,224,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.ellipse(cx, fy + 3, 18 * kk, 6.5 * kk, 0, 0, 6.3); ctx.stroke();
        if (sp) {
          const sx = typeof spriteSX === 'function' ? spriteSX(def, back, F[1]) : F[1];
          ctx.save(); ctx.translate(cx, fy); ctx.scale(sx * kk, kk); try { Sprites.draw(ctx, sp, 0, false); } catch (e) {} ctx.restore();
        } else if (def && !asked && typeof Sprites !== 'undefined' && Sprites.preload) { asked = true; try { Sprites.preload([def]); } catch (e) {} }
      } catch (e) {}
      spinRaf = requestAnimationFrame(loop);
    };
    spinRaf = requestAnimationFrame(loop);
  }
  // 육각형: 바깥 테두리(최대 반지름)는 승률이 높을수록 커짐 (승률 0% = 전체의 55%, 100% = 꽉 참). 값 없음(stats null)이면 빈 육각형
  function drawHex(cv, stats) {
    if (!cv) return;
    const ctx = cv.getContext('2d'), W = cv.width, H = cv.height, cx = W / 2, cy = H * 0.47, full = Math.min(W * 0.25, H * 0.29), win = stats ? stats.win : 0, mx = full * (0.55 + 0.45 * win / 100);
    const pt = (i, r) => { const a = -Math.PI / 2 + i * Math.PI / 3; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]; };
    ctx.clearRect(0, 0, W, H);
    const ring = (r, col, dash, lw) => { ctx.beginPath(); for (let i = 0; i < 6; i++) { const q = pt(i, r); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); } ctx.closePath(); ctx.setLineDash(dash || []); ctx.strokeStyle = col; ctx.lineWidth = lw || 1; ctx.stroke(); ctx.setLineDash([]); };
    ring(full, '#2f3550', [4, 4], 1.5); [1 / 3, 2 / 3].forEach(k => ring(mx * k, '#2a2f44', null, 1));
    ctx.strokeStyle = '#2a2f44'; ctx.lineWidth = 1; for (let i = 0; i < 6; i++) { const q = pt(i, mx); ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
    if (stats) { ctx.beginPath(); AXES.forEach((a, i) => { const v = stats.ax[a[0]] == null ? 0 : stats.ax[a[0]], q = pt(i, mx * v / 100); i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }); ctx.closePath(); ctx.fillStyle = 'rgba(143,107,224,.45)'; ctx.fill(); ctx.strokeStyle = '#b79bff'; ctx.lineWidth = 2; ctx.stroke(); }
    ring(mx, stats ? '#ffd75e' : '#4a5070', null, 2.5);
    ctx.font = 'bold 22px sans-serif'; ctx.textBaseline = 'middle';
    AXES.forEach((a, i) => { const q = pt(i, full + 20), v = stats ? stats.ax[a[0]] : null, s1 = a[1], s2 = stats ? (v == null ? '—' : String(v)) : '';
      ctx.textAlign = i === 0 || i === 3 ? 'center' : i < 3 ? 'left' : 'right'; const x = i === 0 || i === 3 ? q[0] : q[0] + (i < 3 ? -14 : 14), y = q[1] + (i === 0 ? -6 : i === 3 ? 12 : 0);
      ctx.fillStyle = '#9aa3c0'; ctx.fillText(s1, x, y - (s2 ? 11 : 0)); if (s2) { ctx.fillStyle = v == null ? '#6a7088' : '#ffe27a'; ctx.fillText(s2, x, y + 11); } });
  }
  function scaleStats(st, k) {
    const ax = {}; AXES.forEach(a => { const v = st.ax[a[0]]; ax[a[0]] = v == null ? null : Math.round(v * k); });
    return { win: Math.round(st.win * k), ax, n: st.n, wins: st.wins, gen: st.gen };
  }
  function startHomeAnim(stats) { // 홈에 들어올 때마다 0에서 솟아오름. 화면을 나가면 멈춤. 통계 없거나 모션 감소면 최종값만
    stopAnim();
    const hex = $('#hmHex'), winEl = $('#hmWinN');
    if (!stats) { drawHex(hex, null); return; }
    if (reduceMotion()) { drawHex(hex, stats); if (winEl) winEl.textContent = stats.win + '%'; return; }
    const t0 = performance.now(), durH = 1100, durW = 1100;
    const tick = now => {
      if (view !== 'home' || P.classList.contains('hidden') || document.hidden) { animRaf = 0; return; }
      const pH = Math.min(1, (now - t0) / durH), pW = Math.min(1, (now - t0) / durW);
      const kH = 1 - Math.pow(1 - pH, 3);
      const kW = pW >= 1 ? 1 : Math.max(0, Math.min(1, (1 - Math.pow(1 - pW, 2)) + (1 - pW) * 0.06 * Math.sin(pW * 48)));
      drawHex(hex, scaleStats(stats, kH));
      if (winEl) winEl.textContent = Math.round(stats.win * kW) + '%';
      if (pH < 1 || pW < 1) animRaf = requestAnimationFrame(tick); else { drawHex(hex, stats); if (winEl) winEl.textContent = stats.win + '%'; animRaf = 0; }
    };
    drawHex(hex, scaleStats(stats, 0)); if (winEl) winEl.textContent = '0%';
    animRaf = requestAnimationFrame(tick);
  }
  function homeHtml() {
    const c = chr(homeCur.id), st = homeCur.study, S0 = st && st.stats;
    const win = !st ? '<b style="font-size:15px;color:#c9cee0">아직 연구 없음</b><div class="muted">연구하면 승률이 나와요</div>'
      : !S0 ? `<b style="font-size:14px;color:#c9cee0">통계 없음</b><div class="muted">${esc(studyTag(st.name, st.gens))}<br>이어서 진화하면 생겨요</div>`
      : `<div class="muted">승률 · ${esc(studyTag(st.name, S0.gen))}</div><b id="hmWinN">0%</b><div class="muted">${S0.n}판 ${S0.wins}승${S0.gen !== st.gens ? ` · ${S0.gen}세대 기준` : ''}</div>`;
    return `<div class="hm"><div class="hmL"><canvas id="hmCv" width="320" height="330"></canvas><div class="hmN">${esc(c ? c.name : '')}</div></div><div class="card2 hmW" id="hmWin">${win}</div><div class="card2 hmX"><canvas id="hmHex" width="320" height="290"></canvas></div></div>`;
  }
  function go(v) { view = v; render(); }
  function render() {
    const note = S.note || ''; if (view !== 'run' && view !== 'result') S.note = '';
    const m = [note, S.msg].filter(Boolean).join(' '); S.msg = ''; if (view !== 'home') homeSeen = false;
    if (view === 'home') {
      const run = load(LS_RUN, null), n = saves().length;
      if (!homeSeen || !homeCur) { homeCur = homePick(); homeSeen = true; }
      P.innerHTML = hd('🧬 진화 연구소') + `<div class="bd"><div class="card2"><b style="color:#e2ccff">같은 캐릭터, 다른 연구</b><div class="muted" style="margin-top:4px">AI의 성격을 포인트로 나누고, 세대를 반복해 내 입맛대로 캐릭터를 키워요. 기본 포인트면 지금 AI 모드와 똑같이 움직여요.</div></div>
        ${homeHtml()}
        ${run ? `<button class="lb go hb" id="lbResume">▶ 진행 중인 연구 이어하기 · ${esc(chr(run.state.char).name)} ${run.state.gen}/${run.until}세대</button>` : ''}
        <button class="lb ok hb" id="lbNew">새 연구 시작</button><button class="lb hb" id="lbSaves">내 저장 목록 (${n})</button><button class="lb hb" id="lbRank">🏆 랭킹 (온라인 · 캐릭터별 1~3위)</button><div class="msg">${esc(m)}</div></div>`;
      startHomeAnim(homeCur.study && homeCur.study.stats); startSpin($('#hmCv'), homeCur.id);
      $('#lbBack').onclick = leave; $('#lbNew').onclick = () => go('pick'); $('#lbSaves').onclick = () => go('saves'); $('#lbRank').onclick = () => { S.rkChar = S.rkChar || S.char || 'swordsman'; go('rank'); };
      if (run) $('#lbResume').onclick = () => { noteGraphReset(run.state); S.srcId = run.src || null; S.name = run.name || ''; S.run = { state: run.state, until: run.until, status: 'paused', prog: { done: 0, n: LAB.POP }, src: S.srcId, name: S.name }; S.char = run.state.char; go('run'); startJob(); };
    } else if (view === 'pick') {
      P.innerHTML = hd('캐릭터 선택') + `<div class="bd"><div class="muted">연구할 캐릭터를 골라요. 고른 캐릭터의 AI만 이 연구에서 바뀌어요.</div><div class="gr">${CHARACTERS.map(c => `<div class="ch" data-id="${c.id}"><img src="${portrait(c.id)}" alt=""><div class="n">${esc(c.name)}</div></div>`).join('')}</div></div>`;
      $('#lbBack').onclick = () => go('home'); P.querySelectorAll('.ch').forEach(el => el.onclick = () => { S.char = el.dataset.id; S.p = G.defaults(); S.base = G.defaults(); S.opp = S.char; S.name = ''; go('alloc'); });
    } else if (view === 'alloc') {
      const t = sum(S.p), ok = t === G.TOTAL, c = chr(S.char);
      P.innerHTML = hd(`${esc(c.name)} · 포인트 분배`) + `<div class="mid"><div class="bd"><div class="sum ${ok ? 'ok' : 'no'}" id="lbSum">${ok ? `총합 ${G.TOTAL}/${G.TOTAL} · 준비 완료` : `총합 ${t}/${G.TOTAL} · ${t > G.TOTAL ? t - G.TOTAL + '포인트 줄이세요' : G.TOTAL - t + '포인트 남았어요'}`}</div>
        <div class="hint">포인트는 합쳐 ${G.TOTAL}, 한 항목은 ${G.MIN}~${G.MAX}예요. 기본값이면 지금 AI 모드와 같아요. ❓에서 항목 설명을 다시 볼 수 있어요.</div>${IT.map(it => `<div class="it" data-k="${it.id}"><div class="nm"><b>${it.name}</b><span>${esc(it.desc)}</span><div class="bar"><i style="width:${S.p[it.id] / G.MAX * 100}%"></i></div></div><button class="lb pm" data-d="-1" ${S.p[it.id] <= G.MIN ? 'disabled' : ''}>−</button><div class="v${S.p[it.id] !== it.def ? ' d' : ''}">${S.p[it.id]}</div><button class="lb pm" data-d="1" ${S.p[it.id] >= G.MAX || t >= G.TOTAL ? 'disabled' : ''}>+</button></div>`).join('')}
        ${gensUI(S.gens)}${oppSel()}${mapSel()}<div class="msg">${esc(m)}</div></div><div class="moreHint off" id="lbMore">↓ 아래로 스크롤하면 항목이 더 있어요</div></div>
        <div class="ft"><button class="lb" id="lbReset">기본값</button><button class="lb" id="lbTest" ${ok ? '' : 'disabled'}>시험전</button><button class="lb go" id="lbEvo" ${ok ? '' : 'disabled'}>진화 시작</button></div>`;
      $('#lbBack').onclick = () => go('pick');
      P.querySelectorAll('.it[data-k]').forEach(row => row.querySelectorAll('.pm').forEach(b => b.onclick = () => { const k = row.dataset.k, d = +b.dataset.d, v = S.p[k] + d; if (v < G.MIN || v > G.MAX || (d > 0 && sum(S.p) >= G.TOTAL)) return; S.p[k] = v; render(); }));
      $('#lbReset').onclick = () => { S.p = G.defaults(); render(); }; bindGens(); bindMap(); bindMore();
      $('#lbTest').onclick = () => playGene(LAB.makeGene(S.char, S.p), S.opp || S.char, S.map);
      $('#lbEvo').onclick = () => { S.base = Object.assign({}, S.p); const seed = (Math.random() * 4294967296) >>> 0; S.srcId = null; S.name = ''; S.run = { state: LAB.start(S.char, S.p, seed), until: S.gens, status: 'idle', prog: { done: 0, n: LAB.POP }, src: null, name: '' }; save(LS_RUN, { state: S.run.state, until: S.run.until }); go('run'); startJob(); };
    } else if (view === 'run') {
      const R = S.run; if (!R) return go('home'); const c = chr(R.state.char), N = R.until, g = R.state.gen;
      P.innerHTML = hd(`${esc(c.name)} · 진화 중`) + `<div class="bd"><div class="row" style="justify-content:space-between"><b style="font-size:16px;color:#e2ccff" id="lbGenTx"></b><span class="muted" id="lbState"></span></div><div class="pbar"><i id="lbBar"></i></div><div class="muted" id="lbSub"></div><div id="lbEta" style="font-size:13px;color:#ffe08a;min-height:18px"></div>
        <canvas id="lbCv" width="320" height="170"></canvas><div id="lbMaps"></div><div class="muted">판 점수 = (내 체력% − 상대 체력%)×100, 이기면 +50. 그래프·순위는 같은 판에서 <b>기본 AI 배분</b>이 받은 점수를 뺀 값(0 = 기본 AI와 같음). 한 세대 = 8개체 × ${LAB.SETS * 2}판(최대 10초, 크게 기울면 일찍 끝), 상대·맵은 세대마다 바뀌고 살아남은 배분은 점수가 쌓여요. 끝나면 상위 후보를 새 상대·맵 ${LAB.VSETS * 2}판으로 다시 재서 1위를 정해요.</div><div class="muted" id="lbMode"></div><div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb" id="lbPause"></button><button class="lb bad" id="lbStop">그만두고 결과 보기</button></div>`;
      $('#lbBack').onclick = () => { if (running) pauseJob(); go('home'); };
      $('#lbPause').onclick = () => { if (running) pauseJob(); else startJob(); };
      $('#lbStop').onclick = () => pauseJob(true); upd();
    } else if (view === 'result') {
      const r = S.result, c = chr(r.gene.char);
      P.innerHTML = hd(`${esc(c.name)} · 연구 결과`) + `<div class="bd"><div class="card2"><b style="color:#ffe27a">${r.gens}세대 · 최종 1위 유전자</b>${r.fit != null ? `<span class="muted"> (${r.val ? `새 상대·맵 ${r.val}판 검증: 기본 AI 대비 ${sgn(r.fit)}` : `점수 ${r.fit}`})</span>` : ''}<div class="muted" style="margin-top:2px">내가 나눈 배분에서 달라진 점이 오른쪽에 표시돼요.</div></div>
        ${bars(r.gene.p, S.base)}<canvas id="lbCv" width="320" height="130"></canvas>${mapsNote(r.state)}${contCard(r.gens)}
        <div><div class="muted" style="margin-bottom:4px">이름</div><input type="text" id="lbName" maxlength="20" value="${esc(S.name)}"></div><div><div class="muted" style="margin-bottom:4px">만든 사람</div><input type="text" id="lbAuthor" maxlength="12" value="${esc(S.author)}" placeholder="내 이름"></div>${oppSel()}${mapSel()}<div class="msg">${esc(m)}</div></div>
        <div class="ft" style="flex-wrap:wrap">${S.srcId && saves().some(s => s.id === S.srcId) ? `<button class="lb ok" id="lbOver" style="flex-basis:30%">덮어쓰기</button><button class="lb ok" id="lbSave" style="flex-basis:30%">새로 저장</button><button class="lb go" id="lbPlay" style="flex-basis:30%">한 판</button>` : `<button class="lb ok" id="lbSave" style="flex-basis:40%">저장</button><button class="lb go" id="lbPlay" style="flex-basis:50%">이 캐릭터로 한 판</button>`}<button class="lb" id="lbRe" style="flex-basis:40%">배분 다시</button><button class="lb" id="lbHome" style="flex-basis:20%">홈</button><button class="lb" id="lbOnline" style="flex-basis:100%">🌐 온라인에 등록 (왕위 쟁탈전)</button></div>`;
      graph($('#lbCv'), LAB.histView(r.state), r.gens, r.state.h0, (r.state.ev || 1) >= 2); bindGens(); $('#lbCont').onclick = () => contRun(r.state, S.srcId, S.name); $('#lbBack').onclick = () => go('home'); $('#lbHome').onclick = () => go('home');
      $('#lbName').oninput = e => { S.name = e.target.value; }; $('#lbAuthor').oninput = e => { S.author = e.target.value; }; bindMap();
      const doSave = over => { const list = saves(), ent = { id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: (S.name || '이름 없는 연구').slice(0, 20), author: (S.author || '').slice(0, 12), gene: r.gene, gens: r.gens, fit: r.fit, state: r.state, created: new Date().toISOString().slice(0, 10) };
        let out; if (over) { const k = list.findIndex(s => s.id === S.srcId); if (k >= 0) { ent.id = S.srcId; list[k] = ent; out = list; } } if (!out) { list.unshift(ent); S.srcId = ent.id; out = list.slice(0, 40); }
        save('psLabAuthor', S.author); S.msg = save(LS_SAVES, out) ? '✔ 이 기기에 저장했어요 (내 저장 목록 · 이어서 진화 가능)' : '⚠ 저장 공간이 부족해요 (오래된 저장을 지워 보세요)'; render(); };
      $('#lbSave').onclick = () => doSave(false); if ($('#lbOver')) $('#lbOver').onclick = () => doSave(true);
      $('#lbPlay').onclick = () => playGene(r.gene, S.opp || r.gene.char);
      $('#lbOnline').onclick = () => openReg(r.gene, r.gens, S.name);
      $('#lbRe').onclick = () => { S.char = r.gene.char; S.p = Object.assign({}, r.gene.p); S.base = G.defaults(); go('alloc'); };
    } else if (view === 'reg') {
      const R0 = S.reg; if (!R0) return go('home'); const c = chr(R0.gene.char);
      P.innerHTML = hd('🌐 온라인에 등록') + `<div class="bd"><div class="card2 li" style="cursor:default"><img src="${portrait(R0.gene.char)}" alt=""><div class="tx"><b>${esc(c.name)} · ${esc(R0.name || '내 AI')}</b><span class="muted">${R0.gens}세대 · 캐릭터 v${LAB.charVer(R0.gene.char)}</span></div></div>
        <div class="card2"><b style="color:#ffe27a">왕위 쟁탈전 규칙</b><div class="muted" style="margin-top:4px;line-height:1.5">캐릭터마다 3자리. 빈자리가 있으면 바로 1위가 되고 나머지는 한 칸씩 밀려요.<br>3자리가 차 있으면 1위와 한 판! 이기면 1위가 되고 3위는 사라져요. 지면 등록되지 않아요.<br>맵(평가 맵 16개 중)과 시드는 서버가 정하고, 서버가 직접 다시 돌려 판정해요. 시간이 다 되면 남은 체력 비율, 같으면 방어자 승.</div></div>
        <div><div class="muted" style="margin-bottom:4px">닉네임 (1~12자, 랭킹에 보여요)</div><input type="text" id="lbNick" maxlength="12" value="${esc(S.nick || S.author || '')}" placeholder="닉네임"></div>
        <div class="msg" id="lbNet">${esc(m)}</div></div>
        <div class="ft"><button class="lb" id="lbRegNo">취소</button><button class="lb go" id="lbReg">🌐 등록하기</button></div>`;
      $('#lbBack').onclick = $('#lbRegNo').onclick = () => go(R0.back || 'home');
      $('#lbNick').oninput = e => { S.nick = e.target.value; };
      $('#lbReg').onclick = async () => {
        const nick = ($('#lbNick').value || '').trim(), say = t => { const e = $('#lbNet'); if (e) e.textContent = t; };
        if (!nick) return say('닉네임을 입력해 주세요'); S.nick = nick; save('psLabNick', nick);
        const b = $('#lbReg'); b.disabled = true; b.textContent = '등록 중…';
        const w = await wake(say); if (!w.ok) { b.disabled = false; b.textContent = '🌐 다시 시도'; return say('⚠ ' + (w.error || '서버에 연결하지 못했어요')); }
        say('서버가 검사하고, 자리가 차 있으면 1위와 대결을 돌리는 중… (수십 초 걸릴 수 있어요)');
        const r = await net('/lab/entries', { method: 'POST', body: { char: R0.gene.char, p: R0.gene.p, nick, gens: R0.gens }, timeout: 150000 });
        if (!r.ok) { b.disabled = false; b.textContent = '🌐 다시 시도'; return say('⚠ ' + (r.error || '등록하지 못했어요')); }
        RK.fresh[R0.gene.char] = { list: r.ranks || [], at: Date.now() }; S.regRes = r; S.rkChar = R0.gene.char; go('regres');
      };
    } else if (view === 'regres') {
      const r = S.regRes; if (!r) return go('home'); const d = r.duel, ch = (d && d.chal.char) || (r.entry && r.entry.char) || S.rkChar;
      const head = r.accepted ? `<b style="color:#7cf0b0;font-size:17px">🏆 1위로 등록됐어요!</b>` : `<b style="color:#ffb070;font-size:17px">🛡 도전 실패 — 등록되지 않았어요</b>`;
      const duelTx = d ? `<div class="muted" style="margin-top:6px;line-height:1.5">대결 맵: <b style="color:#e8ebf7">${esc(LAB.mapName(d.map))}</b><br>1위 ${esc(d.def.nick)}(P1) vs 나(P2) → ${d.win === 'chal' ? '<b style="color:#7cf0b0">도전자 승</b>' : '<b style="color:#ffb070">방어자 승</b>'}<br>판정: ${REASON[d.reason] || d.reason} · 체력 ${pct(d.hp[0])} : ${pct(d.hp[1])} · ${d.t}초</div>` : '<div class="muted" style="margin-top:6px">빈자리가 있어서 대결 없이 1위가 됐어요.</div>';
      P.innerHTML = hd('등록 결과') + `<div class="bd"><div class="card2">${head}${duelTx}</div>${d ? '<button class="lb go big" id="lbDuelRp">▶ 대결 다시 보기</button>' : ''}
        <div class="muted">${esc(chr(ch) ? chr(ch).name : ch)} 현재 순위</div>${rankCards(ch, r.ranks || [], false)}<div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb" id="lbHome">홈</button><button class="lb go" id="lbToRank">🏆 랭킹 보기</button></div>`;
      $('#lbBack').onclick = () => go('home'); $('#lbHome').onclick = () => go('home'); $('#lbToRank').onclick = () => { S.rkChar = ch; go('rank'); };
      if (d) $('#lbDuelRp').onclick = () => replayDuel(d.def.char, d.def.p, d.chal.char, d.chal.p, d.seed, d.map);
    } else if (view === 'rank') {
      const ch = S.rkChar || 'swordsman', list = ranksOf(ch), my = saves();
      const oppOpts = CHARACTERS.map(c => `<option value="def:${c.id}"${S.rkOpp === 'def:' + c.id || (!S.rkOpp && c.id === ch) ? ' selected' : ''}>기본 AI · ${esc(c.name)}</option>`).join('') + my.map(s => `<option value="my:${s.id}"${S.rkOpp === 'my:' + s.id ? ' selected' : ''}>내 AI · ${esc(s.name)} (${esc(chr(s.gene.char) ? chr(s.gene.char).name : '')})</option>`).join('');
      P.innerHTML = hd('🏆 랭킹', '<button class="lb" id="lbRkRe" aria-label="새로고침">↻</button>') + `<div class="bd"><div><div class="muted" style="margin-bottom:4px">캐릭터</div><select id="lbRkChar">${CHARACTERS.map(c => `<option value="${c.id}"${c.id === ch ? ' selected' : ''}>${esc(c.name)}${(RK.data && RK.data.chars && RK.data.chars[c.id] && RK.data.chars[c.id].length) ? ` (${RK.data.chars[c.id].length})` : ''}</option>`).join('')}</select></div>
        <div class="hint">캐릭터마다 자리는 3개예요. 자리가 차 있으면 1위에게 도전해야 올라가요. 자세한 규칙은 ❓ 도움말에서 볼 수 있어요.</div><div class="muted" id="lbRkSt">${RK.data ? '' : '불러오는 중…'}</div><div id="lbRkList">${rankCards(ch, list, true)}</div>
        <div class="card2" style="display:flex;flex-direction:column;gap:8px"><b style="color:#e2ccff">등록된 AI와 한 판</b><div><div class="muted" style="margin-bottom:4px">내 쪽 (P1)</div><select id="lbRkOpp">${oppOpts}</select></div>${mapSel()}<div class="muted">각 순위의 "한 판"을 누르면 그 AI(P2)와 싸워요.</div></div><div class="msg">${esc(m)}</div></div>`;
      $('#lbBack').onclick = () => go('home'); $('#lbRkChar').onchange = e => { S.rkChar = e.target.value; render(); }; $('#lbRkOpp').onchange = e => { S.rkOpp = e.target.value; }; bindMap();
      $('#lbRkRe').onclick = () => { RK.fresh = {}; loadRanks(true).then(() => { if (view === 'rank') { if (RK.err) S.msg = '⚠ ' + RK.err; render(); } }); };
      P.querySelectorAll('[data-play]').forEach(b => b.onclick = () => {
        const e = list.find(x => x.id === b.dataset.play); if (!e) return; const o = S.rkOpp || 'def:' + ch;
        let mineChar = o.slice(4), mineGene = null; if (o.startsWith('my:')) { const s = my.find(x => x.id === o.slice(3)); if (!s) return; const u = LAB.upgrade(s.gene).gene; mineChar = u.char; mineGene = u; }
        P.classList.add('hidden'); if (!window.startLabBattle(mineChar, e.char, [mineGene, { p: G.normalize(e.p) }], S.map || 'arena')) { P.classList.remove('hidden'); S.msg = '⚠ 시작하지 못했어요'; render(); }
      });
      P.querySelectorAll('[data-via]').forEach(b => b.onclick = () => { const e = list.find(x => x.id === b.dataset.via); if (e && e.via) replayDuel(e.via.vsChar || e.char, e.via.vsP, e.char, e.p, e.via.seed, e.via.map); });
      if (!tut.on && (!RK.data || Date.now() - RK.at > 60000)) loadRanks().then(() => { if (view !== 'rank' || tut.on) return; if (RK.err && !RK.data) { const s = $('#lbRkSt'); if (s) s.textContent = '⚠ ' + RK.err + ' (무료 서버가 잠들었거나 오프라인일 수 있어요. ↻로 다시)'; } else render(); });
    } else if (view === 'saves') {
      const list = saves();
      P.innerHTML = hd('내 저장 목록') + `<div class="bd">${list.length ? list.map(s => { const u = LAB.upgrade(s.gene); return `<div class="card2 li" data-id="${s.id}"><img src="${portrait(s.gene.char)}" alt=""><div class="tx"><b>${esc(s.name)}${u.old ? '<span class="tag">구버전</span>' : ''}</b><span class="muted">${esc(chr(s.gene.char) ? chr(s.gene.char).name : s.gene.char)} · ${s.gens}세대 · ${esc(s.author || '이름 없음')} · ${s.created}</span></div></div>`; }).join('') : '<div class="muted" style="text-align:center;padding:30px 0">저장한 유전자가 없어요.<br>새 연구를 시작해 보세요.</div>'}<div class="msg">${esc(m)}</div></div>`;
      $('#lbBack').onclick = () => go('home'); P.querySelectorAll('.li').forEach(el => el.onclick = () => { S.detail = list.find(s => s.id === el.dataset.id); S.opp = S.detail.gene.char; go('detail'); });
    } else if (view === 'detail') {
      const d = S.detail; if (!d || !chr(d.gene.char)) return go('saves'); const u = LAB.upgrade(d.gene);
      P.innerHTML = hd(esc(d.name)) + `<div class="bd"><div class="card2"><b>${esc(chr(d.gene.char).name)}</b>${u.old ? `<span class="tag">구버전</span><div class="muted" style="margin-top:4px">캐릭터 버전 ${u.from} → ${u.to}. 새 항목은 기본값으로 채워 현재 버전에 적용해요.</div>` : ''}<div class="muted" style="margin-top:2px">${d.gens}세대 · ${esc(d.author || '이름 없음')} · ${d.created}</div></div>${bars(u.gene.p, G.defaults())}${d.state ? mapsNote(d.state) + contCard(d.gens) : '<div class="muted">이 저장은 이어하기 정보가 없어요. 아래 "다시 연구"로 이 배분에서 새로 진화할 수 있어요.</div>'}${oppSel()}${mapSel()}<button class="lb big" id="lbOnline">🌐 온라인에 등록 (왕위 쟁탈전)</button><div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb bad" id="lbDel">삭제</button><button class="lb" id="lbAgain">다시 연구</button><button class="lb go" id="lbPlay">한 판</button></div>`;
      bindGens(); bindMap(); if (d.state) $('#lbCont').onclick = () => contRun(d.state, d.id, d.name); $('#lbBack').onclick = () => go('saves');
      $('#lbPlay').onclick = () => playGene(u.gene, S.opp || d.gene.char);
      $('#lbOnline').onclick = () => openReg(u.gene, d.gens, d.name);
      $('#lbAgain').onclick = () => { S.char = u.gene.char; S.p = Object.assign({}, u.gene.p); S.base = G.defaults(); S.opp = S.char; go('alloc'); };
      $('#lbDel').onclick = () => { if ($('#lbDel').dataset.s) { save(LS_SAVES, saves().filter(s => s.id !== d.id)); S.msg = '삭제했어요'; go('saves'); } else { $('#lbDel').dataset.s = 1; $('#lbDel').textContent = '정말 삭제?'; } };
    }
    const hb = $('#lbHelp'); if (hb) hb.onclick = () => openTut(tutPageOf(view));
    const bd = P.querySelector('.bd'); if (bd) { bd.removeEventListener('scroll', tutOnScroll); bd.addEventListener('scroll', tutOnScroll, { passive: true }); }
    if (tut.on) schedulePlace();
  }
  function upd() { // 진행 중 화면 갱신 (전체를 다시 그리지 않음, 그래프는 1초에 한 번)
    if (view !== 'run' || !S.run) return; const R = S.run, N = R.until, g = R.state.gen, d = R.prog ? R.prog.done : 0, n = R.prog ? R.prog.n : LAB.POP;
    const e = id => $(id); if (!e('#lbGenTx')) return;
    e('#lbGenTx').textContent = `${Math.min(g + (running ? 1 : 0), N)} / ${N}세대`; e('#lbState').textContent = running ? '진화 중…' : R.status === 'paused' ? '⏸ 일시정지' : '';
    e('#lbBar').style.width = Math.min(100, (g + d / n) / N * 100) + '%'; const vl = running && R.prog && R.prog.val, tf = R.state.top && R.state.top.fit; e('#lbSub').textContent = vl ? `${g}세대 완료 · 최종 검증 중 ${d}/${n}후보 (새 상대·맵 ${LAB.VSETS * 2}판)` : `${g}세대 완료${running ? ` · 지금 ${d}/${n}배분` : ''}${tf != null ? ` · 1위 기본 AI 대비 ${sgn(tf)}` : ''}`;
    if (vl) e('#lbBar').style.width = '100%';
    const sp = R.ema || spd(), left = N - g, extra = valT(sp || 0);
    e('#lbEta').textContent = vl ? (sp ? `최종 검증 남은 시간 ${fmtT(extra * Math.max(0, 1 - d / Math.max(1, n)))} · 세대당 ${sp.toFixed(2)}초` : '최종 검증 중…') : running ? (R.ema && g > (R.started || 0) ? `남은 시간 ${fmtT(sp * left + extra)} (마지막 검증 포함) · 세대당 ${sp.toFixed(2)}초` : '속도를 재는 중…') : (sp ? `남은 시간 ${fmtT(sp * left + extra)} (일시정지 중, 마지막 검증 포함)` : '');
    e('#lbPause').textContent = running ? '⏸ 일시정지' : '▶ 이어서'; e('#lbMode').textContent = wMode ? '계산: ' + wMode + ' · 화면을 나가면 마지막 완료 세대를 저장하고 멈춰요' : ''; if (e('#lbMaps')) e('#lbMaps').innerHTML = mapsNote(R.state);
    const now = elapsed(); if (!running || now - lastGraph > 1000) { lastGraph = now; graph(e('#lbCv'), LAB.histView(R.state), g, R.state.h0, (R.state.ev || 1) >= 2); }
  }
  // 내 유전자로 한 판 (기본 아레나, 양쪽 AI 모드, 상대는 기본 AI)
  function playGene(gene, oppId, stage) {
    if (!window.startLabBattle) return; const u = LAB.upgrade(gene).gene;
    P.classList.add('hidden'); if (!window.startLabBattle(u.char, oppId || u.char, [u, null], stage || S.map || 'arena')) { P.classList.remove('hidden'); S.msg = '⚠ 시작하지 못했어요'; render(); }
  }

  // ---------- 튜토리얼 (코치마크: 실제 화면 강조 + 사진 단계). 처음 입장 때 자동, 홈의 ❓ 도움말·각 화면 ❓로 다시 보기. 버튼 바는 항상 44px로 화면에 고정 ----------
  const LS_TUT = 'psLabTut';
  const tutSeen = () => { try { return localStorage.getItem(LS_TUT) === '1'; } catch (e) { return true; } };
  const tutMark = () => { try { localStorage.setItem(LS_TUT, '1'); } catch (e) {} };
  const tut = { on: false, page: 0, snap: null };
  const tutPageOf = v => ({ home: 0, pick: 3, alloc: 4, run: 8, result: 10, saves: 10, detail: 10, rank: 13, reg: 13, regres: 13 }[v] || 0);
  const TUT_PAGES = [
    { h: '왜 이 연구소가 있나요?', view: 'home', hi: null, body: '같은 캐릭터라도, 연구한 사람에 따라 AI가 달라져요. 그래서 게임을 잘하는 고수 AI끼리 싸우는 모습도 볼 수 있어요. 실제 화면을 보면서 하나씩 알려 드릴게요.' },
    { h: '내 캐릭터와 육각형', view: 'home', hi: '.hm', body: '왼쪽에서 연구한 캐릭터가 돌고 있어요(들어올 때마다 바뀌어요). 오른쪽 위는 그 연구의 <b>승률</b>, 아래 육각형은 <b>명중·회피·이동력·생존력·적응력·우세도</b>예요. 승률이 높을수록 육각형의 바깥 테두리가 커져요. 연구가 없으면 비어 있어요.' },
    { h: '새 연구 시작', view: 'home', hi: '#lbNew', body: '먼저 <b>새 연구 시작</b>을 눌러, 어떤 캐릭터의 AI를 키울지 골랐어요.' },
    { h: '캐릭터 선택', view: 'pick', hi: 'pick-row', body: '연구할 캐릭터를 골라요. 고른 캐릭터의 AI만 이 연구에서 바뀌어요.' },
    { h: '포인트 분배', view: 'alloc', hi: '#lbSum', body: 'AI의 성격은 포인트 ' + G.ITEMS.length + '가지로 나눠요. 모두 합쳐 <b>' + G.TOTAL + '포인트</b>이고, 한 항목은 <b>0~12</b>예요. 기본값이면 지금 AI 모드와 같아요. 항목이 많아서, <b>아래를 스크롤하면 더 볼 수 있어요</b>.' },
    { h: '포인트 항목', view: 'alloc', hi: '.it[data-k="evade"]', body: '각 항목이 무엇을 바꾸는지는 이름 아래에 있어요. <b>+</b>와 <b>−</b>로 나눠 보세요. 아래를 스크롤하면 평타 노리기·대치 거리 같은 항목도 나와요.' },
    { h: '세대 수', view: 'alloc', hi: '#lbGens', body: '여러 배분을 만들어 싸워 보고, 잘한 것만 남겨 조금씩 바꿔 다음 세대를 만들어요. 한 번 반복하는 단위가 <b>세대</b>예요. 10부터 1000까지 고를 수 있어요. 처음엔 적은 수부터 시험해 보세요. 휴대전화에서는 세대가 많을수록 시간이 꽤 걸릴 수 있어요.' },
    { h: '진화 시작', view: 'alloc', hi: '#lbEvo', body: '준비되면 <b>진화 시작</b>을 누르세요. 시간이 걸릴 수 있어요.' },
    { h: '점수 그래프', view: 'home', hi: null, img: 'lab_run_graph', body: '진행 화면의 그래프예요. 점수는 같은 판에서 <b>기본 AI</b>보다 얼마나 잘했는지예요(점선 0 = 기본 AI와 같음). 노란 선은 여러 세대 동안 쌓인 1위의 점수, 파란 선은 그 세대 평균이에요. 끝나면 상위 후보를 처음 보는 상대·맵에서 다시 재서 진짜 1위를 골라요.' },
    { h: '평가 맵', view: 'home', hi: null, img: 'lab_run_maps', body: '평가할 때는 아레나만이 아니라, 일반 1대1 맵을 돌아가며 씁니다. 물이나 열차 같은 기믹이 있는 맵에서도 잘하도록 하기 위해서예요.' },
    { h: '저장하기', view: 'home', hi: null, img: 'lab_result_save', body: '결과가 마음에 들면 이 기기에 <b>저장</b>해 두세요. 진화 중에 화면을 나가도, 마지막에 끝난 세대까지는 보관돼요.' },
    { h: '이어서 진화하기', view: 'home', hi: null, img: 'lab_result_cont', body: '저장한 연구는 나중에 <b>이어서 진화</b>시킬 수 있어요. 개체군과 누적 세대는 그대로 이어져요. 점수 매기는 방식이 바뀐 옛 연구는, 그래프만 지금 세대부터 새로 그려요.' },
    { h: '한 판 시험', view: 'home', hi: null, img: 'lab_result_play', body: '저장한 AI나 방금 나온 결과로, 실제로 <b>한 판</b>을 볼 수 있어요. 상대와 시험 맵도 고를 수 있어요.' },
    { h: '온라인 등록과 왕위 쟁탈전', view: 'home', hi: null, img: ['lab_result_online', 'lab_king', 'lab_rank'], body: '키운 AI를 온라인에 등록할 수 있어요. 캐릭터마다 자리는 <b>3개</b>예요. 빈자리가 있으면 바로 1위가 되고, 자리가 차 있으면 1위와 한 판 붙어야 해요. 맵과 시드는 서버가 정하고, 서버가 직접 다시 돌려 공정하게 판정해요.' }
  ];
  function copyS() {
    return { view, wasRunning: running, char: S.char, p: Object.assign({}, S.p), base: Object.assign({}, S.base), gens: S.gens, opp: S.opp, map: S.map, name: S.name, run: S.run, result: S.result, detail: S.detail, srcId: S.srcId, msg: S.msg, rkChar: S.rkChar, rkOpp: S.rkOpp, reg: S.reg, regRes: S.regRes };
  }
  function putS(s) {
    S.char = s.char; S.p = s.p; S.base = s.base; S.gens = s.gens; S.opp = s.opp; S.map = s.map; S.name = s.name;
    S.run = s.run; S.result = s.result; S.detail = s.detail; S.srcId = s.srcId; S.msg = s.msg; S.rkChar = s.rkChar; S.rkOpp = s.rkOpp; S.reg = s.reg; S.regRes = s.regRes;
  }
  function beginTut() {
    if (tut.snap) return;
    const wasRunning = running; if (running) pauseJob();
    tut.snap = copyS(); tut.snap.wasRunning = wasRunning;
  }
  function applyPage(p) {
    if (tut.snap) putS(tut.snap);
    if ((p.view === 'pick' || p.view === 'alloc') && !S.char) { S.char = 'swordsman'; S.p = G.defaults(); S.base = G.defaults(); S.opp = 'swordsman'; }
  }
  const TBOX = document.createElement('div'); TBOX.id = 'labTut'; TBOX.className = 'hidden'; TBOX.setAttribute('role', 'dialog'); TBOX.setAttribute('aria-modal', 'true'); TBOX.setAttribute('aria-label', '진화 연구소 도움말');
  $('#stage').appendChild(TBOX);
  // 강조 상자 좌표: getBoundingClientRect 는 화면(스케일된) 픽셀. #stage 는 360×640 을 scale 하므로, 상자 위치는 스케일로 나눠 스테이지 CSS 픽셀로 넣어야 함.
  const stageScale = () => { const pr = TBOX.getBoundingClientRect(), w = TBOX.offsetWidth || 360; return w ? pr.width / w : 1; };
  const TUT_BAR_H = 44, TUT_EDGE = 8, TUT_GAP = 8, TUT_M = 6, TUT_CARD_MIN = 108;
  function hiEls() {
    const p = TUT_PAGES[tut.page];
    if (!p || !p.hi) return [];
    if (p.hi === 'pick-row') return Array.prototype.slice.call(P.querySelectorAll('.gr .ch'), 0, 4);
    const el = P.querySelector(p.hi);
    return el ? [el] : [];
  }
  function hiEl() { return hiEls()[0] || null; }
  function tutOnScroll() { if (tut.on) placeHi(); }
  let placeT = 0;
  function schedulePlace() { if (placeT) cancelAnimationFrame(placeT); placeT = requestAnimationFrame(() => { placeT = 0; if (tut.on) placeHi(); }); }
  function placeHi() {
    const hole = TBOX.querySelector('.labTutHole'), dim = TBOX.querySelector('.labTutDim');
    const card = TBOX.querySelector('.labTutCard'), bar = TBOX.querySelector('.tutBar');
    if (!card || !bar) return;
    const sc = stageScale(), SW = TBOX.offsetWidth || 360, SH = TBOX.offsetHeight || 640;
    const cw = Math.min(344, SW - TUT_M * 2), left = Math.max(TUT_M, (SW - cw) / 2);
    card.style.left = bar.style.left = left + 'px';
    card.style.width = bar.style.width = cw + 'px';
    bar.style.right = 'auto'; bar.style.height = TUT_BAR_H + 'px';
    const els = hiEls();
    let box = null;
    if (els.length && !P.classList.contains('hidden')) {
      const pr = TBOX.getBoundingClientRect();
      let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9, ok = false;
      for (let i = 0; i < els.length; i++) {
        const r = els[i].getBoundingClientRect();
        if (r.width <= 0 && r.height <= 0) continue;
        ok = true;
        const x = (r.left - pr.left) / sc - 5, y = (r.top - pr.top) / sc - 5, w = r.width / sc + 10, h = r.height / sc + 10;
        if (x < x1) x1 = x; if (y < y1) y1 = y; if (x + w > x2) x2 = x + w; if (y + h > y2) y2 = y + h;
      }
      if (ok) box = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
    }
    const barSlot = TUT_EDGE + TUT_BAR_H;
    let barTop = false;
    if (box) {
      const bottomConflict = box.y + box.h > SH - barSlot - TUT_CARD_MIN;
      const topConflict = box.y < barSlot + TUT_CARD_MIN;
      barTop = bottomConflict && !topConflict;
    }
    if (barTop) { bar.style.top = TUT_EDGE + 'px'; bar.style.bottom = 'auto'; }
    else { bar.style.bottom = TUT_EDGE + 'px'; bar.style.top = 'auto'; }
    const chrome = barSlot + TUT_GAP;
    let cardMax, cardTop = null, cardBottom = null;
    if (barTop) {
      cardTop = chrome; cardMax = SH - TUT_M - cardTop;
      if (box) {
        const roomAboveHi = box.y - TUT_GAP - cardTop, roomBelowHi = SH - TUT_M - (box.y + box.h + TUT_GAP);
        if (roomAboveHi >= TUT_CARD_MIN) cardMax = Math.min(cardMax, roomAboveHi);
        else if (roomBelowHi >= TUT_CARD_MIN) { cardTop = box.y + box.h + TUT_GAP; cardMax = roomBelowHi; }
      }
    } else {
      cardBottom = chrome; cardMax = SH - TUT_M - cardBottom;
      if (box) {
        const roomBelowHi = SH - cardBottom - TUT_GAP - (box.y + box.h), roomAboveHi = box.y - TUT_M - TUT_GAP;
        if (roomBelowHi >= TUT_CARD_MIN) cardMax = Math.min(cardMax, Math.max(TUT_CARD_MIN, roomBelowHi));
        else if (roomAboveHi >= TUT_CARD_MIN) { cardTop = TUT_M; cardBottom = null; cardMax = roomAboveHi; }
        else cardMax = Math.max(TUT_CARD_MIN, Math.min(cardMax, TUT_CARD_MIN + 24));
      }
    }
    if (cardMax < TUT_CARD_MIN) cardMax = Math.min(TUT_CARD_MIN, Math.max(72, SH - barSlot - TUT_M * 2));
    card.style.maxHeight = cardMax + 'px';
    if (cardTop != null) { card.style.top = cardTop + 'px'; card.style.bottom = 'auto'; }
    else { card.style.bottom = cardBottom + 'px'; card.style.top = 'auto'; }
    const cH = Math.min(cardMax, card.offsetHeight || cardMax);
    const cY = cardTop != null ? cardTop : SH - (cardBottom || 0) - cH;
    const cB = cY + cH;
    const barY = barTop ? TUT_EDGE : SH - TUT_EDGE - TUT_BAR_H, barB = barY + TUT_BAR_H;
    if (box) {
      if (box.x < TUT_M) { box.w -= TUT_M - box.x; box.x = TUT_M; }
      if (box.y < TUT_M) { box.h -= TUT_M - box.y; box.y = TUT_M; }
      if (box.x + box.w > SW - TUT_M) box.w = SW - TUT_M - box.x;
      if (box.y + box.h > SH - TUT_M) box.h = SH - TUT_M - box.y;
      const by0 = barY - TUT_GAP, by1 = barB + TUT_GAP;
      if (box.y < by1 && box.y + box.h > by0) {
        if (barTop) { if (box.y < by1) { box.h -= by1 - box.y; box.y = by1; } }
        else if (box.y + box.h > by0) box.h = by0 - box.y;
      }
      if (box.y < cB && box.y + box.h > cY) {
        const keepTop = cY - box.y, keepBot = box.y + box.h - cB;
        if (keepTop >= keepBot && keepTop >= 8) box.h = keepTop;
        else if (keepBot >= 8) { box.h = keepBot; box.y = cB; }
        else box.h = 0;
      }
      if (box.w < 8 || box.h < 8) box = null;
    }
    if (box) {
      hole.classList.remove('hidden'); if (dim) dim.classList.add('hidden');
      Object.assign(hole.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
    } else {
      hole.classList.add('hidden'); if (dim) dim.classList.remove('hidden');
    }
  }
  function scrollHi() {
    const els = hiEls(), el = els[0], bd = P.querySelector('.bd'); if (!el) return;
    const er = el.getBoundingClientRect(), box = (bd || TBOX).getBoundingClientRect();
    const vis = Math.min(er.bottom, box.bottom) - Math.max(er.top, box.top);
    if (vis < Math.min(er.height, box.height) * 0.4) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function tutImgs(p) {
    const list = !p.img ? [] : (Array.isArray(p.img) ? p.img : [p.img]);
    return list.map(n => `<div class="tutFig"><img src="${typeof assetV === 'function' ? assetV('assets/tutorial/' + n + '.webp') : 'assets/tutorial/' + n + '.webp'}" alt=""></div>`).join('');
  }
  function drawTut() {
    const PGS = TUT_PAGES, i = tut.page, p = PGS[i], last = i === PGS.length - 1;
    TBOX.innerHTML = `<div class="labTutDim"></div><div class="labTutHole hidden"></div><div class="labTutCard"><div class="tutTop">진화 연구소 도움말 ${i + 1} / ${PGS.length} · Esc 또는 바깥을 두 번 눌러 닫기</div><h3>${p.h}</h3><div class="tutMid"><div class="tutBody">${p.body}</div>${tutImgs(p)}</div><div class="tutDots">${PGS.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('')}</div></div><div class="tutBar"><button type="button" class="tutPrev"${i ? '' : ' style="visibility:hidden"'}>이전</button><button type="button" class="tutSkip">건너뛰기</button><button type="button" class="tutNext">${last ? (tutSeen() ? '닫기' : '시작하기') : '다음'}</button></div>`;
    const card = TBOX.querySelector('.labTutCard'); card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
    TBOX.querySelector('.tutPrev').onclick = () => { if (tut.page > 0) { tut.page--; showTutPage(); } };
    TBOX.querySelector('.tutNext').onclick = () => { if (tut.page < PGS.length - 1) { tut.page++; showTutPage(); } else closeTut(true); };
    TBOX.querySelector('.tutSkip').onclick = () => closeTut(true);
  }
  function showTutPage() {
    const p = TUT_PAGES[tut.page]; applyPage(p); view = p.view; render(); drawTut();
    scrollHi(); schedulePlace(); requestAnimationFrame(() => { scrollHi(); placeHi(); });
  }
  function openTut(page) {
    beginTut(); tut.on = true; tut.page = Math.max(0, Math.min(TUT_PAGES.length - 1, page | 0));
    TBOX.classList.remove('hidden'); showTutPage();
  }
  function closeTut(done, opt) {
    const snap = tut.snap, resume = !(opt && opt.resume === false) && snap && snap.wasRunning;
    tut.on = false; tut.snap = null;
    TBOX.classList.add('hidden');
    if (snap) { view = snap.view; putS(snap); }
    render();
    if (resume) startJob();
    if (done) tutMark();
  }
  let tutTapAt = 0;
  TBOX.addEventListener('pointerdown', ev => {
    if (!tut.on) return;
    if (ev.target.closest('.tutBar, .labTutCard, button')) { tutTapAt = 0; return; }
    const now = Date.now();
    if (now - tutTapAt < 450) { tutTapAt = 0; closeTut(true); }
    else tutTapAt = now;
  });
  addEventListener('keydown', ev => {
    if (!tut.on) return;
    if (ev.key === 'Escape') { ev.preventDefault(); closeTut(true); }
  });

  const tutRelayout = () => { if (tut.on) schedulePlace(); };
  addEventListener('resize', tutRelayout);
  if (window.visualViewport) visualViewport.addEventListener('resize', tutRelayout);
  addEventListener('orientationchange', () => setTimeout(tutRelayout, 200));

  function leave() { homeSeen = false; stopSpin(); stopAnim(); closeTut(false, { resume: false }); if (running) pauseJob(); P.classList.add('hidden'); $('#select').classList.remove('hidden'); }
  function open() { homeSeen = false; if (window.leaveLab) window.leaveLab(); $('#select').classList.add('hidden'); P.classList.remove('hidden'); view = S.run ? 'run' : (view === 'rank' || view === 'regres') ? view : 'home'; render(); if (!tutSeen() && view === 'home') setTimeout(() => { if (!tutSeen() && view === 'home' && !P.classList.contains('hidden') && !tut.on) openTut(0); }, 200); } // 랭킹·등록 결과에서 대결하고 돌아오면 그 화면으로. 처음 입장이면 튜토리얼
  const ent = document.createElement('button'); ent.id = 'labEnter'; ent.type = 'button'; ent.innerHTML = '<span class="ic">🧬</span><span class="lb">진화 연구소</span>';
  $('#select').appendChild(ent); ent.onclick = open;
  window.LAB_UI = { spinning: () => !!spinRaf, animating: () => !!animRaf, previewHomeAnim: k => { stopAnim(); const st = homeCur && homeCur.study && homeCur.study.stats, kk = Math.max(0, Math.min(1, +k || 0)); if (!st) { drawHex($('#hmHex'), null); return null; } drawHex($('#hmHex'), kk >= 1 ? st : scaleStats(st, 1 - Math.pow(1 - kk, 3))); const w = $('#hmWinN'); if (w) w.textContent = Math.round(st.win * kk) + '%'; return { k: kk, win: Math.round(st.win * kk) }; }, showHomeChar: id => { if (!chr(id)) return false; homeCur = { id, study: homeCur && homeCur.id === id ? homeCur.study : null }; homeSeen = true; if (view === 'home' && $('#hmCv')) { const n = document.querySelector('#lab .hmN'); if (n) n.textContent = chr(id).name; startSpin($('#hmCv'), id); } return true; }, open, leave, state: () => S, view: () => view, go, openTut, tutPage: () => tut.on ? tut.page : -1, tutPages: () => TUT_PAGES, tutMeasure };
  function tutMeasure() {
    const p = TUT_PAGES[tut.page], hole = TBOX.querySelector('.labTutHole'), el = hiEl(), sc = stageScale();
    const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, cssH: e.offsetHeight, cssW: e.offsetWidth }; };
    const hr = box(hole && !hole.classList.contains('hidden') ? hole : null), tr = box(el);
    const btns = {};
    ['tutPrev', 'tutSkip', 'tutNext'].forEach(c => { const e = TBOX.querySelector('.' + c); btns[c] = e ? box(e) : null; });
    return { page: tut.page, title: p ? p.h : '', view, hi: p && p.hi, img: p && p.img || null, scale: sc, hole: hr, target: tr, stage: box(TBOX), bar: box(TBOX.querySelector('.tutBar')), buttons: btns };
  }

})();

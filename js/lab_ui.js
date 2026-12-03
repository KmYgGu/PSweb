// ===== 진화 연구소 화면 (t355u, DOM 전용; 코어는 js/lab_core.js, AI 점수는 js/aimode.js) =====
// 흐름: 홈 → 캐릭터 선택 → 포인트 분배 → 진화 실행 → 결과(저장·한 판) / 내 저장 목록. 터치 버튼은 높이 44px 이상.
(function () {
  if (typeof document === 'undefined' || !window.LAB) return;
  const $ = s => document.querySelector(s), G = AIMODE.GENE, IT = G.ITEMS, LS_SAVES = 'psLabGenes', LS_RUN = 'psLabRun';
  const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const chr = id => CHARACTERS.find(c => c.id === id);
  const css = document.createElement('style'); css.textContent = `
#select .extrabtns{flex-wrap:wrap}
#select .extrabtns .rpload{flex:1 1 44%}
#select .extrabtns #labEnter{background:#3c3358;border-color:#7a62b8;color:#eadcff}
#lab{position:absolute;inset:0;z-index:30;background:#161824;display:flex;flex-direction:column;color:#c9cee0;font-size:13px;overflow:hidden}
#lab.hidden{display:none}
#lab .hd{flex:none;display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid #2a2f44;min-height:52px}
#lab .hd .tt{flex:1;min-width:0;font-size:15px;font-weight:bold;color:#e2ccff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lab .bd{flex:1 1 0;min-height:0;overflow-y:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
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
#lab .it{display:flex;align-items:center;gap:6px;background:#1f2335;border:1px solid #2f3550;border-radius:8px;padding:5px 6px}
#lab .it .nm{flex:1;min-width:0}
#lab .it .nm b{display:block;font-size:13px;color:#e8ebf7}
#lab .it .nm span{display:block;font-size:11px;color:#8a90a8;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#lab .it .v{width:30px;text-align:center;font-size:17px;font-weight:bold;color:#ffe27a}
#lab .it .v.d{color:#9fd2ff}
#lab .bar{height:5px;border-radius:3px;background:#2b3048;margin-top:3px;overflow:hidden}
#lab .bar i{display:block;height:100%;background:#8f6be0}
#lab .pm{width:44px;height:44px;font-size:22px;padding:0}
#lab .sum{font-size:15px;font-weight:bold;text-align:center;padding:6px;border-radius:8px;background:#232840}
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
`; document.head.appendChild(css);
  const P = document.createElement('div'); P.id = 'lab'; P.className = 'hidden'; $('#stage').appendChild(P);

  // ---------- 상태 ----------
  let view = 'home', S = { char: null, p: G.defaults(), base: G.defaults(), gens: 10, opp: null, name: '', author: load('psLabAuthor', ''), run: null, result: null, detail: null, msg: '' };
  let W = undefined, wMode = '', mainCtl = null, resumeOnShow = false, running = false, wantResult = false;
  const saves = () => load(LS_SAVES, []);
  const ver = () => window.APP_VERSION || '';
  const sum = p => IT.reduce((s, it) => s + p[it.id], 0);

  // ---------- 계산 실행: 웹 워커 → 안 되면 메인 스레드에서 나눠 돌림 ----------
  function scriptList() {
    return [...document.scripts].map(s => s.src).filter(u => u && !/(^|\/)(main|escape_ui|escape_net|escape_config|sfxchar2?|lab_ui)\.js(\?|$)/.test(u));
  }
  function ensureWorker() {
    if (W !== undefined) return W ? W.ready : Promise.resolve(null);
    let w; try { w = new Worker('js/lab_worker.js' + (ver() ? '?v=' + ver() : '')); } catch (e) { W = null; wMode = '화면에서 나눠 계산'; return Promise.resolve(null); }
    const rec = { w, ready: null }; W = rec;
    rec.ready = new Promise(res => {
      const bad = () => { if (W === rec) { W = null; wMode = '화면에서 나눠 계산'; } try { w.terminate(); } catch (e) {} res(null); };
      const t = setTimeout(bad, 25000);
      w.onmessage = e => { if (e.data.type === 'ready') { clearTimeout(t); wMode = '백그라운드 계산 (워커)'; res(w); } else if (e.data.type === 'fail') { clearTimeout(t); bad(); } };
      w.onerror = () => { clearTimeout(t); bad(); };
      w.postMessage({ type: 'init', scripts: scriptList() });
    });
    return rec.ready;
  }
  async function startJob() {
    const R = S.run; if (!R || running) return; running = true; R.status = 'running'; R.prog = R.prog || { done: 0, n: LAB.POP }; render();
    const w = await ensureWorker();
    const on = e => {
      if (e.type === 'prog') { R.prog = { done: e.done, n: e.n }; upd(); }
      else if (e.type === 'gen') { R.state = e.state; R.prog = { done: 0, n: LAB.POP }; save(LS_RUN, { state: R.state, until: R.until, name: R.name }); upd(); }
      else if (e.type === 'done') { R.state = e.state; running = false; R.status = 'done'; finish(); }
      else if (e.type === 'paused') { running = false; R.status = 'paused'; save(LS_RUN, { state: R.state, until: R.until }); if (wantResult) { wantResult = false; finish(); } else if (view === 'run') render(); }
      else if (e.type === 'fail') { running = false; if (w && W) { try { W.w.terminate(); } catch (x) {} W = null; wMode = '화면에서 나눠 계산'; startJob(); } else { R.status = 'paused'; S.msg = '계산 오류: ' + e.error; render(); } }
    };
    if (w) { w.onmessage = ev => on(ev.data); w.onerror = () => on({ type: 'fail', error: '워커 오류' }); w.postMessage({ type: 'run', state: R.state, until: R.until }); }
    else { mainCtl = { pause: false }; LAB.run(R.state, R.until, on, mainCtl).catch(err => on({ type: 'fail', error: String((err && err.message) || err) })); }
  }
  function pauseJob(thenResult) {
    if (thenResult) wantResult = true;
    if (!running) { if (thenResult) { wantResult = false; finish(); } return; }
    if (W && W.w && wMode.indexOf('워커') >= 0) W.w.postMessage({ type: 'pause' }); else if (mainCtl) mainCtl.pause = true;
  }
  function finish() { // 마지막 완료 세대의 1위 유전자로 결과
    const R = S.run, st = R.state; S.result = { gene: LAB.makeGene(st.char, st.top.p), gens: st.gen, hist: st.hist, fit: st.top.fit };
    S.name = S.name || `${chr(st.char).name} ${st.gen}세대`; save(LS_RUN, null); S.run = null; go('result');
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (running) { resumeOnShow = true; pauseJob(); } }
    else if (resumeOnShow && S.run && view === 'run') { resumeOnShow = false; startJob(); }
  });
  addEventListener('pagehide', () => { if (running) pauseJob(); });

  // ---------- 그리기 ----------
  const portrait = id => { try { return Sprites.get(chr(id)).portrait; } catch (e) { return ''; } };
  const bars = (p, base) => IT.map(it => { const d = base ? p[it.id] - base[it.id] : 0; return `<div class="it"><div class="nm"><b>${it.name}</b><div class="bar"><i style="width:${p[it.id] / G.MAX * 100}%"></i></div></div><div class="v${d ? ' d' : ''}">${p[it.id]}</div><div class="muted" style="width:34px;text-align:right">${d > 0 ? '+' + d : d < 0 ? d : ''}</div></div>`; }).join('');
  const oppSel = () => `<div><div class="muted" style="margin-bottom:4px">상대 (기본 AI로 움직여요)</div><select id="lbOpp">${CHARACTERS.map(c => `<option value="${c.id}"${c.id === (S.opp || S.char || (S.detail && S.detail.gene.char)) ? ' selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>`;
  function graph(cv, hist) {
    const x = cv.getContext('2d'), w = cv.width, h = cv.height; x.clearRect(0, 0, w, h); x.fillStyle = '#12141f'; x.fillRect(0, 0, w, h);
    const L = 34, T = 10, R = w - 8, B = h - 20; x.strokeStyle = '#2a2f44'; x.fillStyle = '#8a90a8'; x.font = '11px sans-serif'; x.lineWidth = 1;
    let lo = -100, hi = 150; if (hist.length) { lo = Math.min(...hist.map(q => Math.min(q.avg, q.best))); hi = Math.max(...hist.map(q => Math.max(q.avg, q.best))); const m = Math.max(10, (hi - lo) * 0.15); lo -= m; hi += m; }
    const X = i => L + (hist.length > 1 ? i / (hist.length - 1) : 0.5) * (R - L), Y = v => B - (v - lo) / (hi - lo) * (B - T);
    for (let k = 0; k <= 2; k++) { const v = lo + (hi - lo) * k / 2, y = Y(v); x.beginPath(); x.moveTo(L, y); x.lineTo(R, y); x.stroke(); x.fillText(Math.round(v), 2, y + 4); }
    x.fillText('세대', R - 26, h - 4); if (!hist.length) { x.fillText('첫 세대가 끝나면 그래프가 그려져요', L + 10, h / 2); return; }
    const line = (key, col) => { x.strokeStyle = col; x.lineWidth = 2; x.beginPath(); hist.forEach((q, i) => { const px = X(i), py = Y(q[key]); i ? x.lineTo(px, py) : x.moveTo(px, py); }); x.stroke(); x.fillStyle = col; hist.forEach((q, i) => { x.beginPath(); x.arc(X(i), Y(q[key]), 3, 0, 7); x.fill(); }); };
    line('avg', '#6fb6ff'); line('best', '#ffd24a');
    x.font = '11px sans-serif'; x.fillStyle = '#ffd24a'; x.fillText('● 최고', L + 4, T + 8); x.fillStyle = '#6fb6ff'; x.fillText('● 평균', L + 50, T + 8);
  }
  const hd = (title, back) => `<div class="hd"><button class="lb" id="lbBack" aria-label="뒤로">←</button><span class="tt">${title}</span>${back || ''}</div>`;
  function go(v) { view = v; render(); }
  function render() {
    const m = S.msg; S.msg = '';
    if (view === 'home') {
      const run = load(LS_RUN, null), n = saves().length;
      P.innerHTML = hd('🧬 진화 연구소') + `<div class="bd"><div class="card2"><b style="color:#e2ccff">같은 캐릭터, 다른 연구</b><div class="muted" style="margin-top:4px">AI의 성격을 포인트로 나누고, 세대를 반복해 내 입맛대로 캐릭터를 키워요. 기본 포인트면 지금 AI 모드와 똑같이 움직여요.</div></div>
        ${run ? `<button class="lb go big" id="lbResume">▶ 진행 중인 연구 이어하기<br><span style="font-size:11px;font-weight:normal">${esc(chr(run.state.char).name)} · ${run.state.gen}/${run.until}세대</span></button>` : ''}
        <button class="lb ok big" id="lbNew">새 연구 시작</button><button class="lb big" id="lbSaves">내 저장 목록 (${n})</button><button class="lb big" disabled>온라인 캐릭터 · 준비 중</button><div class="msg">${esc(m)}</div></div>`;
      $('#lbBack').onclick = leave; $('#lbNew').onclick = () => go('pick'); $('#lbSaves').onclick = () => go('saves');
      if (run) $('#lbResume').onclick = () => { S.run = { state: run.state, until: run.until, status: 'paused', prog: { done: 0, n: LAB.POP } }; S.char = run.state.char; go('run'); startJob(); };
    } else if (view === 'pick') {
      P.innerHTML = hd('캐릭터 선택') + `<div class="bd"><div class="muted">연구할 캐릭터를 골라요.</div><div class="gr">${CHARACTERS.map(c => `<div class="ch" data-id="${c.id}"><img src="${portrait(c.id)}" alt=""><div class="n">${esc(c.name)}</div></div>`).join('')}</div></div>`;
      $('#lbBack').onclick = () => go('home'); P.querySelectorAll('.ch').forEach(el => el.onclick = () => { S.char = el.dataset.id; S.p = G.defaults(); S.base = G.defaults(); S.opp = S.char; S.name = ''; go('alloc'); });
    } else if (view === 'alloc') {
      const t = sum(S.p), ok = t === G.TOTAL, c = chr(S.char);
      P.innerHTML = hd(`${esc(c.name)} · 포인트 분배`) + `<div class="bd"><div class="sum ${ok ? 'ok' : 'no'}" id="lbSum">${ok ? '총합 40/40 · 준비 완료' : `총합 ${t}/40 · ${t > 40 ? t - 40 + '포인트 줄이세요' : 40 - t + '포인트 남았어요'}`}</div>
        ${IT.map(it => `<div class="it" data-k="${it.id}"><div class="nm"><b>${it.name}</b><span>${esc(it.desc)}</span><div class="bar"><i style="width:${S.p[it.id] / G.MAX * 100}%"></i></div></div><button class="lb pm" data-d="-1" ${S.p[it.id] <= G.MIN ? 'disabled' : ''}>−</button><div class="v${S.p[it.id] !== it.def ? ' d' : ''}">${S.p[it.id]}</div><button class="lb pm" data-d="1" ${S.p[it.id] >= G.MAX || t >= G.TOTAL ? 'disabled' : ''}>+</button></div>`).join('')}
        <div><div class="muted" style="margin-bottom:4px">진화 세대 수</div><select id="lbGens">${[3, 5, 10, 20, 30].map(n => `<option value="${n}"${n === S.gens ? ' selected' : ''}>${n}세대</option>`).join('')}</select></div>${oppSel()}<div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb" id="lbReset">기본값</button><button class="lb" id="lbTest" ${ok ? '' : 'disabled'}>시험전</button><button class="lb go" id="lbEvo" ${ok ? '' : 'disabled'}>진화 시작</button></div>`;
      $('#lbBack').onclick = () => go('pick');
      P.querySelectorAll('.it[data-k]').forEach(row => row.querySelectorAll('.pm').forEach(b => b.onclick = () => { const k = row.dataset.k, d = +b.dataset.d, v = S.p[k] + d; if (v < G.MIN || v > G.MAX || (d > 0 && sum(S.p) >= G.TOTAL)) return; S.p[k] = v; render(); }));
      $('#lbReset').onclick = () => { S.p = G.defaults(); render(); }; $('#lbGens').onchange = e => { S.gens = +e.target.value; }; $('#lbOpp').onchange = e => { S.opp = e.target.value; };
      $('#lbTest').onclick = () => playGene(LAB.makeGene(S.char, S.p), S.opp || S.char);
      $('#lbEvo').onclick = () => { S.base = Object.assign({}, S.p); const seed = (Math.random() * 4294967296) >>> 0; S.run = { state: LAB.start(S.char, S.p, seed), until: S.gens, status: 'idle', prog: { done: 0, n: LAB.POP } }; S.name = ''; save(LS_RUN, { state: S.run.state, until: S.run.until }); go('run'); startJob(); };
    } else if (view === 'run') {
      const R = S.run; if (!R) return go('home'); const c = chr(R.state.char), N = R.until, g = R.state.gen;
      P.innerHTML = hd(`${esc(c.name)} · 진화 중`) + `<div class="bd"><div class="row" style="justify-content:space-between"><b style="font-size:16px;color:#e2ccff" id="lbGenTx"></b><span class="muted" id="lbState"></span></div><div class="pbar"><i id="lbBar"></i></div><div class="muted" id="lbSub"></div>
        <canvas id="lbCv" width="320" height="170"></canvas><div class="muted">점수 = (내 체력% − 상대 체력%)×100, 이기면 +50. 한 세대 = 8개체 × 2판(최대 20초).</div><div class="muted" id="lbMode"></div><div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb" id="lbPause"></button><button class="lb bad" id="lbStop">그만두고 결과 보기</button></div>`;
      $('#lbBack').onclick = () => { if (running) pauseJob(); go('home'); };
      $('#lbPause').onclick = () => { if (running) pauseJob(); else startJob(); };
      $('#lbStop').onclick = () => pauseJob(true); upd();
    } else if (view === 'result') {
      const r = S.result, c = chr(r.gene.char);
      P.innerHTML = hd(`${esc(c.name)} · 연구 결과`) + `<div class="bd"><div class="card2"><b style="color:#ffe27a">${r.gens}세대 · 최종 1위 유전자</b>${r.fit != null ? `<span class="muted"> (점수 ${r.fit})</span>` : ''}<div class="muted" style="margin-top:2px">내가 나눈 배분에서 달라진 점이 오른쪽에 표시돼요.</div></div>
        ${bars(r.gene.p, S.base)}<canvas id="lbCv" width="320" height="130"></canvas>
        <div><div class="muted" style="margin-bottom:4px">이름</div><input type="text" id="lbName" maxlength="20" value="${esc(S.name)}"></div><div><div class="muted" style="margin-bottom:4px">만든 사람</div><input type="text" id="lbAuthor" maxlength="12" value="${esc(S.author)}" placeholder="내 이름"></div>${oppSel()}<div class="msg">${esc(m)}</div></div>
        <div class="ft" style="flex-wrap:wrap"><button class="lb ok" id="lbSave" style="flex-basis:40%">저장</button><button class="lb go" id="lbPlay" style="flex-basis:50%">이 캐릭터로 한 판</button><button class="lb" id="lbRe" style="flex-basis:40%">배분 다시</button><button class="lb" id="lbHome" style="flex-basis:20%">홈</button><button class="lb" disabled style="flex-basis:100%;min-height:36px;font-size:12px">온라인에 등록 · 준비 중</button></div>`;
      graph($('#lbCv'), r.hist); $('#lbBack').onclick = () => go('home'); $('#lbHome').onclick = () => go('home');
      $('#lbName').oninput = e => { S.name = e.target.value; }; $('#lbAuthor').oninput = e => { S.author = e.target.value; }; $('#lbOpp').onchange = e => { S.opp = e.target.value; };
      $('#lbSave').onclick = () => { const list = saves(); list.unshift({ id: Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36), name: (S.name || '이름 없는 연구').slice(0, 20), author: (S.author || '').slice(0, 12), gene: r.gene, gens: r.gens, fit: r.fit, created: new Date().toISOString().slice(0, 10) }); save('psLabAuthor', S.author); if (save(LS_SAVES, list.slice(0, 40))) { S.msg = '✔ 이 기기에 저장했어요 (내 저장 목록)'; } else S.msg = '⚠ 저장 공간이 부족해요'; render(); };
      $('#lbPlay').onclick = () => playGene(r.gene, S.opp || r.gene.char);
      $('#lbRe').onclick = () => { S.char = r.gene.char; S.p = Object.assign({}, r.gene.p); S.base = G.defaults(); go('alloc'); };
    } else if (view === 'saves') {
      const list = saves();
      P.innerHTML = hd('내 저장 목록') + `<div class="bd">${list.length ? list.map(s => { const u = LAB.upgrade(s.gene); return `<div class="card2 li" data-id="${s.id}"><img src="${portrait(s.gene.char)}" alt=""><div class="tx"><b>${esc(s.name)}${u.old ? '<span class="tag">구버전</span>' : ''}</b><span class="muted">${esc(chr(s.gene.char) ? chr(s.gene.char).name : s.gene.char)} · ${s.gens}세대 · ${esc(s.author || '이름 없음')} · ${s.created}</span></div></div>`; }).join('') : '<div class="muted" style="text-align:center;padding:30px 0">저장한 유전자가 없어요.<br>새 연구를 시작해 보세요.</div>'}<div class="msg">${esc(m)}</div></div>`;
      $('#lbBack').onclick = () => go('home'); P.querySelectorAll('.li').forEach(el => el.onclick = () => { S.detail = list.find(s => s.id === el.dataset.id); S.opp = S.detail.gene.char; go('detail'); });
    } else if (view === 'detail') {
      const d = S.detail; if (!d || !chr(d.gene.char)) return go('saves'); const u = LAB.upgrade(d.gene);
      P.innerHTML = hd(esc(d.name)) + `<div class="bd"><div class="card2"><b>${esc(chr(d.gene.char).name)}</b>${u.old ? `<span class="tag">구버전</span><div class="muted" style="margin-top:4px">캐릭터 버전 ${u.from} → ${u.to}. 새 항목은 기본값으로 채워 현재 버전에 적용해요.</div>` : ''}<div class="muted" style="margin-top:2px">${d.gens}세대 · ${esc(d.author || '이름 없음')} · ${d.created}</div></div>${bars(u.gene.p, G.defaults())}${oppSel()}<div class="msg">${esc(m)}</div></div>
        <div class="ft"><button class="lb bad" id="lbDel">삭제</button><button class="lb" id="lbAgain">다시 연구</button><button class="lb go" id="lbPlay">한 판</button></div>`;
      $('#lbBack').onclick = () => go('saves'); $('#lbOpp').onchange = e => { S.opp = e.target.value; };
      $('#lbPlay').onclick = () => playGene(u.gene, S.opp || d.gene.char);
      $('#lbAgain').onclick = () => { S.char = u.gene.char; S.p = Object.assign({}, u.gene.p); S.base = G.defaults(); S.opp = S.char; go('alloc'); };
      $('#lbDel').onclick = () => { if ($('#lbDel').dataset.s) { save(LS_SAVES, saves().filter(s => s.id !== d.id)); S.msg = '삭제했어요'; go('saves'); } else { $('#lbDel').dataset.s = 1; $('#lbDel').textContent = '정말 삭제?'; } };
    }
  }
  function upd() { // 진행 중 화면 갱신 (전체를 다시 그리지 않음)
    if (view !== 'run' || !S.run) return; const R = S.run, N = R.until, g = R.state.gen, d = R.prog ? R.prog.done : 0, n = R.prog ? R.prog.n : LAB.POP;
    const e = id => $(id); if (!e('#lbGenTx')) return;
    e('#lbGenTx').textContent = `${Math.min(g + (running ? 1 : 0), N)} / ${N}세대`; e('#lbState').textContent = running ? '진화 중…' : R.status === 'paused' ? '⏸ 일시정지' : '';
    e('#lbBar').style.width = Math.min(100, (g + d / n) / N * 100) + '%'; e('#lbSub').textContent = `${g}세대 완료${running ? ` · 지금 ${d}/${n}개체` : ''}${R.state.top && R.state.top.fit != null ? ` · 최고 ${R.state.top.fit}` : ''}`;
    e('#lbPause').textContent = running ? '⏸ 일시정지' : '▶ 이어서'; e('#lbMode').textContent = wMode ? '계산: ' + wMode + ' · 화면을 나가면 마지막 완료 세대를 저장하고 멈춰요' : '';
    graph(e('#lbCv'), R.state.hist);
  }
  // 내 유전자로 한 판 (기본 아레나, 양쪽 AI 모드, 상대는 기본 AI)
  function playGene(gene, oppId) {
    if (!window.startLabBattle) return; const u = LAB.upgrade(gene).gene;
    P.classList.add('hidden'); if (!window.startLabBattle(u.char, oppId || u.char, [u, null])) { P.classList.remove('hidden'); S.msg = '⚠ 시작하지 못했어요'; render(); }
  }
  function leave() { if (running) pauseJob(); P.classList.add('hidden'); $('#select').classList.remove('hidden'); }
  function open() { if (window.leaveLab) window.leaveLab(); $('#select').classList.add('hidden'); P.classList.remove('hidden'); view = S.run ? 'run' : 'home'; render(); }
  const ent = document.createElement('button'); ent.id = 'labEnter'; ent.className = 'rpload'; ent.type = 'button'; ent.textContent = '🧬 진화 연구소';
  const after = $('#escEnter') || $('#rpLoad'); after.after(ent); ent.onclick = open;
  window.LAB_UI = { open, leave, state: () => S, view: () => view, go };
})();

/* UI / 화면 흐름 / 메인 루프 */
(() => {
  const $ = s => document.querySelector(s);

  // ---------- 버전 표시 + 새 버전 확인 (js/version.js · tools/bump_version.cjs) ----------
  // 메인 화면 제목 옆 작은 글자. 웹(http/https)에서는 version.json 을 캐시 없이 한 번 읽어, 지금 실행 중인 것보다 새 버전이 올라가 있으면
  // (= index.html 이 브라우저 캐시의 예전 것) 주소에 ?_v=새버전 을 붙여 한 번만 새로고침 → 새 index.html · 새 ?v= 스크립트를 받음.
  // 반복 방지: 같은 버전으로는 탭마다 한 번만 시도 (sessionStorage). 화면을 이미 누른 뒤나 메인 화면이 아니면 새로고침하지 않음. file:// · 오프라인은 아무것도 안 함
  const APPV = window.APP_VERSION || '';
  { const el = $('#appVer'); if (el && APPV) el.textContent = 'v' + APPV; }
  (() => {
    if (!APPV || !/^https?:$/.test(location.protocol) || !window.fetch) return;
    try { const q = new URLSearchParams(location.search); if (q.has('_v')) { q.delete('_v'); const qs = q.toString(); history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } } catch (e) { /* 주소 정리 실패는 무시 */ }
    let touched = false; const mark = () => { touched = true; };
    for (const k of ['pointerdown', 'keydown', 'touchstart']) addEventListener(k, mark, { once: true, capture: true, passive: true });
    const num = v => String(v).split(/[.-]/).map(x => parseInt(x, 10) || 0);
    const newer = (a, b) => { const A = num(a), B = num(b); for (let i = 0; i < Math.max(A.length, B.length); i++) { const d = (A[i] || 0) - (B[i] || 0); if (d) return d > 0; } return false; };
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => {
      const nv = j && typeof j.version === 'string' ? j.version : null;
      if (!nv || !newer(nv, APPV)) return;
      const sel = $('#select'); if (touched || !sel || sel.classList.contains('hidden')) return;
      const K = 'psweb.verReload';
      try { if (sessionStorage.getItem(K) === nv) return; sessionStorage.setItem(K, nv); } catch (e) { return; } // 저장 불가 환경은 반복 위험 → 새로고침 안 함
      const q = new URLSearchParams(location.search); q.set('_v', nv);
      location.replace(location.pathname + '?' + q.toString() + location.hash);
    }).catch(() => { /* 오프라인 등: 지금 버전 그대로 */ });
  })();
  const stage = $('#stage'), cv = $('#cv'), ctx = cv.getContext('2d'), cvTop = $('#cvTop'), ctxTop = cvTop.getContext('2d'), hudEl = $('#hud');
  const RES = 2; // 내부 해상도 배율 (글자 선명도)

  // PC 넓은 화면 (폭 900px 이상, 전투 중): 왼쪽 전투 맵(캔버스 y 64~560 구간) + 오른쪽 세로 패널(HUD·로그·버튼). 폰 화면은 그대로
  // 넓은 배치로 맵이 더 크게 보일 때만 켬 (세로로 긴 태블릿은 기존 세로 화면). 동영상 녹화 중에는 기존 배치로 돌려 녹화 화면이 바뀌지 않게 함
  const WB = { w: 680, h: 496, cy: 64, hudH: 110, botTop: 540 }; // 무대 크기(논리 px), 캔버스 위쪽 자르기, 폰 배치의 HUD 높이·하단 UI 위치
  let wideOn = false, recHold = () => false;
  function wideWant() {
    const w = innerWidth, h = innerHeight;
    if (w < 900 || recHold() || hudEl.classList.contains('hidden')) return false;
    return Math.min(w / WB.w, h / WB.h) > Math.min(w / W, h / H);
  }
  function fit() {
    const r = document.getElementById('wrap').getBoundingClientRect(); // 100dvh 기준 (모바일 주소창 제외한 실제 보이는 높이)
    const on = wideWant(); if (on !== wideOn) { wideOn = on; document.body.classList.toggle('wb', on); }
    const sw = on ? WB.w : W, sh = on ? WB.h : H;
    const s = Math.min((r.width || innerWidth) / sw, (r.height || innerHeight) / sh);
    stage.style.transform = `scale(${s}) translate(${-sw / 2}px, ${-sh / 2}px)`;
  }
  addEventListener('resize', fit); window.visualViewport && visualViewport.addEventListener('resize', fit); addEventListener('orientationchange', () => setTimeout(fit, 200)); fit();

  // ---------- 선택 화면 ----------
  const pick = [null, null];
  let active = 0;
  const grid = $('#grid');
  CHARACTERS.forEach(c => {
    const el = document.createElement('div');
    el.className = 'card'; el.dataset.id = c.id;
    el.innerHTML = `<img src="${Sprites.get(c).portrait}" alt=""><div class="n">${c.name}</div>`;
    el.onclick = () => { choose(c); el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }; // 고르면 그림이 한 번 튀어 오름 (.card.pop)
    grid.appendChild(el);
  });
  document.querySelectorAll('.slot').forEach(s => s.onclick = () => { active = +s.dataset.slot; refresh(); });
  $('#rnd').onclick = () => {
    const r = () => CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)];
    pick[0] = r(); do { pick[1] = r(); } while (pick[1] === pick[0]);
    refresh();
  };
  $('#start').onclick = () => { if (pick[0] && pick[1]) openStages(); };
  // ---------- 전투 타입 (A: 기존 / B: 몸박 피해 없음·피격 반전). 캐릭터 선택 화면에서 고르고 리플레이에 기록 ----------
  let battleMode = 'A'; try { if (localStorage.getItem('psBattleMode') === 'B') battleMode = 'B'; } catch (e) {}
  const MODE_DESC = { A: '기존 방식: 몸 부딪힘도 피해를 줍니다.', B: '몸 부딪힘 피해 없음 · 근접 평타 쿨타임 증가(사거리가 길수록 더) · 공격받으면 진행 방향 반전' };
  // 토글 스위치 설명 말풍선 (호버 지속 500ms / 터치 롱프레스 500ms). 두 컨트롤이 하나를 씀
  const modeTip = $('#modeTip'), modeTipBody = modeTip.querySelector('.tipbody');
  const ModeTip = (() => {
    const HOVER = 500, GRACE = 180, PRESS = 500, TOUCH_HOLD = 2800;
    let showT = 0, hideT = 0, pressT = 0, autoT = 0, shown = false, blockClick = false, hoverOn = false, press = null, owner = null, getHtml = null;
    const clr = k => { if (k) clearTimeout(k); };
    function hide() {
      clr(showT); clr(hideT); clr(autoT); showT = hideT = autoT = 0;
      if (!shown) return;
      shown = false; owner = null; getHtml = null;
      modeTip.classList.remove('show', 'above'); modeTip.setAttribute('aria-hidden', 'true');
      document.querySelectorAll('[aria-describedby="modeTip"]').forEach(el => el.removeAttribute('aria-describedby'));
    }
    function place() {
      if (!owner || !getHtml) return;
      modeTipBody.innerHTML = getHtml();
      const sr = stage.getBoundingClientRect(), ar = owner.getBoundingClientRect(), sc = sr.width / 360 || 1;
      const ax = (ar.left - sr.left) / sc, ay = (ar.top - sr.top) / sc, aw = ar.width / sc, ah = ar.height / sc;
      const tw = modeTip.offsetWidth, th = modeTip.offsetHeight, pad = 8, gap = 8;
      let top = ay + ah + gap, above = false;
      if (top + th + pad > 640) { top = ay - gap - th; above = true; }
      if (top < pad) top = pad;
      let left = ax + aw / 2 - tw / 2;
      if (left < pad) left = pad;
      if (left + tw > 360 - pad) left = 360 - pad - tw;
      modeTip.style.left = left + 'px'; modeTip.style.top = top + 'px';
      modeTip.classList.toggle('above', above);
      const mid = ax + aw / 2 - left;
      modeTip.querySelector('.tiptail').style.left = (Math.max(12, Math.min(tw - 12, mid)) - 5) + 'px';
    }
    function show(root, htmlFn) {
      if (root.closest('.hidden')) return;
      shown = true; owner = root; getHtml = htmlFn;
      clr(hideT); clr(autoT); hideT = autoT = 0;
      const sw = root.querySelector('.switch');
      if (sw) sw.setAttribute('aria-describedby', 'modeTip');
      modeTip.setAttribute('aria-hidden', 'false');
      place(); modeTip.classList.add('show');
    }
    modeTip.addEventListener('pointerenter', () => { clr(hideT); hideT = 0; });
    modeTip.addEventListener('pointerleave', e => {
      if (e.pointerType === 'touch') return;
      hideT = setTimeout(() => { hideT = 0; if (!hoverOn) hide(); }, GRACE);
    });
    document.addEventListener('pointerdown', e => {
      if (!shown) return;
      if (modeTip.contains(e.target) || (owner && owner.contains(e.target))) return;
      hide();
    }, true);
    function bind(root, htmlFn) {
      root._refreshModeTip = () => { if (shown && owner === root) place(); };
      root.addEventListener('pointerenter', e => {
        if (e.pointerType === 'touch') return;
        hoverOn = true; clr(hideT); hideT = 0;
        if (!(shown && owner === root)) { clr(showT); showT = setTimeout(() => { showT = 0; show(root, htmlFn); }, HOVER); }
      });
      root.addEventListener('pointerleave', e => {
        if (e.pointerType === 'touch') return;
        hoverOn = false; clr(showT); showT = 0;
        hideT = setTimeout(() => { hideT = 0; if (!hoverOn && !modeTip.matches(':hover')) hide(); }, GRACE);
      });
      root.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        blockClick = false;
        press = { x: e.clientX, y: e.clientY, type: e.pointerType, id: e.pointerId, root };
        clr(pressT);
        pressT = setTimeout(() => { pressT = 0; blockClick = true; show(root, htmlFn); }, PRESS);
      });
      const endPress = e => {
        if (!press || press.root !== root || (e.pointerId != null && e.pointerId !== press.id)) return;
        clr(pressT); pressT = 0;
        const typ = press.type, held = blockClick;
        press = null;
        if (typ === 'touch' && held) { clr(autoT); autoT = setTimeout(() => { autoT = 0; hide(); }, TOUCH_HOLD); }
      };
      root.addEventListener('pointerup', endPress);
      root.addEventListener('pointercancel', e => {
        if (!press || press.root !== root) return;
        if (e.pointerId != null && e.pointerId !== press.id) return;
        clr(pressT); pressT = 0; press = null; blockClick = false;
      });
      root.addEventListener('pointermove', e => {
        if (!press || press.root !== root || e.pointerId !== press.id) return;
        const dx = e.clientX - press.x, dy = e.clientY - press.y;
        if (dx * dx + dy * dy > 64) { clr(pressT); pressT = 0; }
      });
      root.addEventListener('contextmenu', e => { e.preventDefault(); });
      root.addEventListener('click', e => {
        if (blockClick) { e.preventDefault(); e.stopPropagation(); blockClick = false; return; }
        clr(showT); showT = 0; // 짧은 클릭은 말풍선을 띄우지 않음
        if (hoverOn && !(shown && owner === root)) showT = setTimeout(() => { showT = 0; show(root, htmlFn); }, HOVER);
      }, true);
    }
    return { bind, hide, refresh: () => place() };
  })();

  function refreshMode() {
    const on = battleMode === 'B', sw = $('#modeSw');
    sw.classList.toggle('on', on);
    sw.setAttribute('aria-checked', on ? 'true' : 'false');
    sw.setAttribute('aria-label', '전투 타입 ' + battleMode + '타입');
    document.querySelectorAll('#modeSel .swlab').forEach(b => b.classList.toggle('on', b.dataset.m === battleMode));
    if ($('#modeSel')._refreshModeTip) $('#modeSel')._refreshModeTip();
  }
  $('#modeSel').addEventListener('click', e => {
    const lab = e.target.closest('.swlab');
    if (lab) battleMode = lab.dataset.m;
    else if (e.target.closest('.switch')) battleMode = battleMode === 'B' ? 'A' : 'B';
    else return;
    try { localStorage.setItem('psBattleMode', battleMode); } catch (err) {}
    refreshMode();
  });
  ModeTip.bind($('#modeSel'), () => ['A', 'B'].map(m => `<div class="tiprow${battleMode === m ? ' cur' : ''}"><span class="k">${m}타입:</span> ${MODE_DESC[m]}</div>`).join(''));
  refreshMode();

  // ---------- 경기 집중 모드 (스테이지 선택 화면). 맵 이동 기술의 효과는 들어가고 스테이지·기믹·스코어는 처음 고른 그대로. 기본 끄기, file:// 에서도 기억 ----------
  let focusMode = false; try { if (localStorage.getItem('psFocusMode') === '1') focusMode = true; } catch (e) {}
  const FOCUS_TIP = { on: '맵 이동 기술의 효과는 들어가지만, 스테이지·기믹·스코어는 처음 고른 그대로 유지됩니다.', off: '맵 이동 기술이 다른 스테이지로 옮깁니다.' };
  function refreshFocus() {
    const sw = $('#focusSw');
    sw.classList.toggle('on', focusMode);
    sw.setAttribute('aria-checked', focusMode ? 'true' : 'false');
    $('#focusSel').classList.toggle('on', focusMode);
    if ($('#focusSel')._refreshModeTip) $('#focusSel')._refreshModeTip();
  }
  $('#focusSel').addEventListener('click', () => {
    focusMode = !focusMode;
    try { localStorage.setItem('psFocusMode', focusMode ? '1' : '0'); } catch (err) {}
    refreshFocus();
  });
  ModeTip.bind($('#focusSel'), () =>
    `<div class="tiprow${focusMode ? ' cur' : ''}"><span class="k">켜면:</span> ${FOCUS_TIP.on}</div>` +
    `<div class="tiprow${!focusMode ? ' cur' : ''}"><span class="k">끄면:</span> ${FOCUS_TIP.off}</div>`);
  refreshFocus();
  let stageId = 'arena';
  // ---------- AI 모드 (스테이지 선택 화면, js/aimode.js). 움직임·기술 타이밍·회피기·후속·비켜서기·기믹 조심. 기본 끄기, 기억. 탈출맵·AIMODE.SKIP 스테이지는 적용 안 됨 ----------
  let aiMode = false; try { if (localStorage.getItem('psAiMode') === '1') aiMode = true; } catch (e) {}
  const AI_TIP = {
    on: '컴퓨터가 움직임과 기술을 쓸 타이밍을 골라요.',
    off: '기존처럼 직선으로 달리다 벽에 튕기는 이동.'
  };
  const aiBlocked = id => !!(window.AIMODE && AIMODE.SKIP.has(id)); // baseball, dodge, race, snake (당구장 t390u·축구장 t392u·농구장 t393u·팽이 경기장 t398u 부터 지원)
  const aiPlayIds = () => Object.keys(STAGE_DEFS).filter(id => !aiBlocked(id));
  let aimsgT = 0;
  function stageAiMsg(t) {
    let m = $('#sAimsg'); if (!m) { m = document.createElement('div'); m.id = 'sAimsg'; const g = $('#sgrid'); if (g) g.parentNode.insertBefore(m, g); }
    m.textContent = t || ''; m.style.display = t ? 'block' : 'none';
    clearTimeout(aimsgT); if (t) aimsgT = setTimeout(() => { m.textContent = ''; m.style.display = 'none'; }, 2200);
  }
  function refreshStageAi() {
    const sel = $('#stageSel'); if (sel) sel.classList.toggle('aion', !!aiMode);
    document.querySelectorAll('#sgrid .scard.aino').forEach(el => el.setAttribute('aria-disabled', aiMode ? 'true' : 'false'));
    if (aiMode && aiBlocked(stageId)) stageId = 'arena'; // 직전에 고른 미지원 맵이 남아 있으면 기본 아레나로 (다시 하기·재시작 대비)
    if (!aiMode) stageAiMsg('');
  }
  function refreshAi() {
    const sw = $('#aiSw'); if (!sw) return;
    sw.classList.toggle('on', aiMode); sw.setAttribute('aria-checked', aiMode ? 'true' : 'false');
    $('#aiSel').classList.toggle('on', aiMode);
    refreshStageAi();
    if ($('#aiSel')._refreshModeTip) $('#aiSel')._refreshModeTip();
  }
  if ($('#aiSel') && window.AIMODE) {
    $('#aiSel').addEventListener('click', () => { aiMode = !aiMode; try { localStorage.setItem('psAiMode', aiMode ? '1' : '0'); } catch (err) {} refreshAi(); });
    ModeTip.bind($('#aiSel'), () =>
      `<div class="tiprow${aiMode ? ' cur' : ''}"><span class="k">켜면:</span> ${AI_TIP.on}</div>` +
      `<div class="tiprow${!aiMode ? ' cur' : ''}"><span class="k">끄면:</span> ${AI_TIP.off}</div>`);
    refreshAi();
  } else if ($('#aiSel')) { $('#aiSel').classList.add('hidden'); aiMode = false; }
  // ---------- 직접 플레이 모드 (스테이지 선택 화면, js/direct.js). 내 캐릭터 = P1(블루). 농구장·야구장·탈출맵은 일반 시점. 기본 끄기, 기억 ----------
  const DP = typeof DirectPlay !== 'undefined' ? DirectPlay : null;
  let directMode = false; try { if (DP && localStorage.getItem('psDirectMode') === '1') directMode = true; } catch (e) {}
  const DIRECT_TIP = {
    on: '내 캐릭터(P1 · 블루)를 뒤에서 따라가는 3D 시점. 화면을 누르면(로그 제외) 진행 방향이 반대로 바뀌고, 스킬은 자동입니다. PC: 마우스로 시점 회전 (스페이스를 누르는 동안 마우스 잠금 해제). 모바일: 자이로로 시점 회전 (⚙ 설정).',
    off: '기존처럼 위에서 내려다보는 시점.', note: '농구장·야구장은 특수 규칙이라 일반 시점으로 진행합니다 (탈출맵도 일반 시점).' };
  // 조작 방식 고르기 창 (직접 플레이를 처음 켤 때 한 번): 편한 조작(자동 이동 + 클릭·탭 반전) / 직접 조작(WASD·조이패드). 고른 값 = 설정 steerMode, 설정에서 언제든 변경
  function ctrlAsk() {
    const el = $('#ctrlAsk'); if (!el) return; const mob = isMobileUI();
    el.querySelector('.caEasy .caHow').textContent = mob ? '캐릭터가 알아서 달려요. 화면을 탭하면 진행 방향이 반대로 바뀌어요.' : '캐릭터가 알아서 달려요. 클릭하면 진행 방향이 반대로 바뀌어요.';
    el.querySelector('.caDirect .caHow').textContent = mob ? '화면 왼쪽 아래를 누르면 생기는 조이패드로 캐릭터를 직접 움직여요.' : 'WASD나 방향키로 캐릭터를 직접 움직여요.';
    el.classList.remove('hidden');
    const pick = v => { Settings.set('steerMode', v); el.classList.add('hidden'); };
    el.querySelector('.caEasy').onclick = () => pick(false); el.querySelector('.caDirect').onclick = () => pick(true);
  }
  function refreshDirect() {
    const sw = $('#directSw'); if (!sw) return;
    sw.classList.toggle('on', directMode); sw.setAttribute('aria-checked', directMode ? 'true' : 'false');
    $('#directSel').classList.toggle('on', directMode); $('#stageSel').classList.toggle('dpon', directMode);
    if ($('#directSel')._refreshModeTip) $('#directSel')._refreshModeTip();
  }
  if (DP) {
    $('#directSel').addEventListener('click', () => {
      directMode = !directMode;
      try { localStorage.setItem('psDirectMode', directMode ? '1' : '0'); } catch (err) {}
      refreshDirect();
      if (directMode && typeof Settings !== 'undefined' && !Settings.has('steerMode')) ctrlAsk(); // 직접 플레이를 처음 켜면 조작 방식 고르기 (한 번)
    });
    ModeTip.bind($('#directSel'), () =>
      `<div class="tiprow${directMode ? ' cur' : ''}"><span class="k">켜면:</span> ${DIRECT_TIP.on}</div>` +
      `<div class="tiprow${!directMode ? ' cur' : ''}"><span class="k">끄면:</span> ${DIRECT_TIP.off}</div>` +
      `<div class="tiprow"><span class="k">참고:</span> ${DIRECT_TIP.note}</div>`);
    refreshDirect();
  } else if ($('#directSel')) $('#directSel').classList.add('hidden');
  if (typeof Settings !== 'undefined' && $('#setOpen')) $('#setOpen').onclick = () => Settings.open();
  // ---------- 스테이지 선택 ----------
  function openStages() {
    ModeTip.hide();
    screenFade(); $('#select').classList.add('hidden'); $('#stageSel').classList.remove('hidden');
    $('#vsline').innerHTML = `<span style="color:#9cc4ff">${pick[0].name}</span> VS <span style="color:#ffb0b0">${pick[1].name}</span> <span style="color:#ffe08a">· ${battleMode}타입</span>`;
  }
  (function buildStages() {
    const g = $('#sgrid');
    const items = [...Object.keys(STAGE_DEFS).map(id => ({ id, ...STAGE_DEFS[id] })), { id: STAGE_RANDOM, name: '무작위', desc: '스테이지를 무작위로 고릅니다.' }];
    for (const s of items) {
      const el = document.createElement('div'); el.className = 'scard'; el.dataset.id = s.id;
      const skip = s.id !== STAGE_RANDOM && aiBlocked(s.id);
      if (skip) { el.classList.add('aino'); el.setAttribute('aria-disabled', 'false'); }
      el.innerHTML = (s.id === STAGE_RANDOM ? '<div class="rnd">?</div>' : `<img src="${Render.thumb(s.id)}" alt="">`) + `<div class="n">${s.name}</div><div class="d">${s.desc || ''}</div>` + (DP && DP.EXCLUDE.has(s.id) ? '<div class="dpno">일반 시점</div>' : '') + (skip ? '<div class="ainoTag">AI 모드 미지원</div>' : ''); // 직접 플레이: 일반 시점 표시. AI 모드: SKIP 스테이지 비활성
      el.onclick = () => {
        if (aiMode && skip) { stageAiMsg('이 스테이지는 AI 모드에서 할 수 없어요. AI 모드를 끄면 고를 수 있어요.'); return; }
        const ids = aiMode ? aiPlayIds() : Object.keys(STAGE_DEFS);
        stageId = s.id === STAGE_RANDOM ? ids[Math.floor(Math.random() * ids.length)] : s.id;
        $('#stageSel').classList.add('hidden'); labGenes = null; labOpt = null; startBattle();
      };
      g.appendChild(el);
    }
    $('#sback').onclick = () => { screenFade(-1); $('#stageSel').classList.add('hidden'); $('#select').classList.remove('hidden'); };
    refreshStageAi();
  })();

  function choose(c) {
    pick[active] = c;
    if (active === 0 && !pick[1]) active = 1;
    refresh();
  }
  // 속성/전달/관통 태그
  function hitTag(h) {
    if (!h || !h.element) return '';
    const el = ELEMENT_DEFS[h.element] || { name: h.element, color: '#ccc' };
    const parts = [`<span style="color:${el.color}">${el.name}</span>`];
    if (h.delivery) parts.push(DELIVERY_DEFS[h.delivery].name);
    if (h.pierce) parts.push(`관통${Math.round(h.pierce * 100)}%`);
    return `<span class="tagx">${parts.join('·')}</span>`;
  }
  function resistHTML(c) {
    const nm = k => (ELEMENT_DEFS[k] || DELIVERY_DEFS[k] || { name: k }).name;
    const col = k => (ELEMENT_DEFS[k] || { color: '#cfd4e4' }).color;
    const ent = Object.entries(c.resist || {});
    const weak = ent.filter(([, v]) => v > 1).map(([k, v]) => `<span style="color:${col(k)}">${nm(k)}</span>×${v}`).join(' ');
    const res = ent.filter(([, v]) => v < 1).map(([k, v]) => `<span style="color:${col(k)}">${nm(k)}</span>×${v}`).join(' ');
    const sr = Object.entries(c.statusResist || {}).map(([k, v]) => `${k === 'all' ? '전체' : (STATUS_DEFS[k] || { name: k }).name} ${Math.round(v * 100)}%`).join(', ');
    return `<div class="res"><span class="wk">약점</span> ${weak || '-'}</div>
      <div class="res"><span class="rs">저항</span> ${res || '-'}</div>
      <div class="res"><span class="sr">상태저항</span> ${sr || '-'}</div>
      <div class="res"><span class="ba">기본공격</span> 충돌 ${hitTag({ ...(c.attack || {}), delivery: null }) || '-'} · ${(c.stats && c.stats.range != null ? c.stats.range : STAT_DEFAULTS.range) < 80 ? '근접 무기 공격' : '무기 없음(스킬)'}</div>`;
  }
  function fmt(sd, v) { return sd.fmt ? sd.fmt(v) : Math.round(v); }
  function duoStats(c) { // 2인 팀: 파라가스 / 브로리 / (LSS) 를 같은 바 스타일로 나란히
    const B = c.lss && c.lss.boost, cols = [[c.partner, { ...STAT_DEFAULTS, ...c.partner.stats }], [c, { ...STAT_DEFAULTS, ...c.stats }]];
    if (B) { const l = { ...cols[1][1], ...(c.lss.stats || {}) }; l.spd *= B.spd || 1; cols.push([c.lss.form, l]); }
    const head = `<div class="stat dstat dhead"><span class="k"></span>${cols.map(([d], k) => `<span class="dc" style="color:${d.color}">${k === 2 ? 'LSS' : d.name}</span>`).join('')}</div>`;
    return head + STAT_DEFS.map(sd => `<div class="stat dstat"><span class="k">${sd.label}</span>${cols.map(([d, st]) => `<span class="dc"><span class="bar"><i style="width:${Math.min(100, st[sd.key] / sd.max * 100)}%;background:${d.color}"></i></span><span class="v">${fmt(sd, st[sd.key])}</span></span>`).join('')}</div>`).join('');
  }
  function slotHTML(i) {
    const c = pick[i], tag = `<div class="tag">${i ? 'P2 · 레드' : 'P1 · 블루'}</div>`;
    if (!c) return tag + `<div class="empty">캐릭터를 선택하세요</div>`;
    const st = { ...STAT_DEFAULTS, ...c.stats };
    const stats = c.partner ? duoStats(c) : STAT_DEFS.map(sd => `<div class="stat"><span class="k">${sd.label}</span><span class="bar"><i style="width:${Math.min(100, st[sd.key] / sd.max * 100)}%;background:${c.color}"></i></span><span class="v">${fmt(sd, st[sd.key])}</span></div>`).join('');
    const vis = (c.skills || []).filter(sl => !sl.hidden); // hidden: 선택 화면에 숨김 (듀얼리스트 패스트푸드 전용 슬롯 등)
    const skills = vis.map(sl => `<div class="skill"><b>${sl.name}</b> <span class="cd">${sl.passive ? '(패시브)' : `(쿨타임 ${sl.cd}초)`}</span> ${hitTag(sl)}<br>${(SKILLS[sl.id] || {}).desc || ''}${(sl.applies || []).map(a => ` <span style="color:${STATUS_DEFS[a.status].color}">[${STATUS_DEFS[a.status].name}${a.chance != null && a.chance < 1 ? ' ' + Math.round(a.chance * 100) + '%' : ''}]</span>`).join('')}</div>`).join('');
    const skl = list => (list || []).map(sl => `<div class="skill"><b>${sl.name}</b> <span class="cd">${sl.passive ? '(패시브)' : `(쿨타임 ${sl.cd}초)`}</span> ${hitTag(sl)}<br>${(SKILLS[sl.id] || {}).desc || ''}</div>`).join('');
    let extra = '';
    if (c.partner) { // 2인 팀 (파라가스 & 브로리): 파트너 / 변신 스킬도 표시
      const p = c.partner, ps = { ...STAT_DEFAULTS, ...p.stats };
      extra += `<div class="skills duoinfo"><div class="sh">함께 출전: <b style="color:${p.color}">${p.name}</b> (체력 ${ps.hp} · 공격력 ${ps.atk} · 사거리 ${ps.range})</div>${skl(p.skills)}</div>`;
    }
    if (c.lss) extra += `<div class="skills duoinfo"><div class="sh">${c.lss.desc || ''}</div>${skl(c.lss.skills)}</div>`;
    return tag + `<div class="top"><img src="${Sprites.get(c).portrait}" alt=""><div class="n">${c.name}${c.partner ? `<span class="duo-tag">+ ${c.partner.name}</span>` : ''}</div></div>${stats}${resistHTML(c)}
      ${c.duelist && window.DUEL ? DUEL.describe(c) : `<div class="skills"><div class="sh">스킬 ${vis.length}개</div>${skills}</div>`}${extra}`;
  }
  function refresh() {
    document.querySelectorAll('.slot').forEach((s, i) => { s.classList.toggle('active', i === active); s.innerHTML = slotHTML(i); });
    document.querySelectorAll('.card').forEach(el => {
      const s0 = pick[0] && pick[0].id === el.dataset.id, s1 = pick[1] && pick[1].id === el.dataset.id;
      el.classList.toggle('s0', !!s0); el.classList.toggle('s1', !!s1);
      el.querySelectorAll('.b').forEach(b => b.remove());
      if (s0) el.insertAdjacentHTML('beforeend', '<span class="b b0">P1</span>');
      if (s1) el.insertAdjacentHTML('beforeend', '<span class="b b1">P2</span>');
    });
    $('#start').disabled = !(pick[0] && pick[1]);
    $('#hint').textContent = pick[0] && pick[1] ? '준비 완료! 전투를 시작하세요 (같은 캐릭터끼리도 가능)' : `P${active + 1} 캐릭터를 고르세요`;
  }
  refresh();
  // 그림 미리 받기 + 시작 로딩화면(js/loading.js) 진행률. 로딩화면은 다 받으면(또는 20초 뒤) 걷힘 — 20초 뒤에도 받는 중인 그림은 계속 받다가 끝나면 카드를 다시 그림
  const LD = typeof Loading !== 'undefined' ? Loading : null, heroes = new Set(CHARACTERS);
  Promise.all([
    Sprites.preload([...CHARACTERS, ...CHARACTERS.filter(c => c.oni).map(c => c.oni.form), ...CHARACTERS.flatMap(c => Object.values(c.poses || {})), ...CHARACTERS.flatMap(c => c.extraDefs || [])], LD && { onStart: n => LD.add(n), onProgress: p => LD.tick({ def: p.def, img: p.img, hero: p.kind === 'src' && heroes.has(p.def) }) }),
    DuelSprites.preload(LD && { onStart: n => LD.add(n), onProgress: () => LD.tick({}) }),
  ]).then(() => {
    document.querySelectorAll('.card').forEach(el => { el.querySelector('img').src = Sprites.get(CHARACTERS.find(c => c.id === el.dataset.id)).portrait; });
    refresh();
  }).catch(e => console.warn('그림 미리 받기 오류', e)).then(() => { if (LD) LD.finish(); });

  // ---------- 전투 ----------
  let battle = null, speed = 1, hud = [], camLast = null;
  const frames = [$('#f0'), $('#f1')], frameHTML = frames.map(f => f.innerHTML);
  // 배속 (0.5x/1x/2x/4x): 시뮬레이션 dt 에만 적용. 선택은 저장 (file:// 등 localStorage 불가 시 무시)
  const SPEED_KEY = 'psweb.speed';
  function setSpeed(v, save) {
    const btn = [...document.querySelectorAll('#speed button')].find(x => x.dataset.s && +x.dataset.s === v);
    if (!btn) return;
    speed = v;
    document.querySelectorAll('#speed button').forEach(x => { if (x.dataset.s) x.classList.toggle('on', x === btn); });
    if (save) try { localStorage.setItem(SPEED_KEY, String(v)); } catch (e) { /* 저장 불가 환경 */ }
  }
  document.querySelectorAll('#speed button').forEach(b => b.onclick = () => { if (b.dataset.s) setSpeed(+b.dataset.s, true); });
  try { const sv = parseFloat(localStorage.getItem(SPEED_KEY)); if (Number.isFinite(sv)) setSpeed(sv, false); } catch (e) { /* 무시 */ }
  $('#mute').onclick = () => {
    const enabled = Sfx.toggle();
    $('#mute').textContent = enabled ? '소리' : '끔';
    $('#mute').classList.toggle('off', !enabled);
  };
  stage.addEventListener('click', e => {
    if (e.target.closest('button, .card, .scard, .slot')) Sfx.play('ui');
  });

  function label(u) { return pick[0] === pick[1] ? `${u.def.name}(P${u.team + 1})` : u.def.name; }
  function teamLabel(t) { const m = battle.u.filter(u => u.team === t && !u.summon); return m.length > 1 ? m.map(u => u.def.name).join(' & ') + (pick[0] === pick[1] ? `(P${t + 1})` : '') : label(m[0]); }
  // 로그: 새 줄이 아래에서 들어오며 기존 줄을 위로 밀어 올림 (최대 3줄 표시, 위쪽은 잘림)
  const LOG_LINE = 20, logKeep = () => wideOn ? 14 : 4; // PC 넓은 화면: 오른쪽 패널에 더 많은 줄
  // 전체 전투 로그: 표시되는 모든 로그 줄을 전투 시간과 함께 기록 (최대 5000줄)
  const FULL_LOG_MAX = 5000; let fullLog = [];
  const fmtT = t => { const m = Math.floor(t / 60), s = t - m * 60; return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`; };
  function pushLog(cls, html) {
    const rec = { t: battle ? battle.time : 0, cls, html };
    if (fullLog.length < FULL_LOG_MAX) fullLog.push(rec);
    pushLog.rec = rec;
    if (RPQ.quiet) return; // 리플레이 빨리감기 중: 화면 로그는 끝나고 한 번에 갱신
    const log = $('#log'), el = document.createElement('div');
    el.className = 'logl' + cls; el.innerHTML = html;
    log.appendChild(el);
    while (log.children.length > logKeep()) log.firstChild.remove();
    const rows = [...log.children];
    rows.forEach(c => { c.style.transition = 'none'; c.style.transform = `translateY(${LOG_LINE}px)`; });
    void log.offsetHeight; // reflow 후 애니메이션
    rows.forEach(c => { c.style.transition = ''; c.style.transform = ''; });
    return el;
  }
  const who = u => `<span style="color:${u.team ? '#ffb0b0' : '#b0d0ff'}">${label(u)}</span>`;
  // t417u: 기술 로그 합치기 — 대사 없이 '캐릭터: 기술명'만 찍힌 기술 로그 바로 다음 줄에 같은 캐릭터(또는 그 소환수)의 대사가
  // 같은 시각(같은 계산 단계)에 오면, 처음 방식처럼 한 줄 '캐릭터: "대사" 작은기술명' 으로 합침. 이미 대사가 들어간 기술 로그 바로 뒤에
  // 같은 대사가 한 번 더 오면(심영 등) 그 중복 줄은 빼고, 뒤 대사가 앞 대사를 포함하면 뒤 대사로 바꿈.
  // 나중에 외치는 기술 대사(죠나단 '비겁한~!' 등)는 기술 쪽에서 세 번째 인자 'sk' 로 표시해 주면 시간이 달라도 합침. 표시만 바꾸고 전투 계산은 그대로
  const LATE_SHOUT = new Set(['비겁한 녀석은 죽어야 햇~!', '생일 케이크 촛불 붙이기']); // 시전보다 늦게 외치는 기술 (대사를 'sk' 로 표시)
  const shoutPend = new Map(); // 주인 유닛 → 마지막 기술 로그
  const ownerOf = u => (u && u.summon && u.summon.owner) ? u.summon.owner : u;
  const plainTxt = t => String(t == null ? '' : t).replace(/<[^>]+>/g, '').trim();
  const skillHtml = (u, sk, line) => line ? `${who(u)}: <span class="vl">"${line}"</span> <span class="stag">${sk}</span>` : `${who(u)}: <span class="sk">${sk}</span>`;
  function addLog(u, sk, line) { // 대사가 있으면 대사 + 작은 스킬 태그, 없으면 '캐릭터명: 스킬명'
    if (window.SkillHud && !RPQ.quiet) SkillHud.used(u, sk); // HP 바 아래 스킬 아이콘 강조 (화면 전용)
    const el = pushLog(' l' + u.team, skillHtml(u, sk, line));
    shoutPend.set(ownerOf(u), { u, sk, line: line || null, t: battle ? battle.time : 0, idx: fullLog.length - 1, rec: pushLog.rec, el, absorbed: false });
  }
  function addVoice(u, line, tag) {
    const p = shoutPend.get(ownerOf(u));
    const later = tag === 'sk' && !!p && LATE_SHOUT.has(plainTxt(p.sk));
    // 같은 시각 대사는 기술 로그가 마지막 줄일 때(바로 다음 줄)만, 'sk' 표시 대사는 그 사이 다른 줄이 끼어도 합침
    if (p && p.rec && fullLog[p.idx] === p.rec && (later || fullLog.length === p.idx + 1)) {
      if (!p.absorbed && (later || p.t === (battle ? battle.time : 0))) {
        let nl = null;
        if (!p.line) nl = line;
        else { const a = plainTxt(p.line), b = plainTxt(line); if (a && b && (a === b || b.includes(a))) nl = b.length > a.length ? line : p.line; else if (a && b && a.includes(b)) nl = p.line; }
        if (nl != null) {
          p.absorbed = true; p.rec.html = skillHtml(p.u, p.sk, nl);
          if (p.el && p.el.isConnected) p.el.innerHTML = p.rec.html;
          return;
        }
      }
    }
    pushLog(' l' + u.team, `${who(u)}: <span class="vl">"${line}"</span>`);
  }
  function addStatus(u, name, color) { pushLog(' l' + u.team, `${who(u)}: <span style="color:${color}">${name}</span>`); }
  function addSys(t) { pushLog('', `<span class="sk">⚔ ${t}</span>`); }
  // ---------- 리플레이 재현용 시드 난수 ----------
  // 전투 로직(생성자/update)이 쓰는 Math.random 만 시드 난수로 바꿔 끼움 → 같은 시드 + 같은 캐릭터/스테이지 = 같은 전투
  const RPQ = { quiet: false }; let rng = null;
  const nativeRandom = Math.random;
  if (window.Sfx) { const op = Sfx.play; Sfx.play = function (...a) { const o = Math.random; Math.random = nativeRandom; try { return op.apply(this, a); } finally { Math.random = o; } }; } // 효과음의 음높이 난수는 전투 난수와 분리 (소리 켜짐/꺼짐과 무관하게 재현)
  const mkRng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  function seeded(fn) { if (!rng) return fn(); const o = Math.random, r = rng, tr = window.__rpTrace; Math.random = tr ? () => { tr(); return r(); } : r; try { return fn(); } finally { Math.random = o; } } // __rpTrace: 디버그용 (재현 검사)
  let escMap = null;
  let labGenes = null, labPrevStage = null, labOpt = null; // labOpt: { seed, duel } 왕위 쟁탈전 다시 보기 (서버와 같은 조건: 시드 고정, A타입, 경기 집중 끔)
  // 진화 연구소(js/lab_ui.js): 이 판의 팀별 유전자 [P1, P2] (없으면 null). 연구소에서 시작한 판·다시 하기에서만 유지
  // 탈출맵: 첫 화면에서 고른 P1/P2 와 전투 타입(A/B)을 그대로 사용 (선택이 불완전하면 null)
  window.escapeSel = () => ({ chars: pick[0] && pick[1] ? [pick[0].id, pick[1].id] : null, names: [pick[0] && pick[0].name, pick[1] && pick[1].name], mode: battleMode });
  let escPrevStage = null;
  window.startEscape = map => { if (!(pick[0] && pick[1])) return false; const m = ESCAPE.normalize(map); m.chars = [pick[0].id, pick[1].id]; m.rules.type = battleMode; if (escPrevStage == null) escPrevStage = stageId; stageId = 'arena'; startBattle({ escape: m }); return true; };
  // 진화 연구소: 내 저장 유전자(캐릭터·유전자)로 한 판 (기본은 아레나, stage 로 맵을 고를 수 있음. 양쪽 AI 모드). genes = [P1 유전자|null, P2 유전자|null]
  window.startLabBattle = (idA, idB, genes, stage, opt) => { const a = CHARACTERS.find(c => c.id === idA), b = CHARACTERS.find(c => c.id === idB); if (!a || !b) return false; pick[0] = a; pick[1] = b; if (labPrevStage == null) labPrevStage = stageId; stageId = STAGE_DEFS[stage] ? stage : 'arena'; labGenes = genes || null; labOpt = opt || null; refresh && refresh(); startBattle(labOpt && labOpt.seed != null ? { seed: labOpt.seed >>> 0 } : {}); if (labOpt) labOpt = { duel: labOpt.duel }; return true; }; // 다시 하기는 새 시드 (duel 조건은 유지)
  window.leaveLab = () => { labGenes = null; labOpt = null; if (labPrevStage != null) { stageId = labPrevStage; labPrevStage = null; } };
  window.leaveEscape = () => { escMap = null; if (escPrevStage != null) { stageId = escPrevStage; escPrevStage = null; } };
  let RS = { dmg: [0, 0], max: [0, 0], sk: [0, 0] };
  // 화면 전환(슬라이드): 바뀌기 직전 화면을 그대로 복제해 옆으로 밀어내고, 새로 보이는 화면은 반대쪽에서 밀려 들어옴 (앞으로 = 왼쪽으로, 뒤로 = 오른쪽으로).
  // 화면을 바꾸는 코드보다 먼저 부름 → 같은 처리 안에서 바뀐 뒤 마이크로태스크에서 들어오는 화면을 움직임. 화면 전용 (복제본은 누를 수 없고 0.34초 뒤 사라짐)
  const SLIDE_EL = ['#select', '#stageSel', '#hud', '#bottom', '#cv', '#cvTop', '#result'];
  function screenFade(dir = 1) {
    const st = $('#stage'); if (!st || !st.animate) return;
    const vis = () => SLIDE_EL.map(q => $(q)).filter(e => e && !e.classList.contains('hidden') && getComputedStyle(e).display !== 'none')
      .sort((x, y) => x.compareDocumentPosition(y) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1); // 실제 쌓임 순서(문서 순서)대로 복제
    const out = vis(), W = st.offsetWidth, dur = 340, ease = 'cubic-bezier(.65,0,.35,1)';
    st.querySelectorAll('.slideGhost').forEach(g => g.remove());
    const g = document.createElement('div'); g.className = 'slideGhost';
    for (const e of out) {
      const c = e.cloneNode(true);
      const src = e.tagName === 'CANVAS' ? [e] : [...e.querySelectorAll('canvas')], dst = c.tagName === 'CANVAS' ? [c] : [...c.querySelectorAll('canvas')];
      src.forEach((sc, k) => { try { dst[k].getContext('2d').drawImage(sc, 0, 0); } catch (err) {} }); // 캔버스는 그림을 옮겨 그림
      g.appendChild(c);
    }
    st.appendChild(g);
    g.animate([{ transform: 'none' }, { transform: `translateX(${-dir * W}px)` }], { duration: dur, easing: ease, fill: 'forwards' }).onfinish = () => g.remove();
    queueMicrotask(() => { for (const e of vis()) e.animate([{ transform: `translateX(${dir * W}px)` }, { transform: 'none' }], { duration: dur, easing: ease }); });
  }
  function startBattle(opt = {}) {
    if (!opt.replay) screenFade();
    pzClose(); // 일시정지 메뉴에서 설정 → 시험장 들어가기 등으로 새 판이 시작될 때
    Sfx.stopChar(); Sfx.bgmStop(); // 이전 판 캐릭터 소리·배경음 정지 (새 판·다시 하기·리플레이 시작/재시작·탈출맵 시작)
    $('#select').classList.add('hidden'); $('#result').classList.add('hidden');
    $('#hud').classList.remove('hidden'); $('#bottom').classList.remove('hidden');
    $('#log').innerHTML = ''; fullLog = []; shoutPend.clear(); $('#fullLog').classList.add('hidden');
    const em = opt.replay ? (RP.rec && RP.rec.escape) || null : opt.escape !== undefined ? opt.escape : escMap; if (!opt.replay) escMap = em; // 탈출맵 (js/escape.js)
    const seed = opt.seed != null ? opt.seed : em ? em.seed : (Math.random() * 4294967296) >>> 0; rng = mkRng(seed);
    RS = { dmg: [0, 0], max: [0, 0], sk: [0, 0] }; // 결과 요약 (화면 전용)
    const onDmg = (src, tgt, d, dot) => { const t = src.team; if (t !== 0 && t !== 1 || src.team === tgt.team || !(d > 0)) return; RS.dmg[t] += d; if (!dot) RS.max[t] = Math.max(RS.max[t], d); };
    const skCount = u => { if (u.team === 0 || u.team === 1) RS.sk[u.team]++; };
    const hooks = opt.replay ? { onSkill: (u, sk, l) => { skCount(u); addLog(u, sk, l); }, onVoice: addVoice, onEnd: () => {}, onSystem: addSys, onStatus: addStatus, onDmg }
      : { onSkill: (u, sk, l) => { skCount(u); REC.skill(u, sk); addLog(u, sk, l); }, onVoice: addVoice, onEnd: w => { REC.finish(); showResult(w); }, onSystem: t => { REC.sys(t); addSys(t); }, onStatus: addStatus, onDmg };
    let LG = em || opt.practice ? null : opt.replay ? (RP.rec && RP.rec.genes) || null : labGenes; // 진화 연구소 유전자 (리플레이는 기록된 값)
    if (LG && window.AIMODE) LG = [0, 1].map(i => LG[i] && LG[i].p ? { ...LG[i], p: AIMODE.GENE.normalize(LG[i].p) } : null); // 파일에서 온 값도 범위·총합 보정
    const LD = !!(LG && labOpt && labOpt.duel && !opt.replay); // 왕위 쟁탈전 조건: 서버(server/labworker.js)와 같게 A타입·경기 집중 끔
    hooks.mode = LD ? 'A' : battleMode; hooks.focusMode = LD ? false : focusMode; hooks.aiMode = (aiMode || !!LG) && !em && !opt.practice; if (LG) hooks.aiGenes = LG; // AI 모드: 탈출맵·연습에서는 끔 (유전자가 있는 판은 AI 모드 켬)
    if (!opt.replay && hooks.aiMode && aiBlocked(stageId)) stageId = 'arena'; // 카드·무작위·다시 하기로 SKIP 맵이 들어오면 아레나로. 리플레이는 기록 그대로
    const PA = opt.practice ? [pick[0] || CHARACTERS[0], pick[1] && pick[1] !== pick[0] ? pick[1] : CHARACTERS.find(c => c !== (pick[0] || CHARACTERS[0]))] : pick, SID = opt.practice ? 'arena' : stageId; // 연습(자이로 시험장): 기본 아레나
    seeded(() => { battle = new Battle(PA[0], PA[1], hooks, SID); if (em) ESCAPE.apply(battle, em); if (opt.practice) battle.noCombat = true; });
    const dpGo = (opt.practice || (!opt.replay && directMode)) && DP && DP.supported(battle); // 직접 플레이 (실전만, 리플레이·동영상은 일반 시점)
    battle.aiSkipTeam = opt.replay ? (RP.rec && RP.rec.aiSkip != null ? RP.rec.aiSkip : -1) : dpGo ? 0 : -1; // AI 모드: 직접 플레이면 내 팀(P1)은 사람이 조종 → 상대만 AI. 리플레이는 기록대로 (첫 스텝 전)
    gyroTutClose(); if (opt.practice && DP && DP.gyro) DP.gyro.closePopup(); /* 시험장은 자체 스위치·튜토리얼이 있으니 '자이로를 켤까요?' 창은 닫음 */ if (opt.practice && (opt.gyroTut || (Settings.get('gyro') === true && DP && DP.gyro && DP.gyro.has() && !gyroTutDone()))) { labShow(false); gyroTutStart(); } else labShow(!!opt.practice); // 자이로를 처음 쓰면 시험장에서 튜토리얼부터
    if (!opt.replay && !opt.practice) { REC.begin(battle, seed); if (em) REC.cur.escape = em; if (dpGo) REC.cur.direct = true; if (battle.aiMode) { REC.cur.aiMode = true; REC.cur.aiSkip = battle.aiSkipTeam; } if (LG) REC.cur.genes = LG; REC.cur.mode = hooks.mode; REC.cur.focusMode = !!hooks.focusMode; }
    if (dpGo) DP.begin(battle, undefined, !em && tutPending(stageId)); // 튜토리얼이 뜰 판이면 마우스 잠금은 창을 닫을 때
    if (opt.practice) $('#stageName').textContent = '🧭 자이로 시험장'; else $('#stageName').textContent = '🗺 ' + (STAGE_DEFS[stageId].short || STAGE_DEFS[stageId].name) + (battleMode === 'B' ? ' · B타입' : '') + (focusMode ? ' · 경기 집중' : '') + (aiMode && !em && !opt.practice ? ' · AI 모드' : '') + (LG ? ' · 🧬 연구소' : '') + (directMode && DP && !em ? (DP.supported(battle) ? ' · 직접 플레이' : ' · 일반 시점') : ''); if (em) $('#stageName').textContent = '🚪 ' + em.name; // short: 하단 바용 짧은 이름. 탈출맵은 🚪 이름만 (교체 거부라 경기 집중 표기 불필요)
    seeded(buildHud);
    window.__battle = battle;
    tutClose(); if (dpGo && !em) tutStart(stageId);
  }
  // 직접 플레이 튜토리얼: 사용자가 직접 조작하는 부분이 있는 맵(농구장·야구장)을 직접 플레이로 처음 시작할 때 한 번만. 기능 하나에 한 페이지 + 실제 플레이 화면 (assets/tutorial/)
  // 보면 설정에 기록(psTut_<스테이지>). 떠 있는 동안 전투·입력 정지
  const TUT = { // t: PC(마우스) 설명, m: 모바일(터치) 설명 — 같으면 t 만
    basket: { name: '농구장', pages: [
      { img: 'bb_ready', h: '슛 자세', t: '공을 가진 채 바닥의 <b>슛 포인트</b>에 들어가면 그 자리에 멈춰 골대를 바라봅니다. 가만히 있으면 잠시 뒤 자동으로 슛해요.' },
      { img: 'bb_jump', h: '점프', t: '<b>마우스 왼쪽 버튼을 클릭</b>하면 점프합니다.', m: '<b>화면을 탭</b>하면 점프합니다.' },
      { img: 'bb_shot', h: '슛', t: '공중에서 <b>한 번 더 클릭</b>하면 슛! 점프 <b>꼭대기</b>에서 누를수록 잘 들어가요. 점프만 하고 슛을 안 하면 트래블링으로 공을 뺏깁니다.',
        m: '공중에서 <b>한 번 더 탭</b>하면 슛! 점프 <b>꼭대기</b>에서 누를수록 잘 들어가요. 점프만 하고 슛을 안 하면 트래블링으로 공을 뺏깁니다.' } ] },
    baseball: { name: '야구장', pages: [
      { img: 'bs_bat', h: '타격', t: '공이 홈에 도착하는 <b>타이밍에 클릭</b>하면 스윙합니다. 딱 맞으면 홈런도! 한 번도 안 누르고 삼진이면 다음 타석은 자동으로 칩니다.',
        m: '공이 홈에 도착하는 <b>타이밍에 화면을 탭</b>하면 스윙합니다. 딱 맞으면 홈런도! 한 번도 안 누르고 삼진이면 다음 타석은 자동으로 칩니다.' },
      { img: 'bs_aim', h: '투구 조준', t: '내가 투수일 때는 <b>마우스를 움직여</b> 스트라이크존 위 <b>조준점</b>을 던질 곳에 맞추고, <b>왼쪽 버튼을 누른 채 유지</b>하세요.',
        m: '내가 투수일 때는 <b>화면을 끌어</b>(자이로를 켰다면 휴대폰을 기울여) 스트라이크존 위 <b>조준점</b>을 던질 곳에 맞추고, <b>화면을 누른 채 유지</b>하세요.' },
      { img: 'bs_gauge', h: '투구 게이지', t: '누르고 있으면 게이지 바늘이 움직여요. <b>가운데에서 버튼을 떼면</b> 빠르고 정확한 공이 나갑니다.',
        m: '누르고 있으면 게이지 바늘이 움직여요. <b>가운데에서 손가락을 떼면</b> 빠르고 정확한 공이 나갑니다.' },
      { img: 'bs_throw', h: '송구', t: '수비 중 공을 잡으면 <b>마우스로 조준점을 동료 수비수에게 맞추고 클릭</b>해 던집니다. 가만히 있으면 자동으로 던져요.',
        m: '수비 중 공을 잡으면 <b>던질 동료 수비수를 탭</b>해 던집니다. 가만히 있으면 자동으로 던져요.' } ] },
    dodge: { name: '피구장', pages: [
      { img: 'dg_catch', h: '캐치', t: '공이 나에게 날아오면 <b>붉은색</b>으로 바뀌어요. 그때 <b>클릭</b>하면 공을 잡습니다. 등 뒤로 오는 공과 금색 필살 슛은 잡을 수 없어요.',
        m: '공이 나에게 날아오면 <b>붉은색</b>으로 바뀌어요. 그때 <b>화면을 탭</b>하면 공을 잡습니다. 등 뒤로 오는 공과 금색 필살 슛은 잡을 수 없어요.' },
      { img: 'dg_aim', h: '조준', t: '공을 쥐면 화면 가운데 <b>조준점</b>이 생겨요. <b>마우스를 움직여</b> 맞힐 상대에게 맞추세요. <b>오른쪽 버튼을 누르고 있으면</b> 가까운 상대를 자동 조준합니다.',
        m: '공을 쥐면 화면 가운데 <b>조준점</b>이 생겨요. <b>화면을 끌어</b>(자이로를 켰다면 휴대폰을 돌려) 맞힐 상대에게 맞추세요. 왼쪽 아래 <b>목표 집중 버튼</b>을 켜면 가까운 상대를 자동 조준합니다.' },
      { img: 'dg_gauge', h: '던지기 게이지', t: '<b>왼쪽 버튼을 누르고 있으면</b> 게이지 바늘이 움직이고, <b>떼면</b> 조준점으로 던집니다. 가운데에서 뗄수록 빠른 공! 누르는 동안에도 조준은 바꿀 수 있어요. 가만히 있으면 잠시 뒤 자동으로 던져요.',
        m: '<b>화면을 누르고 있으면</b> 게이지 바늘이 움직이고, <b>손가락을 떼면</b> 조준점으로 던집니다. 가운데에서 뗄수록 빠른 공! 가만히 있으면 잠시 뒤 자동으로 던져요.' },
      { img: 'dg_special', h: '필살 슛', t: '바늘이 <b>정중앙</b>일 때 떼면 <b>필살 슛</b>! 금색으로 빛나는 가장 빠른 공이고 상대가 잡을 수 없어요. 대신 체력이 10% 줄어요.' },
      { img: 'dg_pass', h: '패스', t: '조준점을 <b>우리 팀원</b>(외야 포함)에게 맞추고 던지면 패스가 됩니다. 패스를 이어 갈수록 공이 빨라지고 상대는 공을 따라 보기 힘들어져요. 아웃돼도 외야에서 계속 던질 수 있어요.' } ] },
  };
  const isMobileUI = () => { try { return matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) { return false; } }; // 튜토리얼 설명: 터치 기기 = 모바일판
  let tutPage = 0, tutDef = null;
  const tutOpen = () => !!tutDef;
  function tutShow() {
    const el = $('#tut'), P = tutDef.pages, p = P[tutPage];
    el.querySelector('.tutTop').textContent = `${tutDef.name} 조작 ${tutPage + 1} / ${P.length}`;
    const img = el.querySelector('img'); img.src = assetV(`assets/tutorial/${p.img}.jpg`);
    el.querySelector('h3').textContent = p.h; el.querySelector('p').innerHTML = (isMobileUI() && p.m) || p.t;
    el.querySelector('.tutDots').innerHTML = P.map((_, i) => `<i class="${i === tutPage ? 'on' : ''}"></i>`).join('');
    el.querySelector('.tutPrev').style.visibility = tutPage ? '' : 'hidden';
    el.querySelector('.tutNext').textContent = tutPage === P.length - 1 ? '시작하기' : '다음';
    const card = el.querySelector('.tutCard'); card.classList.remove('flip'); void card.offsetWidth; card.classList.add('flip');
  }
  const tutPending = sid => { if (!TUT[sid]) return false; try { return !localStorage.getItem('psTut_' + sid); } catch (e) { return true; } };
  let tutInBattle = false; // 전투 중 연 창: 닫을 때 마우스 잠금 (설정에서 다시 보기는 잠금 없음)
  function tutOpenFor(sid, inBattle) { tutDef = TUT[sid]; tutPage = 0; tutInBattle = !!inBattle; $('#tut').classList.remove('hidden'); tutShow(); }
  function tutStart(sid) {
    if (!tutPending(sid)) return;
    tutOpenFor(sid, true);
    try { localStorage.setItem('psTut_' + sid, '1'); } catch (e) {}
  }
  function tutClose() { const was = tutInBattle && !!tutDef; tutDef = null; tutInBattle = false; $('#tut').classList.add('hidden'); if (was && DP && battle && !battle.over) DP.relock(); } // 닫는 클릭 안에서 잠금 (PC)
  // 자이로 시험장: 설정에서 들어가는 전투 없는 기본 아레나(직접 플레이 3D). 상대는 가만히, 피해 없음, 리플레이 기록 없음. 위 패널에서 자이로·감도를 바로 바꿔 봄
  function labShow(on) {
    const el = $('#gyroLab'); if (!el) return; el.classList.toggle('hidden', !on); if (!on) return;
    const G = DP && DP.gyro, has = !!(G && G.has()), mob = isMobileUI();
    el.querySelector('.glNote').textContent = has ? '휴대폰을 돌려 보며 감도를 맞춰 보세요. 상대는 움직이지 않고 피해도 없어요.' : '이 기기에서는 자이로를 쓸 수 없어요 (휴대폰에서 시험해 보세요). 시점 감도는 여기서 맞출 수 있어요.';
    const sw = el.querySelector('.glGyro'), on2 = Settings.get('gyro') === true; sw.classList.toggle('on', on2); sw.disabled = !has; sw.setAttribute('aria-checked', on2 ? 'true' : 'false');
    const rows = [['gyroSensX', '자이로 좌우 감도', 0.4, 2.5], ['gyroSensY', '자이로 위아래 감도', 0.4, 2.5], [mob ? 'dragSens' : 'mouseSens', mob ? '화면 끌기 감도' : '마우스 감도', mob ? 0.4 : 0.3, 3]];
    const base = Settings.get('gyroBase'); el.querySelector('.glBaseV').textContent = typeof base === 'number' ? `저장된 기준 기울기: ${base.toFixed(1)}°` : '기준 기울기: 아직 없음 (켤 때 든 자세)';
    el.querySelector('.glInv').innerHTML = [['gyroInvX', '좌우 반전'], ['gyroInvY', '위아래 반전']].map(([k, l]) => `<span>${l}</span><button type="button" class="switch${Settings.get(k) ? ' on' : ''}" role="switch" data-k="${k}" aria-label="자이로 ${l}"${has ? '' : ' disabled'}><span class="knob"></span></button>`).join('');
    el.querySelectorAll('.glInv .switch').forEach(b => { b.onclick = () => { Settings.set(b.dataset.k, !Settings.get(b.dataset.k)); labShow(true); }; });
    el.querySelector('.glRows').innerHTML = rows.map(([k, l, mn, mx]) => `<label class="glRow"><span>${l}</span><input type="range" min="${mn}" max="${mx}" step="0.1" value="${Settings.get(k) || 1}" data-k="${k}"><b>${(+(Settings.get(k) || 1)).toFixed(1)}×</b></label>`).join('');
    el.querySelectorAll('input[type=range]').forEach(inp => { inp.oninput = () => { inp.nextElementSibling.textContent = (+inp.value).toFixed(1) + '×'; Settings.set(inp.dataset.k, +inp.value); }; });
  }
  if ($('#gyroLab')) {
    $('#gyroLab').querySelector('.glGyro').onclick = () => { const G = DP && DP.gyro; if (!G || !G.has()) return; const want = Settings.get('gyro') !== true;
      if (!want) { Settings.set('gyro', false); labShow(true); return; } const fail = () => { Settings.set('gyro', false); labShow(true); $('#gyroLab').querySelector('.glNote').textContent = '자이로 권한을 받지 못했어요. 브라우저(사이트) 설정에서 동작·방향 센서를 허용한 뒤 다시 켜 주세요.'; };
      Promise.resolve(G.request()).then(ok => { if (!ok) return fail(); Settings.set('gyro', true); G.reset(); labShow(true); }, fail); };
    $('#gyroLab').querySelector('.glReset').onclick = () => { if (DP && DP.gyro) DP.gyro.reset(); };
    $('#gyroLab').querySelector('.glBase').onclick = () => { const G = DP && DP.gyro; if (!G) return; if (G.setBase()) labShow(true); else $('#gyroLab').querySelector('.glNote').textContent = '자이로 값을 아직 못 받았어요. 자이로 시점을 켠 뒤 다시 눌러 주세요.'; };
    setInterval(() => { const el = $('#gyroLab'); if (!el || el.classList.contains('hidden') || !DP || !DP.gyro) return; const o = DP.gyro.read(); // 실시간 센서 값
      el.querySelector('.glLive').textContent = o ? `α ${o.a == null ? '-' : o.a.toFixed(1)} · β ${o.b.toFixed(1)} · γ ${o.g.toFixed(1)}  →  방위 ${o.h == null ? '-' : o.h.toFixed(0)}° · 위아래 ${o.e == null ? '-' : o.e.toFixed(1)}°` : '센서 값 없음'; }, 200);
    $('#gyroLab').querySelector('.glExit').onclick = () => { labShow(false); gyroTutClose(); $('#reselect').onclick(); };
  }
  // 자이로 튜토리얼: 자이로를 처음 켜면 자이로 시험장으로 와서 두 단계 (1. 편하게 잡고 기준 저장 2. 몸을 가로로 한 바퀴 돌려 다시 상대 보기). 그동안 시험장 패널은 숨김, 끝나면 시험장으로
  const GT_TURN = 330; let gt = null;
  function gyroTutDone() { try { return localStorage.getItem('psGyroTut') === '1'; } catch (e) { return false; } }
  function gyroTutStart() { const el = $('#gyroTut'); if (!el) return; if (DP && DP.gyro) DP.gyro.closePopup(); gt = { step: 1, ok: 0 }; el.classList.remove('hidden'); gyroTutShow(); }
  function gyroTutClose() { gt = null; const el = $('#gyroTut'); if (el) el.classList.add('hidden'); }
  function gyroTutEnd(done) { if (done) try { localStorage.setItem('psGyroTut', '1'); } catch (e) {} gyroTutClose(); if (battle && battle.noCombat) labShow(true); }
  function gyroTutShow() {
    const el = $('#gyroTut'); if (!el || !gt) return; const G = DP && DP.gyro;
    el.querySelector('.gtStep').textContent = gt.step === 3 ? '' : `${gt.step} / 2`;
    const T = el.querySelector('.gtTitle'), X = el.querySelector('.gtText'), M = el.querySelector('.gtMain'), bar = el.querySelector('.gtBar');
    M.classList.toggle('hidden', gt.step !== 1); el.querySelector('.gtSkip').classList.toggle('hidden', gt.step === 3); bar.classList.toggle('hidden', gt.step !== 2);
    if (gt.step === 1) { T.textContent = '휴대폰을 편하게 잡아 주세요'; X.innerHTML = '게임할 때처럼 가장 편한 자세로 잡은 다음<br><b>지금 자세를 기준으로</b>를 눌러 주세요.'; M.textContent = '지금 자세를 기준으로'; }
    else if (gt.step === 2) { T.textContent = '가로로 한 바퀴 돌아 보세요'; X.innerHTML = '휴대폰을 든 채 몸을 가로로 한 바퀴 돌려<br>다시 상대가 보이는지 확인해 주세요.'; }
    else { T.textContent = '성공! 🎉'; X.innerHTML = '자이로 준비가 끝났어요.<br>시험장에서 감도를 더 맞출 수 있어요.'; }
    gyroTutTick();
  }
  function gyroTutTick() {
    const el = $('#gyroTut'); if (!el || !gt) return; const G = DP && DP.gyro; if (!G) return; const live = el.querySelector('.gtLive');
    if (gt.step === 1) { const o = G.read(); live.textContent = o && o.e != null ? `지금 기울기 ${o.e.toFixed(1)}°` : '센서 값을 기다리는 중…'; return; }
    if (gt.step !== 2) { live.textContent = ''; return; }
    const deg = Math.abs(G.turn()), k = Math.min(1, deg / GT_TURN), seen = k >= 1 && G.foeSeen();
    el.querySelector('.gtBar i').style.width = (k * 100).toFixed(0) + '%';
    live.textContent = k < 1 ? `돌린 각도 ${Math.round(deg)}° / 360°` : seen ? '상대가 보여요!' : '거의 다 왔어요. 상대가 보이게 마저 돌려 주세요';
    if (seen && ++gt.ok >= 3) { gt.step = 3; gyroTutShow(); setTimeout(() => { if (gt && gt.step === 3) gyroTutEnd(true); }, 1500); } else if (!seen) gt.ok = 0; // 잠깐 스친 것 말고 상대를 0.3초 이상 보면 성공
  }
  if ($('#gyroTut')) {
    setInterval(gyroTutTick, 100);
    $('#gyroTut').querySelector('.gtSkip').onclick = () => gyroTutEnd(true);
    $('#gyroTut').querySelector('.gtMain').onclick = () => { const G = DP && DP.gyro; if (!G || !gt) return;
      const go = () => { if (!G.setBase()) { $('#gyroTut').querySelector('.gtLive').textContent = '자이로 값을 아직 못 받았어요. 잠시 뒤 다시 눌러 주세요.'; return; } G.turnReset(); gt.step = 2; gyroTutShow(); };
      if (Settings.get('gyro') === true) return go();
      Promise.resolve(G.request()).then(ok => { if (!ok) { $('#gyroTut').querySelector('.gtLive').textContent = '자이로 권한을 받지 못했어요. 브라우저 설정에서 동작·방향 센서를 허용해 주세요.'; return; } Settings.set('gyro', true); setTimeout(go, 400); }, () => {}); };
  }
  function gyroTutGo() { // 자이로를 처음 켬 → 시험장으로 (이미 시험장이면 그 자리에서)
    if (gt) return; if (typeof Settings.close === 'function') Settings.close();
    if (battle && battle.noCombat && !battle.over) { labShow(false); gyroTutStart(); } else startBattle({ practice: true, gyroTut: true });
  }
  if (typeof Settings !== 'undefined') Settings.on((k, v) => { if (k === 'gyro' && v === true && !gyroTutDone() && DP && DP.gyro && DP.gyro.has()) setTimeout(gyroTutGo, 0); });
  if (typeof Settings !== 'undefined') Settings.define([{ key: 'gyroLab', group: '자이로', dev: 'mobile', label: '자이로 시험장', desc: '전투 없는 경기장에서 자이로를 맞춰 봐요.', type: 'buttons',
    buttons: [{ label: '들어가기', onClick: () => { Settings.close(); startBattle({ practice: true }); } }] }]);
  if (typeof Settings !== 'undefined') Settings.define([{ key: 'tutReplay', group: '튜토리얼', wide: true, label: '튜토리얼 다시 보기', desc: '보고 싶은 조작 설명을 고르세요.', type: 'buttons',
    buttons: [{ label: '🏀 농구장', onClick: () => tutOpenFor('basket') }, { label: '⚾ 야구장', onClick: () => tutOpenFor('baseball') }, { label: '🔴 피구장', onClick: () => tutOpenFor('dodge') }, { label: '🧭 자이로', dev: 'mobile', onClick: () => { Settings.close(); startBattle({ practice: true, gyroTut: true }); } }, { label: '🧬 진화 연구소', onClick: () => { Settings.close(); if (window.LAB_UI) { LAB_UI.open(); LAB_UI.openTut(0); } } }] }]);
  if ($('#tut')) {
    $('#tut').querySelector('.tutNext').onclick = () => { if (tutPage < tutDef.pages.length - 1) { tutPage++; tutShow(); } else tutClose(); };
    $('#tut').querySelector('.tutPrev').onclick = () => { if (tutPage > 0) { tutPage--; tutShow(); } };
    $('#tut').querySelector('.tutSkip').onclick = tutClose;
  }
  function buildHud() {
    hud = []; if (window.SkillHud) SkillHud.reset(); // 스킬 아이콘 줄 (js/skillicons.js, 화면 전용 — 전투 값은 읽기만)
    [0, 1].forEach(i => {
      const mem = battle.u.filter(u => u.team === i), f = frames[i], face = mem[mem.length - 1];
      f.innerHTML = frameHTML[i]; f.classList.toggle('duo', mem.length > 1); f.dataset.form = ''; f._endT = null; f._shT = 0; // 초상화 종료 애니메이션·흔들림 초기화
      f.querySelector('img').src = Sprites.get(face.def).portrait;
      if (mem.length > 1) { // 2인 팀: 한 프레임 안에 작은 체력 바 2줄
        f.querySelector('.info').innerHTML = mem.map((u, k) => `<div class="drow" data-k="${k}"><div class="dl"><span class="dn">${label(u)}</span><span class="dh"></span></div><div class="hpbar sm"><div class="lag"></div><div class="fill"></div></div></div>`).join('');
        mem.forEach((u, k) => { const row = f.querySelectorAll('.drow')[k]; if (window.SkillHud) SkillHud.attach(u, row, true); hud.push({ u, f, face, row, disp: u.maxHp, lag: u.maxHp, hold: 0, fill: row.querySelector('.fill'), lagEl: row.querySelector('.lag'), num: row.querySelector('.dh') }); });
        return;
      }
      const u = mem[0];
      f.querySelector('.nm').textContent = label(u);
      const rb = f.querySelector('.resbars'); rb.innerHTML = ''; // 자원 바 (display: 'bar')
      if (battle.race) rb.insertAdjacentHTML('beforeend', `<div class="resb lap" data-k="__lap" title="랩 진행" style="color:#f0f0f0"><div class="rf" style="background:repeating-linear-gradient(90deg,#f4f4f4 0 4px,#9aa0a8 4px 8px)"></div></div>`);
      for (const [k, R] of Object.entries(u.def.resources || {})) if (R.display === 'bar') rb.insertAdjacentHTML('beforeend', `<div class="resb" data-k="${k}" title="${R.name}" style="color:${R.color}"><div class="rf" style="background:${R.color}"></div></div>`);
      for (const X of (window.HUD_EXT || [])) X.init && X.init(u, f, battle); // 캐릭터 확장 HUD (듀얼리스트 패/덱/묘지/함정)
      if (window.SkillHud) SkillHud.attach(u, f); // HP 바 아래 스킬 아이콘 줄 (프레임 맨 아래 한 줄)
      hud.push({ u, f, face: u, single: true, disp: u.maxHp, lag: u.maxHp, hold: 0, fill: f.querySelector('.fill'), lagEl: f.querySelector('.lag'), num: f.querySelector('.hpnum') });
    });
  }
  function showResult(w) {
    $('#winImg').src = Sprites.get(w.fdef).portrait;
    $('#winImg').style.borderColor = TEAM_COL[w.team];
    const fl = battle.fallen, rt = battle.resultText && battle.resultText(label), duo = battle.u.filter(u => u.team === w.team && !u.summon).length > 1;
    $('#winTxt').textContent = rt || (fl ? `${label(fl)} 크레바스에 추락! ${teamLabel(w.team)} 승리!` : `${teamLabel(w.team)} 승리!`);
    $('#winTxt').style.fontSize = (fl || rt || duo) ? '17px' : '';
    $('#winSub').textContent = battle.escape ? `${battle.escape.map.name} · ${(battle.escape.endTime ?? battle.time).toFixed(1)}초 · ${battle.escape.clear ? '클리어' : '실패'}` : `${(STAGE_DEFS[battle.stageId] || STAGE_DEFS[stageId]).name} · 전투 시간 ${battle.time.toFixed(1)}초 · 남은 체력 ${Math.ceil(w.hp)}/${w.maxHp}`; // 스테이지 이름: 처음 고른 stageId 가 아니라 전투가 끝난 스테이지 (battle.stageId: 아오오니 문·루인·아드라 등 스테이지 교체 반영)
    const st = $('#winStats'); // 결과 요약: 팀별 총 피해 · 최대 한방 · 스킬 사용 (탈출맵 제외)
    if (st) { if (battle.escape) st.innerHTML = ''; else {
      const f = v => Math.round(v).toLocaleString('ko-KR'), row = (k, a) => `<div class="rsr"><b class="t0${a[0] > a[1] ? ' hi' : ''}">${f(a[0])}</b><span>${k}</span><b class="t1${a[1] > a[0] ? ' hi' : ''}">${f(a[1])}</b></div>`;
      st.innerHTML = row('총 피해', RS.dmg) + row('최대 한방', RS.max) + row('스킬 사용', RS.sk); } }
    $('#result').classList.remove('hidden');
  }
  $('#again').onclick = () => startBattle();
  $('#logBtn').onclick = () => {
    const L = $('#flList');
    L.innerHTML = fullLog.map(r => `<div class="logl${r.cls}"><span class="flt">${fmtT(r.t)}</span>${r.html}</div>`).join('') || '<div class="logl">기록 없음</div>';
    $('#flCount').textContent = `${fullLog.length}줄${fullLog.length >= FULL_LOG_MAX ? ' (최대)' : ''}`;
    $('#fullLog').classList.remove('hidden'); L.scrollTop = 0;
  };
  $('#flClose').onclick = () => $('#fullLog').classList.add('hidden');
  $('#flCopy').onclick = () => {
    const tmp = document.createElement('div');
    const text = fullLog.map(r => { tmp.innerHTML = r.html; return `[${fmtT(r.t)}] ${tmp.textContent}`; }).join('\n');
    const done = ok => { $('#flCopy').textContent = ok ? '복사됨' : '실패'; setTimeout(() => { $('#flCopy').textContent = '복사'; }, 1200); };
    const fallback = () => { try { const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove(); done(ok); } catch (e) { done(false); } };
    try { if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(() => done(true), fallback); else fallback(); } catch (e) { fallback(); }
  };
  $('#reselect').onclick = () => {
    Sfx.stopChar(); Sfx.bgmStop(); // 나가기(캐릭터 선택·탈출맵 화면으로)
    battle = null; if (escMap) { escMap = null; if (window.ESC_UI) { $('#result').classList.add('hidden'); $('#hud').classList.add('hidden'); $('#bottom').classList.add('hidden'); ESC_UI.open(); return; } }
    screenFade(-1); $('#result').classList.add('hidden'); $('#hud').classList.add('hidden'); $('#bottom').classList.add('hidden');
    $('#select').classList.remove('hidden');
    active = 0; refresh();
  };

  // ---------- 일시정지 메뉴 (❚❚ 버튼 · PC Esc) ----------
  // 열린 동안: 시뮬 스텝·화면 효과·직접 플레이 입력 정지 (loop). 시뮬 상태를 바꾸지 않으므로 결정성·리플레이 무관 (멈춘 시간은 스텝 수에 안 들어감)
  // 못 여는 때: 리플레이(자체 ❚❚·✕ 조작), 자이로 시험장(자체 나가기), 튜토리얼·조작 방식·자이로 묻는 창, 결과·전체 로그 창, 전투가 끝난 뒤
  // 그만두기: 확인 → 이번 판 기록(REC.cur) 버림 → '다시 고르기'와 같은 흐름 (캐릭터 선택 / 탈출맵이면 탈출맵 화면). REC.last(지난 완료 판 리플레이)는 그대로
  const PZ = { on: false, t: -9 };
  const pzEl = $('#pause'), pzBtn = $('#pauseBtn'), pzVis = q => { const e = $(q); return !!e && !e.classList.contains('hidden'); };
  function pzCan() { return !!(battle && !battle.over && !battle.noCombat && !RP.on && !VID.active && !tutOpen() && !(DP && DP.blocking()) && !pzVis('#ctrlAsk') && !pzVis('#result') && !pzVis('#fullLog') && !pzVis('#select')); }
  function pzSync() { const show = pzCan() && !PZ.on; if (pzBtn.classList.contains('hidden') === show) pzBtn.classList.toggle('hidden', !show); if (PZ.on && !battle) pzClose(); }
  function pzAsk(on) { pzEl.querySelector('.pzMain').classList.toggle('hidden', on); pzEl.querySelector('.pzAsk').classList.toggle('hidden', !on); pzEl.querySelector('.pzHint').textContent = on ? 'Esc 로 취소' : 'Esc 로 계속하기'; }
  function pzOpen() {
    if (PZ.on || !pzCan()) return;
    PZ.on = true; PZ.t = performance.now(); Sfx.stopChar(); // 이어지는 긴 캐릭터 소리 정지 (배경음은 유지)
    pzEl.querySelector('.pzSub').textContent = `${$('#stageName').textContent} · ${battle.time.toFixed(1)}초`;
    pzEl.querySelector('.pzQuit').textContent = escMap ? '그만두기 (탈출맵 화면으로)' : '그만두기';
    pzAsk(false); pzEl.classList.remove('hidden'); pzBtn.classList.add('hidden');
    if (DP) DP.setActive(false); // 바로 마우스 잠금 해제 (다음 프레임을 기다리지 않음)
  }
  function pzClose() { if (!PZ.on) return; PZ.on = false; pzEl.classList.add('hidden'); Settings.close(); }
  function pzResume(click) { // click: 버튼 클릭 안 → 마우스 다시 잠금 (Esc 키는 브라우저가 잠금 요청을 거부하므로 다음 전장 클릭에 잠금)
    if (!PZ.on) return; pzClose(); last = performance.now(); // 멈춘 동안의 시간을 한꺼번에 돌리지 않게
    if (click && DP && dpLive() && !RP.on) DP.relock();
  }
  function pzQuit() { pzClose(); REC.cur = null; $('#reselect').onclick(); } // 그만둔 판: 리플레이·결과에 남기지 않음
  pzBtn.onclick = e => { e.preventDefault(); pzOpen(); if (pzBtn.blur) pzBtn.blur(); };
  pzEl.querySelector('.pzGo').onclick = () => pzResume(true);
  pzEl.querySelector('.pzSet').onclick = () => Settings.open(); // 설정 창(z 16)이 메뉴 위에 뜸 → 닫으면 메뉴로
  pzEl.querySelector('.pzQuit').onclick = () => pzAsk(true);
  pzEl.querySelector('.pzNo').onclick = () => pzAsk(false);
  pzEl.querySelector('.pzYes').onclick = pzQuit;
  addEventListener('keydown', e => {
    if (e.key !== 'Escape' && e.code !== 'Escape') return;
    if (PZ.on) {
      e.preventDefault(); if (e.repeat || performance.now() - PZ.t < 350) return; // 잠금이 풀리며 열린 직후 같은 Esc 로 바로 닫히지 않게
      if (pzVis('#settings')) Settings.close(); else if (!pzEl.querySelector('.pzAsk').classList.contains('hidden')) pzAsk(false); else pzResume(false);
      return;
    }
    if (!e.repeat && pzCan() && !pzVis('#settings')) { e.preventDefault(); pzOpen(); }
  }, true);
  if (DP && DP.onLockLost) DP.onLockLost(() => { if (dpLive() && !RP.on) pzOpen(); }); // 직접 플레이: Esc(또는 창 전환)로 마우스 잠금이 풀리면 메뉴 (Esc keydown 은 브라우저가 먹을 수 있음)

  // 스크롤 표시: 스크롤 바는 숨기고, 무엇이든 스크롤하는 동안에만 그 영역 오른쪽(가로면 아래쪽)에 위치 막대를 잠깐 띄움 (0.7초 뒤 사라짐)
  (() => {
    const bars = {}; let hideT = 0;
    const bar = k => bars[k] || (bars[k] = Object.assign(document.createElement('div'), { className: 'scrollInd' }), document.body.appendChild(bars[k]), bars[k]);
    document.addEventListener('scroll', ev => {
      const el = ev.target === document ? document.scrollingElement : ev.target; if (!el || !el.getBoundingClientRect) return;
      const r = el.getBoundingClientRect(); if (!r.width || !r.height) return;
      const show = (k, on, len, pos, size) => { const b = bar(k); if (!on) { b.classList.remove('on'); return; } Object.assign(b.style, size(len, pos)); b.classList.add('on'); };
      const vy = el.scrollHeight > el.clientHeight + 1, vx = el.scrollWidth > el.clientWidth + 1;
      const th = Math.max(18, r.height * el.clientHeight / el.scrollHeight), ty = r.top + (r.height - th) * (el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight));
      show('y', vy, th, ty, (l, p) => ({ left: (r.right - 5) + 'px', top: p + 'px', width: '3px', height: l + 'px' }));
      const tw = Math.max(18, r.width * el.clientWidth / el.scrollWidth), tx = r.left + (r.width - tw) * (el.scrollLeft / Math.max(1, el.scrollWidth - el.clientWidth));
      show('x', vx && el.scrollLeft > 0, tw, tx, (l, p) => ({ left: p + 'px', top: (r.bottom - 5) + 'px', width: l + 'px', height: '3px' }));
      clearTimeout(hideT); hideT = setTimeout(() => { for (const k in bars) bars[k].classList.remove('on'); }, 700);
    }, true);
  })();
  function hpTicks(H) { // 체력 바 눈금: 100·200·250·500·1000… 중 눈금이 12개 이하가 되는 가장 작은 단위. P2 는 오른쪽(차오른 쪽)부터 잼
    const bar = H.fill.parentElement, max = H.u.maxHp; bar.querySelectorAll('.tk').forEach(e => e.remove());
    if (!(max > 0) || !Number.isFinite(max)) return;
    const unit = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find(v => max / v <= 12) || 10000, side = H.f.classList.contains('right') ? 'right' : 'left';
    for (let v = unit; v < max - unit * 0.15; v += unit) { const t = document.createElement('div'); t.className = 'tk' + ((v / unit) % 5 === 0 ? ' big' : ''); t.style[side] = (v / max * 100) + '%'; bar.appendChild(t); }
  }
  // 초상화 상태이상 애니메이션 종류 (상태 id → 종류). 없는 상태는 'pulse'(살짝 숨쉬기). P_PRI: 뒤일수록 우선
  const P_KIND = { stun: 'spinZ', confusion: 'spinY', paralysis: 'shiver', mcShock: 'shiver', trSwinging: 'whirl', lzFlat: 'flat',
    petrify: 'stone', gStop: 'stone', dioFrozen: 'frozen', gFrozen: 'frozen', lmFrozen: 'frozen', clsFreeze: 'frozen', snStill: 'frozen', arHalt: 'frozen',
    gSleep: 'sleep', snSleep: 'sleep', poison: 'sway', control: 'sway', pin: 'squeeze', bind: 'squeeze', clawed: 'squeeze', trGrabbed: 'squeeze', clsCaught: 'squeeze',
    daoBubble: 'float', flinch: 'flinch', slBleed: 'bleed', pgBubble: 'float', weaken: 'droop', kiDown: 'droop', bzTired: 'droop', slow: 'droop', daoSlow: 'droop', resistDown: 'droop' };
  const P_PRI = ['pulse', 'droop', 'sway', 'bleed', 'float', 'flinch', 'squeeze', 'sleep', 'spinY', 'shiver', 'frozen', 'stone', 'flat', 'spinZ', 'whirl'];
  const pTurn = (s, T) => s.dur > 0 ? Math.min(1, Math.max(0, 1 - s.t / s.dur)) : (T * 0.8) % 1; // 지속 시간 동안 0→1 (지속 시간이 없으면 계속 돎)
  const P_ANIM = { // tf(상태, 전투 시간) → CSS transform. o: 기준점, fl: 필터
    spinZ: { tf: (s, T) => `rotate(${Math.round(360 * pTurn(s, T))}deg)` }, // 기절: 남은 시간에 맞춰 시계 방향 한 바퀴
    spinY: { tf: (s, T) => `perspective(140px) rotateY(${Math.round(360 * pTurn(s, T))}deg)` }, // 혼란: 남은 시간에 맞춰 세로축 한 바퀴
    whirl: { tf: (s, T) => `rotate(${(T * 1080) % 360}deg)` }, // 자이언트 스윙: 빙글빙글
    shiver: { tf: (s, T) => { const a = s.freeze > 0 ? 3 : 1.4; return `translate(${Math.round(Math.sin(T * 173.3) * a)}px, ${Math.round(Math.sin(T * 131.9 + 1) * a * 0.6)}px)`; } }, // 마비·감전: 덜덜 (굳는 순간 더 크게)
    flat: { tf: () => 'scale(1.18, .5)', o: '50% 100%' }, // 납작
    stone: { tf: () => '', fl: 'grayscale(1) brightness(.9)' }, // 석화·시간 정지: 굳은 흑백
    frozen: { tf: (s, T) => `translateX(${Math.floor(T * 1.2) % 2 && (T * 1.2) % 1 < 0.12 ? (Math.sin(T * 150) > 0 ? 1 : -1) : 0}px)`, fl: 'saturate(.55) brightness(1.08)' }, // 빙결·정지: 멈춘 채 가끔 바르르
    sleep: { tf: (s, T) => `translateY(${(3 + Math.sin(T * 2.4) * 1.5).toFixed(1)}px) rotate(-14deg) scale(.95)`, o: '50% 100%', fl: 'brightness(.85)' }, // 수면: 고개 숙이고 천천히 숨
    sway: { tf: (s, T) => `rotate(${(Math.sin(T * 3) * 9).toFixed(1)}deg)`, o: '50% 90%' }, // 독·조종: 어질어질 좌우로 흔들
    squeeze: { tf: (s, T) => `translateX(${Math.round(Math.sin(T * 55))}px) scale(.82, 1.05)`, o: '50% 100%' }, // 제압·속박·붙잡힘: 옆에서 조여 버둥
    float: { tf: (s, T) => `translateY(${(Math.sin(T * 3) * 3).toFixed(1)}px) scale(.9)` }, // 물방울 감옥: 둥둥
    flinch: { tf: (s, T) => `scale(${(0.86 + 0.04 * Math.sin(T * 40)).toFixed(3)})` }, // 움찔
    droop: { tf: (s, T) => `translateY(4px) scale(.93) rotate(${(Math.sin(T * 1.6) * 3).toFixed(1)}deg)`, o: '50% 100%', fl: 'brightness(.78)' }, // 쇠약·탈진·둔화: 축 처짐
    bleed: { tf: (s, T) => { const p = (T * 2) % 1, k = p < 0.18 ? Math.sin(p / 0.18 * Math.PI) : 0; return `translateY(${(k * 2).toFixed(1)}px) rotate(${(-k * 4).toFixed(1)}deg) scale(${(1 - k * 0.05).toFixed(3)})`; }, o: '50% 100%', fl: 'saturate(1.25)' }, // 출혈: 0.5초마다 아픈 듯 움찔 (붉은 덧칠은 tint)
    pulse: { tf: (s, T) => `scale(${(0.95 + 0.04 * Math.sin(T * 6)).toFixed(3)})` },
  };
  function updateHud(dt) {
    for (const H of hud) {
      const u = H.u, f = H.f;
      H.disp += (u.hp - H.disp) * Math.min(1, dt * 12);
      if (u.hp < H.lag) { H.hold += dt; if (H.hold > 0.35) H.lag += (u.hp - H.lag) * Math.min(1, dt * 4); }
      else { H.lag = u.hp; H.hold = 0; }
      if (Math.abs(H.lag - u.hp) < 0.5) H.hold = 0;
      const r = H.disp / u.maxHp;
      H.fill.style.width = (r * 100) + '%';
      H.fill.style.backgroundColor = r > 0.5 ? '#6fd38a' : r > 0.2 ? '#f2c94c' : '#ef6b5b';
      const dz = r <= 0.2 && !u.dead && !battle.over; if (H.dz !== dz) { H.dz = dz; H.fill.classList.toggle('danger', dz); } // 위기 표시: 체력 20% 이하면 바가 맥박치듯 밝아짐
      H.lagEl.style.width = (H.lag / u.maxHp * 100) + '%';
      if (H.tickMax !== u.maxHp) { H.tickMax = u.maxHp; hpTicks(H); } // 체력 눈금 (최대 체력이 바뀌면 다시)
      const drop = (H.prevHp ?? u.hp) - u.hp; H.prevHp = u.hp;
      if (drop >= u.maxHp * 0.015 && !u.dead) { f._shA = Math.max(f._shT > 0 ? f._shA || 0 : 0, Math.min(3, 1 + drop / u.maxHp * 25)); f._shT = 0.2; } // 큰 피격: 초상화 흔들림 (작은 지속 피해는 무시)
      H.num.textContent = H.single ? `${Math.ceil(u.hp)} / ${u.maxHp}` : `${Math.ceil(u.hp)}`;
      if (H.row) H.row.classList.toggle('down', u.dead);
      if (u === H.face) { const fd = H.face.fdef; if (f.dataset.form !== fd.id) { f.dataset.form = fd.id; f.querySelector('img').src = Sprites.get(fd).portrait; } } // 오니화/변신 초상화
      if (H.single) for (const X of (window.HUD_EXT || [])) X.update && X.update(u, f);
      if (H.single) f.querySelectorAll('.resb').forEach(el => { if (el.dataset.k === '__lap') { el.firstChild.style.width = ((u.lap ? u.lap.prog : 0) * 100) + '%'; return; } const R = u.def.resources[el.dataset.k], v = u.res[el.dataset.k] || 0; el.firstChild.style.width = (v / R.max * 100) + '%'; el.classList.toggle('full', v >= R.max); });
    }
    for (const f of frames) { // 초상화 틀(.pf) 째로 움직임: 상태이상 애니메이션 + 큰 피격 흔들림 (화면 전용, 전투 값은 읽기만)
      const H = hud.find(h => h.f === f), pf = f.querySelector('.pf'); if (!H || !pf) continue;
      const u = H.face; let tt = pf.querySelector('.stt'); if (!tt) { tt = document.createElement('i'); tt.className = 'stt'; pf.appendChild(tt); }
      let best = null, bp = -1; // 여럿이면 우선순위가 높은 것 하나
      if (!u.dead) for (const st of u.statuses || []) { const d = STATUS_DEFS[st.id]; if (!d || d.positive) continue; const k = P_KIND[st.id] || 'pulse', pr = P_PRI.indexOf(k); if (pr > bp) { bp = pr; best = st; } }
      let tf = '', org = '', fl = '';
      if (best) {
        const d = STATUS_DEFS[best.id], A = P_ANIM[P_KIND[best.id] || 'pulse'], blink = best.t < 0.6 ? 0.55 + 0.45 * Math.cos(best.t * 10) ** 2 : 1;
        tf = A.tf(best, battle.time); org = A.o || ''; fl = A.fl || '';
        tt.style.background = d.tint || d.color; tt.style.opacity = (d.tint ? Math.min(0.5, Math.max(0.22, (d.tintA || 0.2) * 1.5)) : 0.18) * blink;
      } else if (tt.style.opacity !== '0') tt.style.opacity = 0;
      if (!best && !u.dead && !battle.over && u.hp <= u.maxHp * 0.2) { // 위기(체력 20% 이하): 거친 숨 — 들썩이며 눌렸다 펴지고, 휘청 기울고, 가끔 비틀 (상태이상이 있으면 그쪽이 우선)
        const T = battle.visualTime, br = Math.sin(T * 5.5), wob = Math.sin(T * 1.3) * 5 + (Math.sin(T * 0.7) > 0.93 ? Math.sin(T * 40) * 4 : 0);
        tf = `translateY(${(1.5 + br * 1.5).toFixed(1)}px) rotate(${wob.toFixed(1)}deg) scale(${(1 + br * 0.03).toFixed(3)}, ${(1 - br * 0.05).toFixed(3)})`; org = '50% 100%'; fl = 'saturate(.75) brightness(.88)';
      }
      if (battle.over) { // 경기 종료: 상태이상은 더 진행되지 않으므로 초상화 애니메이션을 끝까지 마치고 멈춤 (회전은 남은 바퀴를 0.6초에 마저 돌고, 그 밖은 0.45초에 걸쳐 제자리로)
        if (f._endT == null) { const k0 = best ? P_KIND[best.id] || 'pulse' : null; f._endT = 0; f._endK = k0; f._endQ = best && (k0 === 'spinZ' || k0 === 'spinY') ? pTurn(best, battle.time) : 0; }
        f._endT += dt; const K = f._endK;
        if (K === 'spinZ' || K === 'spinY') { const p = Math.min(1, f._endT / 0.6), deg = Math.round(360 * (f._endQ + (1 - f._endQ) * easeOut(p))); tf = p >= 1 ? '' : K === 'spinZ' ? `rotate(${deg}deg)` : `perspective(140px) rotateY(${deg}deg)`; fl = ''; pf.style.transition = 'none'; }
        else { tf = ''; fl = ''; pf.style.transition = 'transform .45s ease-out, filter .45s ease-out'; }
        tt.style.transition = 'opacity .3s'; tt.style.opacity = 0;
      }
      if (f._shT > 0) { f._shT -= dt; const k = Math.max(0, f._shT / 0.2) * f._shA, t = f._shT * 90; tf = `translate(${Math.round(Math.sin(t) * k)}px, ${Math.round(Math.cos(t * 1.3) * k * 0.5)}px) ` + tf; } // 큰 피격: 0.2초 동안 1~3px
      tf = tf.trim(); if (tf === 'none') tf = '';
      if (pf.style.transform !== tf) pf.style.transform = tf; if (pf.style.transformOrigin !== org) pf.style.transformOrigin = org; if (pf.style.filter !== fl) pf.style.filter = fl;
    }
    if (window.SkillHud) SkillHud.update(dt); // 스킬 아이콘 쿨타임·사용 표시 (읽기만)
    if (battle.over && battle._tEnd == null) battle._tEnd = battle.time; // 경기 종료 시각에서 타이머 멈춤 (전투는 종료 연출 동안 계속 돌아감)
    $('#timer').textContent = (battle.over ? battle._tEnd : battle.time).toFixed(1) + 's';
  }
  if (window.SkillHud) hudEl.addEventListener('click', e => SkillHud.tip(e)); // 아이콘 누르면 스킬 이름

  // ---------- 루프 (고정 스텝) ----------
  const STEP = 1 / 120;
  let last = performance.now(), acc = 0;
  // 배경음악 상태 맞추기 (매 프레임, 소리 전용 — 전투 상태·난수에 영향 없음). 바베큐 불판만, 탈출맵 제외
  const bgmTok = new WeakMap(); let bgmN = 0;
  function bgmSync() {
    const b = battle;
    if (!b || b.escape || escMap || b.stageId !== 'bbq' || !$('#select').classList.contains('hidden')) { Sfx.bgm(null, 'stop'); return; }
    if (!bgmTok.has(b)) bgmTok.set(b, ++bgmN);
    const cmd = RP.on ? (RP.playing ? 'play' : 'pause') : !$('#result').classList.contains('hidden') ? 'fade' : 'play'; // 리플레이: 재생 중만, 실전: 결과 화면에서 페이드아웃
    Sfx.bgm(bgmTok.get(b), cmd);
  }
  // 쓰러진 슈르프가 내던 캐릭터 소리(용변신·드래곤불뿜기 등 긴 소리 포함) 즉시 정지 — 소리 전용(전투 상태·난수 무관), 리플레이도 같은 프레임 처리
  const charDeadDone = new WeakSet();
  function charDeathSync() {
    if (!battle) return;
    for (const u of battle.u) if (u.dead && u.def && u.def.id === 'schurf' && !charDeadDone.has(u)) { charDeadDone.add(u); Sfx.stopCharOf(u); }
  }
  function dpLive() { return !!(battle && DP && (RP.on ? RP.dview : directMode && !VID.active && !escMap) && DP.supported(battle)); } // 리플레이: 시점 전환 버튼(RP.dview) — 카메라만, 입력 없음 // 직접 플레이 3D 시점 (스테이지가 농구장·야구장으로 바뀌면 일반 시점)
  function loop(now) {
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const dpOn = dpLive(); // 리플레이: 시점 전환 버튼(RP.dview) — 카메라만, 입력 없음 // 직접 플레이 3D 시점 (스테이지가 농구장·야구장으로 바뀌면 일반 시점)
    if (battle && !dpOn) battle._dp = false; // 일반 시점으로 돌아오면 3D 전용 표시 끔
    if (DP) DP.setActive(dpOn && !RP.on && !PZ.on && $('#result').classList.contains('hidden') && $('#fullLog').classList.contains('hidden') && !tutOpen()); // 결과·로그 창에서는 입력 끔 (마우스 잠금 해제)
    if (RP.on) RP.frame(dt);
    else if (battle) {
      if (!(dpOn && DP.blocking()) && !tutOpen() && !PZ.on) { // 일시정지 메뉴가 떠 있는 동안 전투 정지 (화면 효과도 멈춤) // 튜토리얼 창이 떠 있는 동안 전투 정지 // 자이로 묻는 창이 떠 있는 동안 전투 정지
        const tk = (window.BASEBALL && BASEBALL.timeK ? BASEBALL.timeK(battle) : 1) * (dpOn && DP.timeK ? DP.timeK(battle, dt) : 1); // 직접 플레이: 송구 조준 슬로모션 (진행 속도만) // 야구장 접전 슬로모션: 화면 진행만 느리게 (시뮬레이션 스텝은 그대로)
        battle.updateVisual(dt * tk);
        if (dpOn) { const A = DP.takeAct(battle); if (A) { const ok = seeded(() => A.kind ? battle.playerAct(A.u, A.kind, A.val) : battle.playerFlip(A.u)); /* 입력 처리 안의 난수(야구 판정·농구 슛)도 시뮬 난수로 → 리플레이 재현 */ DP.acted(battle, A, ok); if (ok) REC.input(battle.u.indexOf(A.u), A.kind, A.val); } } // 반전·스테이지 입력(야구 스윙 등)은 스텝 사이에만 (리플레이 재현)
        acc += dt * speed * tk;
        let n = 0;
        seeded(() => { while (acc >= STEP && n < 60) { battle.update(STEP); acc -= STEP; n++; REC.step(battle); } });
      }
      updateHud(dt);
    }
    pzSync();
    if (wideWant() !== wideOn) fit();
    const hudH = wideOn ? WB.hudH : hudEl.offsetHeight, botTop = wideOn ? WB.botTop : $('#bottom').offsetTop; // 넓은 화면: 카메라 영역은 폰 배치와 같게
    const camView = { x: 0, y: hudH + 4, w: W, h: Math.max(120, (botTop || 560) - hudH - 8) };
    if (battle && battle.escape) ESCAPE.updateCam(battle, window.ESC_CAM || 'fit', dt, camView);
    else if (battle && window.BASEBALL) { if (!dpOn) BASEBALL.updateCam(battle, dt, camView); else if (battle._bsbCam) { battle.cam = null; battle._bsbCam = false; } } // 야구장 카메라 (js/baseball.js, 시각 전용). 직접 플레이는 3D 카메라
    if (battle && window.DODGE && !battle.escape) { if (!dpOn) DODGE.updateCam(battle, dt, camView); else if (battle._dgCam) { battle.cam = null; battle._dgCam = false; } } // 피구대전 카메라 (js/dodge.js, 일반 시점 전용). 직접 플레이는 3D 카메라
    cineSync(); // 홈런 시네마틱 바 (DOM, HUD·하단 UI 위)
    ctx.setTransform(RES, 0, 0, RES, 0, 0);
    camLast = camView; const vidD = VID.active && VID.active.direct;
    if (dpOn) { if (!vidD) DP.draw(ctx, battle, dt, camView); Render.drawTopUnits(ctxTop, battle, RES, 0); } // 직접 시점 녹화 중: 녹화 캔버스에 그린 것을 화면에 옮김 (VID.frame) // 3D 시점: HUD 위 캐릭터 덧그림 없음 (지우기만)
    else {
    Render.draw(ctx, battle);
    Render.drawTopUnits(ctxTop, battle, RES, battle && !wideOn && !hudEl.classList.contains('hidden') ? hudEl.offsetHeight : 0); // 넓은 화면: HUD가 맵 위에 없음
    }
    if (VID.active) { VID.frame(dt); if (vidD && VID.active) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(VID.active.c, 0, 0, ctx.canvas.width, ctx.canvas.height); } }
    bgmSync(); charDeathSync();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
  // 홈런 시네마틱 바: 무대(#stage) 맨 위·맨 아래 끝에 붙인 검은 띠 2개 → 틈 없이 HUD·하단 UI까지 덮음 (그리기 전용, BASEBALL.cine)
  let cineEl = null;
  function cineSync() {
    const c = battle && window.BASEBALL && BASEBALL.cine ? BASEBALL.cine(battle) : null;
    if (!c && !cineEl) return;
    if (!cineEl) { cineEl = ['cineT', 'cineB'].map(id => { const d = document.createElement('div'); d.id = id; stage.appendChild(d); return d; }); }
    const [T, B] = cineEl;
    if (!c) { T.style.display = B.style.display = 'none'; return; }
    const off = cv.offsetTop, SH = stage.clientHeight; // 넓은 화면: 캔버스가 위로 64px 올라가 있음
    T.style.height = Math.round(c.k * Math.max(0, c.y0 + off)) + 'px'; B.style.height = Math.round(c.k * Math.max(0, SH - (c.y1 + off))) + 'px';
    T.style.display = B.style.display = 'block';
  }

  // ================= 리플레이 (최고의 플레이) =================
  // 방식: 화면을 녹화하지 않고 "시드 + 캐릭터 + 스테이지"만 기록. 전투 로직의 난수를 시드로 고정하므로
  // 같은 엔진으로 처음부터 다시 돌리면 실제 전투와 같은 장면이 그대로 재현됨 (스테이지 교체·카드·소환수·회색조 등 전부 실제 렌더러 사용).
  // 되감기 = 처음부터 화면 없이 빠르게 재계산(1분 전투 ≈ 1초 이내). 1초(120스텝)마다 상태 해시를 기록해 재현이 어긋나면 경고.
  const CHECK_EVERY = 120;
  const BUILD = (() => { const s = [CHARACTERS.map(c => c.id).join(','), Object.keys(STAGE_DEFS).join(','), Object.keys(window.CARD_DEFS || {}).length, Object.keys(SKILLS).length].join('|'); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(16); })();
  function hashB(b) { let h = 2166136261; const mix = v => { h = Math.imul(h ^ (v | 0), 16777619); }; mix(b.u.length); mix(b.proj.length); for (const u of b.u) { mix(Math.round(u.x * 10)); mix(Math.round(u.y * 10)); mix(Math.round(u.hp * 10)); } return (h >>> 0).toString(36); }
  function teamHp(b) { return [0, 1].map(t => { const m = b.u.filter(u => u.team === t && !u.summon); const mx = m.reduce((a, u) => a + u.maxHp, 0) || 1; return Math.round(m.reduce((a, u) => a + Math.max(0, u.hp), 0) / mx * 1000) / 1000; }); }
  const HL_KW = [[/붕괴/, 'castle', 20], [/엑조디아|EXODIA/i, 'exodia', 40], [/융합|퓨전|합체/, 'fusion', 22], [/각성|변신|초사이어인|LSS/, 'transform', 22], [/시간 정지/, 'timestop', 12], [/스테이지 파괴/, 'stage', 10]];
  const HL_NAME = { dmg: '대량 피해', kill: '처치', end: '결정타', stage: '스테이지 변경', castle: '백은성 붕괴', exodia: '엑조디아', fusion: '융합', transform: '변신·각성', ult: '필살기', card: '상급 카드', comeback: '역전', timestop: '시간 정지', big: '큰 기술' };
  const REC = {
    cur: null, last: null,
    begin(b, seed) { this.cur = { format: 'psreplay', v: 1, build: BUILD, seed, a: pick[0].id, b: pick[1].id, stage: stageId, mode: battleMode, focusMode, dur: 0, samples: [], ev: [], check: [], inp: [], created: new Date().toISOString() }; this.b = b; this.n = 0; this.nextS = 0; this.dead = new Set(); this.stg = b.stageId; this.seen = new WeakSet(); this.bigT = -9; this.overSeen = false; },
    ev(type, team, w) { if (this.cur && !this.cur.done) this.cur.ev.push([Math.round(this.b.time * 100) / 100, type, team, w]); },
    step(b) {
      const R = this.cur; if (!R || R.done || b !== this.b) return;
      this.n++; if (this.n % CHECK_EVERY === 0) R.check.push([Math.round(b.time * 1000) / 1000, hashB(b)]);
      if (b.time < this.nextS) return; this.nextS = b.time + 0.1;
      R.samples.push([Math.round(b.time * 100) / 100, ...teamHp(b)]);
      for (const u of b.u) if (!u.summon && u.dead && !this.dead.has(u)) { this.dead.add(u); this.ev('kill', 1 - u.team, 8); }
      if (b.stageId !== this.stg) { this.stg = b.stageId; this.ev('stage', -1, 20); }
      for (const t of b.texts) { if (this.seen.has(t)) continue; this.seen.add(t); const s = String(t.txt || '');
        let hit = false; for (const [re, k, w] of HL_KW) if (re.test(s)) { this.ev(k, -1, w); hit = true; break; }
        if (!hit && t.size >= 14 && b.time - this.bigT > 0.6) { this.bigT = b.time; this.ev('big', -1, 8); } }
      if (b.over && !this.overSeen) { this.overSeen = true; this.ev('end', b.winner ? b.winner.team : -1, 4); }
    },
    skill(u, sk) {
      if (!this.cur) return; const sl = (u.skills || []).find(s => s.name === sk);
      if (sl && (sl.ult || sl.cd >= 12)) this.ev('ult', u.team, 18);
      else if (u.def.duelist && window.CARD_DEFS) { const c = Object.values(CARD_DEFS).find(c => c.name === sk); if (c && c.level >= 7) this.ev('card', u.team, 6 + c.level); }
    },
    sys(t) { /* 스테이지 교체는 stageId 변화로 감지 */ },
    input(k, kind, val) { const R = this.cur; if (R && !R.done && R.inp) R.inp.push(kind ? (val != null ? [this.n, k, kind, val] : [this.n, k, kind]) : [this.n, k]); }, // 직접 플레이 반전: [몇 번째 스텝 앞, battle.u 번호] → 리플레이에서 같은 스텝에 다시 넣음
    finish() { const R = this.cur; if (!R || R.done) return; R.dur = Math.round(this.b.time * 100) / 100; R.done = true; R.hl = computeHL(R); R.names = [pick[0].name, pick[1].name]; R.stageName = STAGE_DEFS[stageId].name; this.last = R; },
  };
  function computeHL(R) { // 하이라이트: 8초 창마다 점수 (피해량 + 이벤트 가중치 + 역전), 상위 3개 (서로 겹치지 않음, 처치·결정타 가중치 낮음)
    const S = R.samples, D = R.dur, W = Math.min(8, Math.max(3, D)), out = [];
    if (!S.length) return [{ s: 0, e: D, score: 0, team: -1, why: [] }];
    const cand = [];
    for (let s = 0; s <= Math.max(0, D - W) + 1e-6; s += 0.5) {
      const e = s + W, why = {}, cred = [0, 0]; let sc = 0;
      const add = (k, w, team) => { why[k] = (why[k] || 0) + w; sc += w; if (team >= 0) cred[team] += w; };
      let lead0 = null, lmin = 9, lmax = -9;
      for (let i = 1; i < S.length; i++) { const [t, h0, h1] = S[i]; if (t < s || t > e) continue; const p = S[i - 1];
        const fk = t > D - 1.5 ? 0.35 : 1; // 경기 마지막 1.5초(결정타) 피해는 35%만 반영 → 끝 장면 쏠림 방지
        const d0 = Math.max(0, p[1] - h0), d1 = Math.max(0, p[2] - h1); if (d0) add('dmg', d0 * 100 * fk, 1); if (d1) add('dmg', d1 * 100 * fk, 0);
        const L = h0 - h1; if (lead0 === null) lead0 = L; lmin = Math.min(lmin, L); lmax = Math.max(lmax, L); }
      if (lead0 !== null && lmin < -0.05 && lmax > 0.05 && lmax - lmin > 0.2) add('comeback', 25, -1);
      for (const [t, k, team, w] of R.ev) if (t >= s && t <= e) add(k, w, team);
      cand.push({ s, e, score: sc, team: cred[0] === cred[1] ? -1 : cred[0] > cred[1] ? 0 : 1, why });
    }
    cand.sort((a, b) => b.score - a.score);
    const gap = 0; // 하이라이트끼리 겹치지 않음 (맞닿는 건 허용)
    for (const c of cand) { if (out.length >= 3) break; if (out.length && c.score < out[0].score * 0.15) break;
      if (out.some(o => c.s < o.e + gap && o.s < c.e + gap)) continue; out.push(c); }
    for (const c of out) for (const [t, k] of R.ev) if ((k === 'kill' || k === 'end' || k === 'stage' || k === 'castle' || k === 'exodia') && t >= c.s && t <= c.e + 1 && t > c.e - 2) c.e = Math.min(D, Math.max(c.e, t + 1.8)); // 결정적 순간 직후 여운까지
    return out.map(c => ({ s: Math.round(c.s * 10) / 10, e: Math.round(Math.min(D, c.e) * 10) / 10, score: Math.round(c.score), team: c.team, why: Object.entries(c.why).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => HL_NAME[k] || k) }));
  }

  // ---------- 뷰어 ----------
  const fmtS = t => { t = Math.max(0, t); const m = Math.floor(t / 60), s = t - m * 60; return `${m}:${s.toFixed(1).padStart(4, '0')}`; };
  const toast = (msg, ms = 1800) => { const el = $('#rpToast'); el.textContent = msg; el.classList.remove('hidden'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), ms); };
  const RP = {
    on: false, rec: null, playing: false, spd: 1, A: null, B: null, range: [0, 0], steps: 0, acc: 0, stopAt: null, live: null, warned: false, banner: 0, drag: null,
    open(rec, o = {}) {
      const a = CHARACTERS.find(c => c.id === rec.a), b = CHARACTERS.find(c => c.id === rec.b);
      if (!a || !b || !STAGE_DEFS[rec.stage]) { toast('이 리플레이의 캐릭터/스테이지를 찾을 수 없어요'); return false; }
      if (!this.on) { this.live = { battle, hud, fullLog, pick: pick.slice(), stageId, mode: battleMode, focusMode, aiMode, log: $('#log').innerHTML, stg: $('#stageName').textContent, result: !$('#result').classList.contains('hidden'), select: !$('#select').classList.contains('hidden'), sfx: Sfx.enabled }; } // 리플레이도 소리 재생 (예전: 여기서 Sfx.toggle(false)로 꺼서 무음이었음)
      this.on = true; this.rec = rec; if (this.dview == null) this.dview = !!rec.direct; /* 처음엔 녹화 때 시점 (직접 플레이로 한 판이면 3D) */ pick[0] = a; pick[1] = b; stageId = rec.stage; battleMode = rec.mode === 'B' ? 'B' : 'A'; focusMode = !!rec.focusMode; aiMode = !!rec.aiMode; // 모드 없는 옛 리플레이 = A, focusMode 없는 옛 리플레이 = 끄기
      this.range = rec.range ? rec.range.slice() : [0, rec.dur]; this.A = this.B = null; this.stopAt = null; this.warned = false; $('#rpWarn').textContent = rec.build !== BUILD ? '다른 버전에서 저장됨' : '';
      $('#select').classList.add('hidden'); $('#speed').classList.add('hidden');
      ['#rpBar', '#rpCtl', '#rpTop'].forEach(s => $(s).classList.remove('hidden')); $('#rpSave').classList.add('hidden');
      this.restart(); this.seek(this.range[0]); this.drawMarks();
      if (o.potg) this.potg(0); else this.play(true);
      return true;
    },
    close() {
      if (VID.active) VID.stop(true); Sfx.stopChar(); Sfx.bgmStop(); // 리플레이 닫기
      this.pause(); this.on = false; this.banner = 0; $('#rpBanner').classList.add('hidden');
      ['#rpBar', '#rpCtl', '#rpTop', '#rpSave'].forEach(s => $(s).classList.add('hidden')); $('#speed').classList.remove('hidden');
      const L = this.live; rng = null; // 소리 설정은 리플레이가 바꾸지 않으므로 복원 불필요 (리플레이 중 소리 버튼으로 바꾼 값 유지)
      pick[0] = L.pick[0]; pick[1] = L.pick[1]; stageId = L.stageId; battleMode = L.mode || 'A'; focusMode = !!L.focusMode; aiMode = !!L.aiMode; refreshAi(); fullLog = L.fullLog;
      if (L.battle && !L.select) { battle = L.battle; window.__battle = battle; $('#hud').classList.remove('hidden'); $('#bottom').classList.remove('hidden'); buildHud(); updateHud(9); updateHud(9); $('#log').innerHTML = L.log; $('#stageName').textContent = L.stg; if (L.result) $('#result').classList.remove('hidden'); }
      else { battle = null; $('#hud').classList.add('hidden'); $('#bottom').classList.add('hidden'); $('#result').classList.add('hidden'); $('#select').classList.remove('hidden'); refresh(); }
      this.live = null;
    },
    restart() { startBattle({ seed: this.rec.seed, replay: true }); this.steps = 0; this.acc = 0; this.inpI = 0; if (this.dview && DP && DP.supported(battle)) DP.begin(battle, true); this.viewUI(); },
    // 시점 전환 (일반 ↔ 직접 플레이 3D): 카메라만 바뀜, 시뮬·입력 재현은 그대로. 녹화 중엔 바꿀 수 없음 (녹화 시작 때 시점으로 고정)
    toggleView() { if (VID.active || !DP || !battle || !DP.supported(battle)) return; this.dview = !this.dview; if (this.dview) DP.begin(battle, true); this.viewUI(); },
    viewUI() { const el = $('#rpView'); if (!el) return; const ok = !!(DP && battle && DP.supported(battle)); el.disabled = !ok; el.textContent = this.dview && ok ? '3D' : '2D'; el.classList.toggle('on', !!(this.dview && ok)); el.title = ok ? '시점 전환 (일반 ↔ 직접 플레이)' : '이 맵은 일반 시점만'; },
    step1() {
      const I = this.rec.inp; // 직접 플레이 반전 입력 재현
      if (I) while (this.inpI < I.length && I[this.inpI][0] <= this.steps) { const e = I[this.inpI++], u = battle.u[e[1]]; if (u) seeded(() => { if (e[2]) battle.playerAct(u, e[2], e[3]); else battle.playerFlip(u); }); /* 실전과 같이 시뮬 난수로 */ }
      seeded(() => battle.update(STEP)); this.steps++;
      if (this.steps % CHECK_EVERY === 0 && !this.warned) { const c = this.rec.check && this.rec.check[this.steps / CHECK_EVERY - 1]; if (c && c[1] !== hashB(battle)) { this.warned = true; $('#rpWarn').textContent = '⚠ 재현 불일치 (버전 차이?)'; console.warn('[replay] desync at', battle.time.toFixed(2)); } }
    },
    seek(T) {
      Sfx.stopChar(); // 리플레이 탐색(되감기·하이라이트 이동) 전 재생 중 캐릭터 소리 정지
      T = clamp(T, this.range[0], this.range[1]);
      if (T < battle.time - 1e-6) this.restart();
      RPQ.quiet = true; Sfx.hold(true); let g = 0, va = 0; const near = T - 1.5; // 시각 효과(updateVisual: 충격 문양·반동·결정타 연출 시간)는 목표 1.5초 전까지 0.2초씩 몰아서, 그 뒤는 매 스텝 (시뮬과 무관 → 결과 같음, 목표 시점 화면도 같음)
      try { while (battle.time < T - 1e-9 && g++ < 200000) { this.step1(); va += STEP; if (va >= 0.2 - 1e-9 || battle.time >= near) { battle.updateVisual(va); va = 0; } } if (va > 0) battle.updateVisual(va); } finally { RPQ.quiet = false; Sfx.hold(false); }
      const log = $('#log'); log.innerHTML = fullLog.slice(-logKeep()).map(r => `<div class="logl${r.cls}">${r.html}</div>`).join('');
      updateHud(9); updateHud(9); this.ui();
    },
    play(v) { if (v && battle.time >= (this.stopAt || this.range[1]) - 0.01) this.seek(this.range[0]); this.playing = v; $('#rpPlay').textContent = v ? '❚❚' : '▶'; },
    pause() { if (this.playing) Sfx.stopChar(); this.playing = false; // 일시정지: 재생 중 캐릭터 소리 정지
      const b = $('#rpPlay'); if (b) b.textContent = '▶'; },
    frame(dt) {
      if (this.banner > 0) { this.banner -= dt; if (this.banner <= 0) { $('#rpBanner').classList.add('hidden'); this.play(true); } }
      else if (this.playing && !this.drag) {
        const end = this.stopAt != null ? this.stopAt : this.range[1];
        const tk = window.BASEBALL && BASEBALL.timeK ? BASEBALL.timeK(battle) : 1; // 야구장 접전 슬로모션 (실전과 같게)
        this.acc += dt * this.spd * tk; let n = 0;
        const mute = this.spd > 2 || this.acc > STEP * 8; if (mute) Sfx.hold(true); // 고배속(×2 초과)·밀린 프레임 몰아 돌리기: 소리 폭주 방지
        try { while (this.acc >= STEP && n < 400) { if (battle.time >= end - 1e-9) { this.pause(); if (this.stopAt != null) { this.stopAt = null; toast('하이라이트 끝 — ★로 다시 보기'); } break; } this.step1(); this.acc -= STEP; n++; } } finally { if (mute) Sfx.hold(false); }
        battle.updateVisual(dt * this.spd * tk);
      }
      updateHud(dt * (this.playing ? this.spd : 1)); this.ui();
    },
    ui() {
      const [s, e] = this.range, t = this.drag ? this.drag.t : battle.time, k = (t - s) / Math.max(0.01, e - s);
      $('#rpHead').style.left = (clamp(k, 0, 1) * 100) + '%'; $('#rpFill').style.width = (clamp(k, 0, 1) * 100) + '%';
      $('#rpTime').textContent = `${fmtS(t - s)} / ${fmtS(e - s)}`;
    },
    drawMarks() {
      const [s, e] = this.range, P = t => (clamp((t - s) / Math.max(0.01, e - s), 0, 1) * 100) + '%', box = $('#rpMarks'); box.innerHTML = '';
      for (const [i, h] of (this.rec.hl || []).entries()) { if (h.e < s || h.s > e) continue; const d = document.createElement('div'); d.className = 'hlb' + (i ? '' : ' best'); d.style.left = P(h.s); d.style.width = `calc(${P(h.e)} - ${P(h.s)})`; box.appendChild(d); }
      for (const [k, v] of [['A', this.A], ['B', this.B]]) if (v != null) { const d = document.createElement('div'); d.className = 'mk'; d.dataset.k = k; d.style.left = P(v); box.appendChild(d); }
      if (this.A != null && this.B != null) { const d = document.createElement('div'); d.className = 'ab'; d.style.left = P(Math.min(this.A, this.B)); d.style.width = `calc(${P(Math.max(this.A, this.B))} - ${P(Math.min(this.A, this.B))})`; box.appendChild(d); }
      $('#rpSvSeg').disabled = $('#vidSeg').disabled = !(this.A != null && this.B != null && Math.abs(this.A - this.B) > 0.3);
      $('#vidHl').disabled = !(this.rec.hl && this.rec.hl.length);
      $('#rpSvHl').disabled = !(this.rec.hl && this.rec.hl.length);
      $('#rpHl').disabled = !(this.rec.hl && this.rec.hl.length);
    },
    potg(i = 0) {
      const h = (this.rec.hl || [])[i]; if (!h) { toast('하이라이트가 없어요'); return; }
      this.pause(); this.seek(Math.max(this.range[0], h.s)); this.stopAt = Math.min(this.range[1], h.e); this.potgI = i;
      const t = h.team >= 0 ? h.team : (battle.winner ? battle.winner.team : 0), m = battle.u.filter(u => u.team === t && !u.summon), face = m[m.length - 1] || battle.u[0];
      $('#rpBImg').src = Sprites.get(face.def).portrait; $('#rpBImg').style.borderColor = TEAM_COL[t] || '#ffd75e';
      $('#rpBTitle').textContent = i ? `하이라이트 ${i + 1}` : '최고의 플레이'; $('#rpBName').textContent = teamLabel(t);
      $('#rpBWhy').textContent = h.why.join(' · ');
      const el = $('#rpBanner'); el.classList.remove('hidden'); el.style.animation = 'none'; void el.offsetHeight; el.style.animation = ''; this.banner = 2.2; this.spd = 1; this.speedUI();
    },
    speedUI() { document.querySelectorAll('#rpCtl [data-rs]').forEach(x => x.classList.toggle('on', +x.dataset.rs === this.spd)); },
    file(kind) {
      const R = this.rec; let range;
      if (kind === 'hl') { const h = R.hl[this.potgI || 0] || R.hl[0]; range = [Math.max(this.range[0], h.s), Math.min(this.range[1], h.e)]; }
      else if (kind === 'seg') range = [Math.min(this.A, this.B), Math.max(this.A, this.B)];
      else range = this.range.slice();
      const o = { format: 'psreplay', v: 1, build: R.build, seed: R.seed, a: R.a, b: R.b, stage: R.stage, mode: R.mode || 'A', focusMode: !!R.focusMode, ...(R.aiMode ? { aiMode: true, aiSkip: R.aiSkip ?? -1 } : {}), ...(R.genes ? { genes: R.genes } : {}), ...(R.inp && R.inp.length ? { inp: R.inp, direct: true } : {}), names: R.names, stageName: R.stageName, dur: R.dur, range: range.map(x => Math.round(x * 1000) / 1000), kind,
        hl: (R.hl || []).filter(h => h.e > range[0] && h.s < range[1]).map(h => ({ ...h, s: Math.max(h.s, range[0]), e: Math.min(h.e, range[1]) })), check: (R.check || []).filter(c => c[0] <= range[1] + 0.05), created: R.created, saved: new Date().toISOString() };
      return o;
    },
    async save(kind) {
      const o = this.file(kind), txt = JSON.stringify(o); let blob = new Blob([txt], { type: 'application/json' });
      if (txt.length > 65536 && window.CompressionStream) blob = await new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob(); // 큰 파일은 gzip
      const d = new Date(), p = n => String(n).padStart(2, '0'), nm = { hl: '하이라이트', seg: '구간', full: '전체' }[kind];
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `PS_${o.a}_vs_${o.b}_${nm}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.psreplay`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      $('#rpSave').classList.add('hidden'); toast(`${nm} 저장 (${(blob.size / 1024).toFixed(1)}KB)`); return { blob, o };
    },
    async load(file) {
      try {
        let buf = new Uint8Array(await file.arrayBuffer());
        if (buf[0] === 0x1f && buf[1] === 0x8b) buf = new Uint8Array(await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        const o = JSON.parse(new TextDecoder().decode(buf)); if (o.format !== 'psreplay' || o.seed == null) throw new Error('형식 아님');
        return this.open(o);
      } catch (e) { console.warn('[replay] load failed', e); toast('리플레이 파일을 읽을 수 없어요'); return false; }
    },
  };
  window.Replay = { REC, RP, computeHL, hashB, BUILD };
  // 버튼 연결
  $('#rpOpen').onclick = () => { if (REC.last) RP.open(REC.last); };
  $('#rpPotg').onclick = () => { if (REC.last) RP.open(REC.last, { potg: true }); };
  $('#rpLoad').onclick = () => $('#rpFile').click();
  $('#rpFile').onchange = e => { const f = e.target.files[0]; if (f) RP.load(f); e.target.value = ''; };
  $('#rpPlay').onclick = () => { RP.stopAt = null; RP.play(!RP.playing); };
  $('#rpBack').onclick = () => { RP.stopAt = null; RP.pause(); RP.seek(RP.range[0]); };
  document.querySelectorAll('#rpCtl [data-rs]').forEach(x => x.onclick = () => { RP.spd = +x.dataset.rs; RP.speedUI(); });
  $('#rpHl').onclick = () => { const n = (RP.rec.hl || []).length; RP.potg(RP.potgI != null && RP.stopAt == null && RP.banner <= 0 ? (RP.potgI + 1) % Math.max(1, n) : RP.potgI || 0); };
  $('#rpA').onclick = () => { RP.A = battle.time; RP.drawMarks(); toast(`시작 지점 ${fmtS(RP.A - RP.range[0])}`, 1000); };
  $('#rpB').onclick = () => { RP.B = battle.time; RP.drawMarks(); toast(`끝 지점 ${fmtS(RP.B - RP.range[0])}`, 1000); };
  $('#rpView').onclick = () => RP.toggleView();
  $('#rpSv').onclick = () => $('#rpSave').classList.toggle('hidden');
  $('#rpSvHl').onclick = () => RP.save('hl'); $('#rpSvSeg').onclick = () => RP.save('seg'); $('#rpSvFull').onclick = () => RP.save('full');
  $('#rpX').onclick = () => RP.close();
  { const sc = $('#rpScrub'); const tAt = e => { const r = sc.getBoundingClientRect(); return RP.range[0] + clamp((e.clientX - r.left) / r.width, 0, 1) * (RP.range[1] - RP.range[0]); };
    sc.addEventListener('pointerdown', e => { RP.drag = { t: tAt(e), was: RP.playing }; RP.pause(); RP.stopAt = null; sc.setPointerCapture(e.pointerId); RP.ui(); });
    sc.addEventListener('pointermove', e => { if (RP.drag) { RP.drag.t = tAt(e); RP.ui(); } });
    const up = () => { if (!RP.drag) return; const d = RP.drag; RP.drag = null; RP.seek(d.t); if (d.was) RP.play(true); };
    sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', up); }
  // ================= 동영상 저장 (MP4 우선, 안 되면 webm) + 효과음 =================
  // file:// 에서는 PNG 를 그린 캔버스가 '오염'되어 녹화가 막힘 → 녹화하는 동안만 그림을 data:/blob: 사본(js/assets_data.js 또는 사용자가 고른 assets 폴더)으로 바꿔
  // 별도 녹화용 캔버스(720x1280)에 전장 + 상단 UI(DOM) + 상단 UI 위 캐릭터 + 하단 로그 + 배너를 합성해서 MediaRecorder 로 실시간 녹화.
  const VID = {
    active: null, folder: null, ready: null,
    // rel: 주소 뒤 ?v=버전 (캐시 무효화) 은 떼고 assets/... 경로로
    rel(url) { try { const base = new URL('.', location.href).href; let u = new URL(url, location.href).href.replace(/[?#].*$/, ''); if (!u.startsWith(base)) return null; return decodeURIComponent(u.slice(base.length)); } catch (e) { return null; } },
    map(url) { if (!url) return null; if (url.startsWith('data:') || url.startsWith('blob:')) return url; const r = VID.rel(url); if (!r) return null; return (VID.folder && VID.folder[r]) || (window.ASSET_DATA && ASSET_DATA[r]) || null; },
    loadData() { if (window.ASSET_DATA || this.ready) return this.ready || Promise.resolve(); return (this.ready = new Promise(res => { const s = document.createElement('script'); s.src = 'js/assets_data.js?' + Date.now(); s.onload = s.onerror = () => res(); document.head.appendChild(s); })); },
    useFiles(files) { // <input webkitdirectory> 로 고른 폴더 (assets 또는 PSweb) → assets/... 경로 → blob: 주소
      const m = {}; let n = 0; for (const f of files) { const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/'), i = p.indexOf('assets/'); if (i < 0 && !/\.png$/i.test(p)) continue; const rel = i >= 0 ? p.slice(i) : 'assets/' + p.split('/').slice(1).join('/'); if (!/\.png$/i.test(rel)) continue; m[rel] = URL.createObjectURL(f); n++; }
      this.folder = n ? m : null; return n;
    },
    async check() { // 쓰이는 그림마다 사본이 있는지, 크기가 같은지 확인
      await this.loadData(); const miss = [], stale = [];
      const L = [...Sprites.sources(), ...DuelSprites.sources()]; const seen = new Set();
      await Promise.all(L.map(s => { const r = this.rel(s.url); if (!r || seen.has(r)) return null; seen.add(r); const u = this.map(s.url); if (!u) { miss.push(r); return null; }
        return new Promise(res => { const i = new Image(); i.onload = () => { if (s.w && (i.naturalWidth !== s.w || i.naturalHeight !== s.h)) stale.push(r); res(); }; i.onerror = () => { miss.push(r); res(); }; i.src = u; }); }));
      return { miss, stale, total: seen.size };
    },
    imgs: new Map(),
    img(src) { const u = this.map(src); if (!u) return null; let i = this.imgs.get(u); if (!i) { i = new Image(); i.src = u; this.imgs.set(u, i); } return i.complete && i.naturalWidth ? i : null; },
    // ---- DOM → 캔버스 (상단 UI / 로그 / 배너): 배경색·그라데이션·테두리·이미지·글자만 단순 재현 ----
    raster(x, el, alpha, S) {
      const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const a = alpha * parseFloat(cs.opacity || 1); if (a < 0.02) return;
      const R = el.getBoundingClientRect(), rx = (R.left - S.left) / S.k, ry = (R.top - S.top) / S.k, rw = R.width / S.k, rh = R.height / S.k;
      x.globalAlpha = a; const rad = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, rw / 2, rh / 2);
      const box = () => { x.beginPath(); if (rad && x.roundRect) x.roundRect(rx, ry, rw, rh, rad); else x.rect(rx, ry, rw, rh); };
      const bi = cs.backgroundImage; let filled = false;
      if (bi && bi !== 'none' && bi.includes('gradient')) { const cols = bi.match(/rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/gi) || []; if (cols.length) { const hz = /90deg|to right/.test(bi) && !bi.startsWith('repeating'); const g = hz ? x.createLinearGradient(rx, 0, rx + rw, 0) : x.createLinearGradient(0, ry, 0, ry + rh); cols.forEach((c, i) => g.addColorStop(cols.length > 1 ? i / (cols.length - 1) : 0, c)); x.fillStyle = bi.startsWith('repeating') ? cols[0] : g; box(); x.fill(); filled = true; } }
      if (!filled && cs.backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor)) { x.fillStyle = cs.backgroundColor; box(); x.fill(); }
      const bw = parseFloat(cs.borderTopWidth) || 0; if (bw > 0 && cs.borderTopStyle !== 'none') { x.strokeStyle = cs.borderTopColor; x.lineWidth = bw; x.beginPath(); if (rad && x.roundRect) x.roundRect(rx + bw / 2, ry + bw / 2, rw - bw, rh - bw, Math.max(0, rad - bw / 2)); else x.rect(rx + bw / 2, ry + bw / 2, rw - bw, rh - bw); x.stroke(); }
      if (el.tagName === 'IMG') { const im = this.img(el.currentSrc || el.src); if (im) { x.imageSmoothingEnabled = !/pixelated|crisp/.test(cs.imageRendering); x.drawImage(im, rx + bw, ry + bw, rw - 2 * bw, rh - 2 * bw); x.imageSmoothingEnabled = false; } return; }
      const clip = cs.overflow === 'hidden' || cs.overflowY === 'hidden'; if (clip) { x.save(); x.beginPath(); x.rect(rx, ry, rw, rh); x.clip(); }
      for (const n of el.childNodes) {
        if (n.nodeType === 1) this.raster(x, n, a, S);
        else if (n.nodeType === 3 && n.textContent.trim()) {
          x.globalAlpha = a; x.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; x.fillStyle = cs.color; x.textBaseline = 'middle'; x.textAlign = 'left';
          const sh = cs.textShadow && cs.textShadow !== 'none' ? cs.textShadow.match(/(rgba?\([^)]+\)|#\w+)\s+(-?[\d.]+)px\s+(-?[\d.]+)px/) : null;
          const rg = document.createRange(); rg.selectNodeContents(n); const rs = rg.getClientRects();
          const put = (t, r) => { const tx = (r.left - S.left) / S.k, ty = (r.top - S.top) / S.k + r.height / S.k / 2; if (sh) { x.fillStyle = sh[1]; x.fillText(t, tx + +sh[2], ty + +sh[3]); x.fillStyle = cs.color; } x.fillText(t, tx, ty); };
          if (rs.length <= 1) { if (rs[0]) put(n.textContent.replace(/\s+/g, ' ').trim(), rs[0]); }
          else { const t = n.textContent; for (let i = 0; i < t.length; i++) { if (!t[i].trim()) continue; rg.setStart(n, i); rg.setEnd(n, i + 1); const r = rg.getClientRects()[0]; if (r) put(t[i], r); } }
        }
      }
      if (clip) x.restore();
    },
    frame(dt = 0) { // 녹화 캔버스에 현재 화면 합성
      const A = this.active; if (!A) return; const x = A.x;
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.fillStyle = '#1e2130'; x.fillRect(0, 0, A.c.width, A.c.height);
      x.setTransform(RES, 0, 0, RES, 0, 0); x.imageSmoothingEnabled = false; if (A.direct && camLast) DP.draw(x, battle, dt, camLast); else Render.draw(x, battle); // 직접 시점 녹화: 3D 를 녹화 캔버스에 바로
      const sr = stage.getBoundingClientRect(), S = { left: sr.left, top: sr.top, k: sr.width / W };
      x.setTransform(RES, 0, 0, RES, 0, 0); x.globalAlpha = 1; this.raster(x, hudEl, 1, S);
      Render.drawTopUnits(A.tx, battle, RES, hudEl.offsetHeight); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.drawImage(A.t, 0, 0);
      x.setTransform(RES, 0, 0, RES, 0, 0); this.raster(x, $('#bottom'), 1, S); this.raster(x, $('#rpBanner'), 1, S); x.globalAlpha = 1;
      if (window.BASEBALL && BASEBALL.drawCineCanvas) { x.setTransform(RES, 0, 0, RES, 0, 0); BASEBALL.drawCineCanvas(x, battle, H, 0); } // 홈런 시네마틱 바 (녹화에도)
      A.done = Math.max(A.done, battle.time);
      const k = clamp((battle.time - A.s) / Math.max(0.01, A.e - A.s), 0, 1); $('#vidBar').style.width = (k * 100) + '%'; $('#vidTxt').textContent = `🎬 녹화 중 ${fmtS(battle.time - A.s)} / ${fmtS(A.e - A.s)}`;
      if (!RP.playing && RP.banner <= 0 && battle.time >= A.e - 0.02) this.stop(false);
    },
    async start(kind) {
      if (this.active) return; if (this.wantAudio()) Sfx.prime(); // 클릭(제스처) 안에서 오디오 시작 — 모바일은 await 뒤에 만들면 멈춘 상태라 무음 녹화
      const R = RP.rec; $('#rpSave').classList.add('hidden');
      if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('이 브라우저는 동영상 녹화를 지원하지 않아요'); return; }
      const ck = await this.check();
      if (ck.miss.length || ck.stale.length) { const go = await this.ask(ck); if (!go) return; }
      let range, potgI = null;
      if (kind === 'hl') { potgI = RP.potgI || 0; const h = R.hl[potgI] || R.hl[0]; if (!h) { toast('하이라이트가 없어요'); return; } range = [Math.max(RP.range[0], h.s), Math.min(RP.range[1], h.e)]; }
      else if (kind === 'seg') range = [Math.min(RP.A, RP.B), Math.max(RP.A, RP.B)]; else range = RP.range.slice();
      RP.pause(); toast('녹화 준비 중…', 1200);
      const r1 = await Sprites.swapSources(u => this.map(u)), r2 = await DuelSprites.swapSources(u => this.map(u));
      const restore = () => { r1(); r2(); };
      const c = document.createElement('canvas'); c.width = W * RES; c.height = H * RES; const t = document.createElement('canvas'); t.width = c.width; t.height = c.height;
      const A = { c, x: c.getContext('2d'), t, tx: t.getContext('2d'), s: range[0], e: range[1], kind, done: 0, chunks: [], restore, direct: !!(RP.dview && DP && DP.supported(battle)) }; // direct: 녹화 시작 때 시점으로 고정
      if (A.direct) DP.fresh(); // 직접 시점 녹화: 3D 중간 캔버스를 새로 (바꾼 그림 사본으로 다시 그려 오염 없음)
      for (const im of document.querySelectorAll('#hud img, #rpBanner img')) this.img(im.src);
      let mr;
      try {
        this.active = A; fit(); RP.seek(range[0]); this.frame(); A.x.getImageData(0, 0, 1, 1); // 오염 검사
        const stream = c.captureStream(30);
        const au = this.wantAudio() ? Sfx.recStart() : null; A.audio = !!(au && au.getAudioTracks().length);
        if (A.audio) au.getAudioTracks().forEach(tr => stream.addTrack(tr));
        const F = this.format(A.audio); A.ext = F.ext;
        mr = new MediaRecorder(stream, { mimeType: F.mime, videoBitsPerSecond: 6e6, audioBitsPerSecond: 128000 });
      } catch (e) { this.active = null; fit(); restore(); Sfx.recStop(); console.warn('[video]', e); toast('녹화 실패: 그림 사본 문제 (tools\\에셋갱신.bat 실행 후 새로고침)', 3500); return; }
      A.mr = mr; mr.ondataavailable = ev => { if (ev.data && ev.data.size) A.chunks.push(ev.data); };
      mr.onstop = () => this.finish(A);
      $('#vidRec').classList.remove('hidden'); ['#rpBar', '#rpCtl'].forEach(s => $(s).classList.add('hidden'));
      A.t0 = performance.now(); mr.start(500);
      RP.spd = 1; RP.speedUI();
      if (kind === 'hl') { RP.potg(potgI); } else { RP.stopAt = range[1]; RP.play(true); }
    },
    // 형식: MP4 (최근 Chrome/Edge) → 안 되면 webm. 소리 포함이면 오디오 코덱이 있는 형식 우선
    format(audio) {
      const ok = m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } };
      const mp4 = audio ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,opus', 'video/mp4'] : ['video/mp4;codecs=avc1.42E01E', 'video/mp4;codecs=avc1', 'video/mp4'];
      const webm = audio ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'] : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
      const m = mp4.find(ok); if (m) return { mime: m, ext: 'mp4' };
      return { mime: webm.find(ok) || '', ext: 'webm' };
    },
    wantAudio() { const el = $('#vidAudio'); return !el || el.checked; },
    fmtUI() { const el = $('#vidFmt'); if (!el || !window.MediaRecorder) return; el.textContent = '형식: ' + this.format(this.wantAudio()).ext.toUpperCase(); },
    stop(cancel) { const A = this.active; if (!A || A.stopping) return; A.stopping = true; A.cancel = cancel; RP.pause(); RP.stopAt = null; try { A.mr.stop(); } catch (e) { this.finish(A); } },
    finish(A) {
      if (this.active !== A) return; this.active = null; fit(); A.restore(); Sfx.recStop(); if (A.direct) DP.fresh();
      $('#vidRec').classList.add('hidden'); ['#rpBar', '#rpCtl'].forEach(s => $(s).classList.remove('hidden')); RP.banner = 0; $('#rpBanner').classList.add('hidden');
      if (A.cancel) { toast('녹화 취소'); return; }
      if (A.ext === 'mp4') this.save(A, new Blob(A.chunks, { type: 'video/mp4' }));
      else this.fixDur(new Blob(A.chunks, { type: 'video/webm' }), (performance.now() - A.t0)).then(blob => this.save(A, blob));
    },
    save(A, blob) {
      this.last = { blob, secs: (performance.now() - A.t0) / 1000, len: A.e - A.s };
      const d = new Date(), p = n => String(n).padStart(2, '0'), nm = { hl: '하이라이트', seg: '구간', full: '전체' }[A.kind];
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `PS_${RP.rec.a}_vs_${RP.rec.b}_동영상_${nm}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${A.ext || 'webm'}`;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      toast(`동영상 저장 (${(A.ext || 'webm').toUpperCase()}${A.audio ? ', 소리 포함' : ', 무음'}, ${(blob.size / 1048576).toFixed(1)}MB)`, 2500);
    },
    async fixDur(blob, ms) { // MediaRecorder webm 에는 길이 정보가 없음 → Segment Info 에 Duration 추가 (탐색 가능한 동영상)
      try {
        const head = new Uint8Array(await blob.slice(0, 8192).arrayBuffer()); let i = -1;
        for (let k = 0; k < head.length - 4; k++) if (head[k] === 0x15 && head[k + 1] === 0x49 && head[k + 2] === 0xA9 && head[k + 3] === 0x66) { i = k; break; }
        if (i < 0) return blob; const f = head[i + 4]; let len = 1; while (len <= 8 && !(f & (0x80 >> (len - 1)))) len++; if (len > 8) return blob;
        let size = f & (0xFF >> len); for (let k = 1; k < len; k++) size = size * 256 + head[i + 4 + k];
        const cs = i + 4 + len, body = head.slice(cs, cs + size); if (cs + size > head.length) return blob;
        for (let k = 0; k < body.length - 1; k++) if (body[k] === 0x44 && body[k + 1] === 0x89) return blob;
        const dur = new Uint8Array(11); dur.set([0x44, 0x89, 0x88]); new DataView(dur.buffer).setFloat64(3, ms);
        const ns = size + 11, sz = new Uint8Array(8); sz[0] = 0x01; let v = ns; for (let k = 7; k >= 1; k--) { sz[k] = v & 255; v = Math.floor(v / 256); }
        return new Blob([blob.slice(0, i + 4), sz, body, dur, blob.slice(cs + size)], { type: 'video/webm' });
      } catch (e) { console.warn('[video] duration fix failed', e); return blob; }
    },
    ask(ck) { // 그림 사본이 없거나 오래됨 → 안내
      return new Promise(res => {
        const L = [...ck.stale.map(r => '바뀜: ' + r), ...ck.miss.map(r => '없음: ' + r)];
        $('#vidDlgTxt').innerHTML = `동영상용 그림 사본이 최신이 아니에요 (${L.length}개).<br><b>tools\\에셋갱신.bat</b> 실행 후 새로고침(F5) 하거나,<br>지금 <b>assets 폴더를 직접 선택</b>해 녹화할 수 있어요.<div class="vl">${L.slice(0, 6).join('<br>')}${L.length > 6 ? '<br>…' : ''}</div>`;
        $('#vidDlg').classList.remove('hidden');
        const done = v => { $('#vidDlg').classList.add('hidden'); res(v); };
        $('#vidDlgGo').onclick = () => done(true); $('#vidDlgNo').onclick = () => done(false);
        $('#vidDlgDir').onclick = () => { $('#vidDir').onchange = async e => { const n = this.useFiles(e.target.files); e.target.value = ''; if (!n) { toast('PNG 를 찾지 못했어요'); return; } const c2 = await this.check(); if (!c2.miss.length && !c2.stale.length) done(true); else { toast(`폴더 ${n}개 읽음, 아직 ${c2.miss.length + c2.stale.length}개 문제`); } }; $('#vidDir').click(); };
      });
    },
  };
  window.Replay.VID = VID;
  recHold = () => !!VID.active; // 녹화 중: 넓은 화면 배치 끔 (DOM → 녹화 합성 좌표가 폰 배치 기준)
  $('#vidHl').onclick = () => VID.start('hl'); $('#vidSeg').onclick = () => VID.start('seg'); $('#vidFull').onclick = () => VID.start('full');
  $('#vidCancel').onclick = () => VID.stop(true);
  if ($('#vidAudio')) $('#vidAudio').onchange = () => VID.fmtUI(); VID.fmtUI();
  $('#vidPick').onclick = () => { $('#vidDir').onchange = e => { const n = VID.useFiles(e.target.files); e.target.value = ''; $('#vidPick').textContent = n ? `📁 폴더 그림 사용 중 (${n}개)` : '📁 assets 폴더에서 읽기'; toast(n ? `PNG ${n}개를 녹화에 사용` : 'PNG 를 찾지 못했어요'); }; $('#vidDir').click(); };
  // 테스트/밸런싱용: 헤드리스 시뮬레이션
  window.BattleSim = {
    simulate(a, b, maxT = 300, stage = 'arena') {
      const bt = new Battle(a, b, {}, stage); const dt = 1 / 60;
      while (!bt.over && bt.time < maxT) bt.update(dt);
      return { end: bt.endType || (bt.fallen ? 'fall' : bt.over ? 'ko' : 'timeout'), stats: bt.stats, fell: !!bt.fallen, winner: bt.winner ? bt.winner.team : -1, time: bt.time, hpLeft: bt.winner ? bt.winner.hp / bt.winner.maxHp : 0 };
    },
  };
})();

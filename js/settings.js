/* 설정 (첫 화면 ⚙ 설정 버튼 → #settings 창). PC·모바일 공통.
 * 옵션 추가: Settings.define([{ key, label, desc?, type: 'toggle' | 'range' | 'buttons', def, min?, max?, step?, fmt?, request?, buttons? }])
 *   buttons: [{ label, onClick, dev? }] — 값 없이 누르는 버튼 줄 (튜토리얼 다시 보기 등). wide: true 면 설명 아래 버튼 격자
 *   dev: 'pc' | 'mobile' — 그 기기에서만 보임 (모바일 = 터치가 주 입력: hover 없음 + 굵은 포인터). group: 설정 창의 묶음 제목 (GROUPS 순서)
 *   → 설정 창에 줄이 자동으로 생김. 값은 localStorage 'psweb.settings' (JSON) 에 저장 (file:// 에서 저장이 안 되면 이번 실행 동안만 유지)
 *   toggle.request(): 켤 때 누른 순간 안에서 부르는 권한 요청 (iOS 자이로 등). Promise<boolean> — false 면 켜지 않음
 *   Settings.on((key, value) => …): 값이 바뀔 때 알림 */
const Settings = (() => {
  const KEY = 'psweb.settings';
  let vals = {}; try { vals = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { vals = {}; }
  const defs = [], subs = [];
  const GROUPS = ['조작', '자이로', '튜토리얼']; // 묶음 순서 (없는 이름은 뒤에)
  const mobile = () => { try { return matchMedia('(hover: none) and (pointer: coarse)').matches; } catch (e) { return false; } };
  const shown = d => !d.dev || d.dev === (mobile() ? 'mobile' : 'pc');
  const def = k => defs.find(d => d.key === k);
  function define(list) { for (const d of list) if (!def(d.key)) defs.push(d); if (panel && !panel.classList.contains('hidden')) build(); }
  function has(k) { return Object.prototype.hasOwnProperty.call(vals, k); }
  function get(k) { if (has(k)) return vals[k]; const d = def(k); return d ? d.def : undefined; }
  function set(k, v) {
    vals[k] = v; try { localStorage.setItem(KEY, JSON.stringify(vals)); } catch (e) { /* 저장 불가 환경 */ }
    for (const f of subs) try { f(k, v); } catch (e) { console.warn('[settings]', e); }
    if (panel && !panel.classList.contains('hidden')) build();
  }
  function on(f) { subs.push(f); }
  let panel = null, list = null;
  function ensure() {
    if (panel) return;
    panel = document.getElementById('settings'); list = document.getElementById('setList');
    document.getElementById('setClose').onclick = close;
    panel.addEventListener('click', e => { if (e.target === panel) close(); });
  }
  function build() {
    ensure(); list.innerHTML = '';
    const gi = d => { const i = GROUPS.indexOf(d.group); return i < 0 ? GROUPS.length : i; };
    const L = defs.filter(shown).map((d, i) => [d, i]).sort((a, b) => gi(a[0]) - gi(b[0]) || a[1] - b[1]).map(x => x[0]); let lastG = null;
    for (const d of L) {
      if (d.group && d.group !== lastG) { const h = document.createElement('div'); h.className = 'setgroup'; h.textContent = d.group; list.appendChild(h); lastG = d.group; }
      const row = document.createElement('div'); row.className = 'setrow' + (d.wide ? ' wide' : ''); row.dataset.k = d.key;
      const v = get(d.key), desc = typeof d.desc === 'function' ? d.desc(v, has(d.key)) : d.desc || '';
      row.innerHTML = `<div class="setlab"><b>${d.label}</b>${desc ? `<span class="setdesc">${desc}</span>` : ''}</div>`;
      if (d.type === 'toggle') {
        const on = v === true, sw = document.createElement('button');
        sw.type = 'button'; sw.className = 'switch' + (on ? ' on' : ''); sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', on ? 'true' : 'false'); sw.setAttribute('aria-label', d.label);
        sw.innerHTML = '<span class="knob"></span>';
        sw.onclick = () => {
          const want = !(get(d.key) === true);
          if (want && d.request) { // 권한 요청은 누른 순간 안에서 (iOS)
            let p; try { p = d.request(); } catch (e) { p = Promise.resolve(false); }
            Promise.resolve(p).then(ok => set(d.key, !!ok), () => set(d.key, false));
          } else set(d.key, want);
        };
        row.appendChild(sw);
      } else if (d.type === 'buttons') {
        const box = document.createElement('div'); box.className = 'setbtns';
        for (const B of (d.buttons || []).filter(shown)) { const bt = document.createElement('button'); bt.type = 'button'; bt.textContent = B.label; bt.onclick = () => B.onClick(); box.appendChild(bt); }
        row.appendChild(box);
      } else if (d.type === 'range') {
        const box = document.createElement('div'); box.className = 'setrange';
        const inp = document.createElement('input'); inp.type = 'range'; inp.min = d.min; inp.max = d.max; inp.step = d.step || 0.1; inp.value = v; inp.setAttribute('aria-label', d.label);
        const out = document.createElement('span'); out.className = 'setval'; const fmt = x => d.fmt ? d.fmt(+x) : (+x).toFixed(1);
        out.textContent = fmt(v);
        inp.oninput = () => { out.textContent = fmt(inp.value); };
        inp.onchange = () => { vals[d.key] = +inp.value; set(d.key, +inp.value); };
        box.appendChild(inp); box.appendChild(out); row.appendChild(box);
      }
      list.appendChild(row);
    }
  }
  function open() { ensure(); build(); panel.classList.remove('hidden'); }
  function close() { if (panel) panel.classList.add('hidden'); }
  return { define, get, set, has, on, open, close, mobile };
})();

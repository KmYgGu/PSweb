/**
 * 심영 (야인시대) — 버텨서 유리하게 싸우는 캐릭터 (평타: 주먹)
 *  1. 폭★8        : 맵 무작위 지점에 호두과자 3개(심영 주변 70~190px, 크고 제자리에 있음, 줍는 반지름 42px, 판정 원은 그리지 않음). 상대가 밟거나(24px), 상대의 공격이 심영 등에게 정상으로 들어간 지점 근처(56px)에 있으면 으깨짐. 호두과자는 유닛·오브젝트가 아니라 공격을 막거나 흡수하지 않음. 18초 뒤 사라짐.
 *                    8개를 모으면 대폭발: 맵 전체의 상대에게 ATK×5 (방어 30% 무시). 모은 개수는 머리 위에 표시
 *  2. 무작위 시민 선동: 제자리에서 7초 연설(받는 피해 ×0.75). 이번 전투에 없는 로스터 캐릭터 3명이 모여 듦. 심영이 맞으면 분노해 공격자에게 달려가 때림(ATK×0.45).
 *                    시민은 맞으면 날아가 사라짐. 끝나면 해산, 그 전에 모두 날아가면 '반동이다!' 하며 1초 당황
 *  3. 전위대 소환  : 전위대 1명이 상대를 계속 쫓아가 몸으로 막음(피해 없음, 상대를 밀어냄) + 전위대 반경 70px 안의 상대는 이동 속도 ×0.55 (작은 표시). 공격을 받으면 바로 날아감 (9초)
 *  4. 백병원 건설  : 맵 무작위 지점에서 의사양반이 5초 동안 건설. 건설 중 피해를 1이라도 받으면 무너짐.
 *                    완공되면 심영이 바로 들어가 놀리며 체력 회복(초당 최대 체력의 1.5%, 0.5초마다 정수로 적용). 완공 뒤 내구도(380)가 초당 27씩 줄어 0이 되거나 상대가 부수면 퇴원. 안에선 심영 대신 건물이 맞음
 *  소환 유닛은 js/ghoul.js 의 GHOUL.summon (승패 판정 제외) 사용. 난수는 Math.random/rand (전투 시드), 그리기는 b.time 기반
 *  그림: assets/simyoung/sy_run1~4(원본 Sim_Run1~4, 이동·서 있기)·sy_runback1~4(위로 달릴 때의 뒷모습)·sy_front·sy_back·sy_portrait·sy_rest·sy_guard·sy_doctor.png (원본 assets/simyoung/연설.png 등에서 tools/gen_simyoung_sprites.py)
 */
(() => {
  const TAU = Math.PI * 2, ID = 'simyoung', COL = '#2a3a8a', CAKE = '#c0803a', RED = '#ff5a4a', IMG = 'assets/simyoung/';
  const isS = u => !!(u && u.def && u.def.id === ID);
  const held = b => !!(window.BSB_HELD && window.BSB_HELD(b));
  const angTo = (a, c) => Math.atan2(c.y - a.y, c.x - a.x);
  const D = {
    bomb: { n: 3, need: 8, life: 18, pick: 42, stomp: 24, smash: 56, size: 3, near0: 70, near1: 190, mult: 5, pierce: 0.3, wind: 0.7 },
    speech: { dur: 7, n: 3, r: 64, walk: 170, angerT: 3, punch: 0.55, mult: 0.45, panic: 1.0, taken: 0.75 },
    guard: { n: 1, dur: 9, spd: 175, gap: 6, slowR: 70, slow: 0.55 },
    hosp: { build: 5, hp: 380, decay: 27, heal: 0.015, taunt: 2.4, run: 520 },
  };
  const BOMB_SHOUT = '홎둦괒잦!'; // t378u: 폭★8 시전 외침 (흡수해 쓸 때도 use() 안에서 나옴)
  const L0 = b => b.simyoung || (b.simyoung = { cakes: [], fly: [], leave: [], fx: [] });
  const bubble = (b, u, txt, color) => { b.texts.push({ x: u.x, y: u.y - 70, txt, color: color || '#fff6dc', size: 10, t: 0, dur: 1.6, bubble: true, u }); b.hooks.onVoice && b.hooks.onVoice(u, txt, null); };
  const mainFoe = (b, u) => { const L = b.u.filter(o => o.team !== u.team && !o.summon && !o.dead); if (!L.length) return null; let m = L[0]; for (const o of L) if (dist(u, o) < dist(u, m)) m = o; return m; };
  function spot(b, pad, avoid, minD) {
    for (let i = 0; i < 50; i++) { const x = rand(AR.x + 24, AR.x + AR.w - 24), y = rand(AR.y + 30, AR.y + AR.h - 20), q = b.clampPos(x, y, pad);
      if (Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || b.blockAt(x, y, pad + 4)) continue;
      if (avoid && Math.hypot(avoid.x - x, avoid.y - y) < (minD || 0)) continue; return { x, y }; }
    const q = b.clampPos(AR.x + AR.w / 2, AR.y + AR.h / 2, pad); return { x: q.x, y: q.y };
  }
  const edge = b => { const k = rand(0, 4) | 0; return k === 0 ? { x: AR.x + 6, y: rand(AR.y + 20, AR.y + AR.h - 10) } : k === 1 ? { x: AR.x + AR.w - 6, y: rand(AR.y + 20, AR.y + AR.h - 10) } : k === 2 ? { x: rand(AR.x + 20, AR.x + AR.w - 20), y: AR.y + 14 } : { x: rand(AR.x + 20, AR.x + AR.w - 20), y: AR.y + AR.h - 6 }; };

  // ---------- 그림 ----------
  const GUARD_DEF = { id: 'simyoung@guard', name: '전위대', color: '#22242c', sprite: { src: IMG + 'sy_guard.png', scale: 1.15, foot: 1 } };
  const DOC_DEF = { id: 'simyoung@doctor', name: '의사양반', color: '#f0f0f0', sprite: { src: IMG + 'sy_doctor.png', scale: 1.15, foot: 1 } };
  const REST_DEF = { id: 'simyoung@rest', name: '심영 (휴식)', color: COL, sprite: { src: IMG + 'sy_rest.png', scale: 1.15, foot: 0 } };
  const RUN = i => ({ id: ID + '@run' + i, name: '심영 (달리기)', color: COL, sprite: { src: IMG + 'sy_run' + i + '.png', scale: 1.15, foot: 1 } }); // 원본 Sim_Run1~4 (같은 크기·발 위치)
  const RUNB = i => ({ id: ID + '@runback' + i, name: '심영 (달리기 뒷모습)', color: COL, sprite: { src: IMG + 'sy_runback' + i + '.png', scale: 1.15, foot: 1 } }); // t376u: 위로 달릴 때 (생성한 뒷모습 4프레임, Sim_Run 과 같은 동작 순서)
  const POSES = { run1: RUN(1), run2: RUN(2), run3: RUN(3), run4: RUN(4), rb1: RUNB(1), rb2: RUNB(2), rb3: RUNB(3), rb4: RUNB(4) };
  // 그림 고르기 (game.js drawUnit): 연설·당황 = 앞모습(연설.png), 뒷모습(위로 갈 때) = back, 이동 = 달리기 4프레임, 서 있기·스킬 = 달리기 4번(정면). u.def 가 심영일 때만 불려서 흡수해 쓴 쪽에는 새지 않음
  function pickPose(u, b) { const A = u.action && u.action.type; if (A === 'sySpeech' || A === 'syPanic') return null; if (u.lookUp) return u.moving ? 'rb' + (1 + (Math.floor(u.walk * 0.4) % 4)) : null; return u.moving ? 'run' + (1 + (Math.floor(u.walk * 0.4) % 4)) : 'run4'; }
  const SUM = (id, name) => ({ id: 'simyoung@' + id, name, gender: 'male', color: '#888', noDraw: true, stats: { hp: 1, atk: 0, spd: 0, range: 0, atkRate: 0, def: 0 }, attack: { element: 'blunt', delivery: 'melee' }, skills: [] });
  const SITE_DEF = SUM('site', '백병원(건설 중)'), GUARD_U = SUM('guardU', '전위대');
  const sprOk = def => { try { const s = Sprites.get(def); return s && s.img ? s : null; } catch (e) { return null; } };
  function drawSpr(c, def, x, y, face, o = {}) { const s = sprOk(def); if (!s) return; const S = o.back && s.back ? s.back : s; c.save(); c.globalAlpha = o.a ?? 1; c.imageSmoothingEnabled = false;
    c.translate(Math.round(x), Math.round(y)); if (o.rot) { c.translate(0, -S.dh / 2); c.rotate(o.rot); c.translate(0, S.dh / 2); } if (face < 0) c.scale(-1, 1);
    c.drawImage(S.img, 0, 0, S.fw, S.fh, -S.dw / 2, -S.dh + S.foot, S.dw, S.dh); c.restore(); }
  function drawCake(c, x, y, k) { x = Math.round(x); y = Math.round(y); const s = k || 1; // 호두 모양 빵: 갈색 타원 + 홈 + 윤기
    c.fillStyle = '#5a3414'; c.fillRect(x - 5 * s, y - 7 * s, 10 * s, 8 * s); c.fillRect(x - 6 * s, y - 6 * s, 12 * s, 6 * s);
    c.fillStyle = CAKE; c.fillRect(x - 4 * s, y - 6 * s, 8 * s, 6 * s); c.fillRect(x - 5 * s, y - 5 * s, 10 * s, 4 * s);
    c.fillStyle = '#7a4a1c'; c.fillRect(x - 1 * s, y - 6 * s, 1 * s, 6 * s); c.fillRect(x - 4 * s, y - 3 * s, 3 * s, 1 * s); c.fillRect(x + 1 * s, y - 4 * s, 3 * s, 1 * s);
    c.fillStyle = '#f0c080'; c.fillRect(x - 3 * s, y - 5 * s, 2 * s, 1 * s); }
  function drawHosp(c, H, T) { const x = Math.round(H.x), y = Math.round(H.y), W = 64, Hh = 54, k = H.ph === 'build' ? Math.min(1, H.t / D.hosp.build) : 1, top = y - Math.round(Hh * Math.max(0.12, k));
    c.save(); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x - W / 2 - 2, y - 3, W + 4, 6);
    c.beginPath(); c.rect(x - W / 2 - 4, top - 14, W + 8, y - top + 16); c.clip();
    c.fillStyle = '#2a2a30'; c.fillRect(x - W / 2 - 1, y - Hh - 1, W + 2, Hh + 2); c.fillStyle = '#eef0f2'; c.fillRect(x - W / 2, y - Hh, W, Hh);
    c.fillStyle = '#c8ccd4'; c.fillRect(x - W / 2, y - 6, W, 6); c.fillStyle = '#a8443a'; c.fillRect(x - W / 2 - 3, y - Hh - 4, W + 6, 6);
    c.fillStyle = '#7ab0d8'; for (const wx of [-24, 12]) c.fillRect(x + wx, y - Hh + 12, 12, 10); // 창문
    c.fillStyle = '#5a3a24'; c.fillRect(x - 7, y - 20, 14, 20); c.fillStyle = '#3a2414'; c.fillRect(x + 3, y - 11, 2, 2); // 문
    c.fillStyle = RED; c.fillRect(x - 2, y - Hh + 8, 4, 12); c.fillRect(x - 6, y - Hh + 12, 12, 4); // 적십자
    c.restore();
    if (k >= 0.35) { c.save(); c.font = 'bold 9px "Galmuri11", "Malgun Gothic", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#2a2a30'; c.fillRect(x - 17, y - Hh - 15, 34, 11); c.fillStyle = '#ffffff'; c.fillText('백병원', x, y - Hh - 9.5); c.restore(); }
    if (H.ph === 'build') { c.save(); c.strokeStyle = '#a07040'; c.lineWidth = 2; for (const sx of [-W / 2 - 4, W / 2 + 4]) { c.beginPath(); c.moveTo(x + sx, y); c.lineTo(x + sx, y - Hh - 6); c.stroke(); } // 비계
      for (let j = 1; j <= 3; j++) { c.beginPath(); c.moveTo(x - W / 2 - 4, y - j * 16); c.lineTo(x + W / 2 + 4, y - j * 16); c.stroke(); } c.restore(); }
    if (H.ph === 'in') { const U = H.u, simy = !!(U && U.def && U.def.id === ID), r = sprOk(simy ? REST_DEF : (U && (U.fdef || U.def))); // 안에 있는 사람: 심영은 휴식 그림, 흡수해 쓴 캐릭터는 그 캐릭터의 현재 그림(머리 쪽)
      if (r) { c.save(); c.imageSmoothingEnabled = false; c.beginPath(); c.rect(x - 24, y - Hh + 12, 26, 15); c.clip();
        if (simy) c.drawImage(r.img, 0, 0, r.fw, r.fh, x - 24 - 4, y - Hh + 10, r.dw * 0.8, r.dh * 0.8);
        else { const sw = r.fw * 0.8, sh = Math.min(r.fh, sw * 15 / 26); c.fillStyle = '#a8c8e0'; c.fillRect(x - 24, y - Hh + 12, 26, 15); c.drawImage(r.img, r.fw * 0.1, 0, sw, sh, x - 24, y - Hh + 12, 26, 15); }
        c.restore(); } } }
  function bar(c, x, y, w, k, col, label) { c.save(); c.fillStyle = 'rgba(10,10,16,0.85)'; c.fillRect(Math.round(x - w / 2) - 1, Math.round(y) - 1, w + 2, 7); c.fillStyle = col; c.fillRect(Math.round(x - w / 2), Math.round(y), Math.round(w * Math.max(0, Math.min(1, k))), 5);
    if (label) { c.font = 'bold 9px "Galmuri11", "Malgun Gothic", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.strokeText(label, x, y - 1); c.fillStyle = '#ffffff'; c.fillText(label, x, y - 1); } c.restore(); }

  // ---------- 1. 폭★8 ----------
  function cakeSpot(b, u, C) { // 심영 주변(70~190px) 무작위 지점 — 굴러오지 않으므로 걸어서 닿을 거리에 둠, 서로 겹치지 않게
    const L = L0(b).cakes.filter(k => k.u === u);
    for (let i = 0; i < 40; i++) { const a = rand(0, TAU), r = rand(C.near0, C.near1), x = u.x + Math.cos(a) * r, y = u.y + Math.sin(a) * r * 0.8, q = b.clampPos(x, y, 8);
      if (Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || b.blockAt(x, y, 10) || L.some(k => Math.hypot(k.x - x, k.y - y) < 46)) continue; return { x, y }; }
    return spot(b, 6, u, 50); }
  SKILLS.syBomb = { desc: '맵 무작위 지점에 호두과자 3개가 생깁니다. 호두과자는 심영 주변 70~190px 안에 커다랗게 생기고(굴러오지 않고 제자리에 있음, 반지름 42px 안에 들어가면 줍습니다) 상대가 밟으면(반지름 24px) 으깨집니다. 상대의 공격이 심영이나 다른 대상에게 정상으로 들어가면, 그 맞은 자리 근처(56px)의 호두과자도 으깨집니다. 호두과자 자체는 오브젝트가 아니라 공격을 막거나 흡수하거나 타깃이 되지 않습니다. 18초가 지나면 사라집니다. 8개를 모으면 0.7초 뒤 대폭발이 일어나 맵 전체의 모든 상대에게 ATK×5 피해(방어 30% 무시). 모은 개수는 심영 머리 위에 표시됩니다.',
    canUse: (u, e, d, b) => !u.syIn && (u.syCake || 0) < D.bomb.need && L0(b).cakes.filter(k => k.u === u).length <= 3,
    use(u, e0, b, s) { const C = { ...D.bomb, ...s }, L = L0(b);
      bubble(b, u, BOMB_SHOUT, '#ffe0b0'); b.stats.syBomb = (b.stats.syBomb || 0) + 1;
      for (let i = 0; i < C.n; i++) { const p = cakeSpot(b, u, C); L.cakes.push({ u, x: p.x, y: p.y, t: 0, life: C.life, C }); } } };
  // t377u: 호두과자는 유닛이 아님(공격을 막거나 타깃이 되지 않음). 상대 공격이 실제 대상에게 정상으로 들어간 지점 근처의 호두과자만 으깨짐
  function smashNear(b, x, y, src) { const L = b.simyoung; if (!L || b.over) return;
    for (const k of L.cakes) { if (k.dead || (src && k.u && src.team === k.u.team)) continue;
      if (Math.hypot(k.x - x, (k.y - y) / 0.8) < D.bomb.smash) { k.dead = true; b.text(k.x, k.y - 20, '으깨짐!', '#d8a060', 10); b.sparks(k.x, k.y - 4, CAKE, 8, 110); b.smoke(k.x, k.y - 4, '#c8a070', 5); b.stats.syCakeSmash = (b.stats.syCakeSmash || 0) + 1; } } }
  function cakeStep(b, dt) { const L = b.simyoung; if (!L) return;
    for (const k of L.cakes) { const u = k.u; k.t += dt; if (u.dead || !b.u.includes(u)) { k.dead = true; continue; }
      if (k.t >= k.life) { k.dead = true; b.smoke(k.x, k.y - 4, '#c8a070', 4); continue; }
      for (const o of b.foes(u)) { if (o.summon || o.hidden || o.airborne) continue; if (Math.hypot(o.x - k.x, (o.y - k.y) / 0.8) < k.C.stomp + o.pad * 0.5) { k.dead = true; b.text(k.x, k.y - 20, '으깸!', '#d8a060', 9); b.sparks(k.x, k.y - 4, CAKE, 5, 90); b.stats.syCakeStomp = (b.stats.syCakeStomp || 0) + 1; break; } }
      if (k.dead) continue;
      const d = Math.hypot(u.x - k.x, (u.y - k.y) / 0.8);
      if (d < k.C.pick + u.pad * 0.5 && !u.syIn) { k.dead = true; u.syCake = (u.syCake || 0) + 1; b.text(u.x, u.y - 60, `호두과자 ${u.syCake}/${k.C.need}`, '#ffd890', 10); b.sparks(u.x, u.y - 20, '#ffd890', 4, 80); b.stats.syCake = (b.stats.syCake || 0) + 1;
        if (u.syCake >= k.C.need && !u.syBoom) boom(b, u, k.C); continue; }
    }
    L.cakes = L.cakes.filter(k => !k.dead); }
  function boom(b, u, C) { u.syBoom = b.time + C.wind; bubble(b, u, '폭★8!!', '#ffb070'); b.flash = 0.6; b.shake(1.5); b.glow(u.x, u.y - 20, 60, '#ffb060', C.wind); }
  function boomFire(b, u) { const C = D.bomb; u.syBoom = 0; u.syCake = 0; b.stats.syBoom = (b.stats.syBoom || 0) + 1;
    b.flash = 1; b.shake(4); playSfx('boom'); L0(b).fx.push({ k: 'boom', t0: b.time, dur: 0.8 });
    for (let i = 0; i < 10; i++) { const x = rand(AR.x + 20, AR.x + AR.w - 20), y = rand(AR.y + 30, AR.y + AR.h - 10); b.shock(x, y, 6, 50, '#ffb060', 0.5, 6); b.burst(x, y - 10, '#ffd080', 8); }
    for (const o of b.foes(u)) { if (o.dead) continue; b.damage(u, o, u.st.atk * C.mult, { element: 'fire', delivery: 'ranged', pierce: C.pierce, noCrit: true, big: true, color: '#ffc080' }); b.burst(o.x, o.y - 16, '#ffb060', 14); } }

  // ---------- 2. 무작위 시민 선동 ----------
  const citizensOf = (b, u) => b.u.filter(o => o.summon && o.summon.syCit && o.summon.owner === u);
  function rosterPick(b, n) { const used = new Set(b.u.map(o => o.def && o.def.id)); const L = CHARACTERS.filter(c => c.id !== ID && !used.has(c.id) && c.sprite && (c.sprite.src || typeof c.sprite === 'string'));
    const out = []; while (out.length < n && L.length) out.push(L.splice(Math.floor(Math.random() * L.length), 1)[0]); return out; }
  SKILLS.sySpeech = { desc: '그 자리에 가만히 서서 7초 동안 연설합니다(연설 중 받는 피해 ×0.75). 이번 전투에 참가하지 않은 게임 캐릭터 3명이 무작위로 모여 들어 연설을 듣습니다. 연설 중 상대가 심영을 공격하면 시민들이 분노해 3초 동안 공격자에게 달려가 때립니다(한 번에 ATK×0.45). 시민은 피해를 받지 않고, 공격을 받으면 그냥 날아가 사라집니다. 연설이 끝나면 해산하고, 그 전에 시민이 모두 날아가면 심영이 "반동이다!" 하며 1초 동안 당황하고 연설이 끝납니다.',
    canUse: (u, e, d, b) => e && !e.dead && !u.syIn && !(L0(b).hosp && L0(b).hosp.ph === 'run') && d < 300 && rosterPick(b, 1).length > 0,
    use(u, e0, b, s) { const C = { ...D.speech, ...s }, defs = rosterPick(b, C.n); let t = 0, any = false;
      bubble(b, u, '학생과 시민 여러분!', '#fff0c0'); b.stats.sySpeech = (b.stats.sySpeech || 0) + 1;
      const base = rand(0, TAU);
      defs.forEach((def, i) => { const p = edge(b), a = base + i / defs.length * TAU;
        const w = GHOUL.summon(b, u, 'syCit', p.x, p.y, { def: { ...SUM('cit' + i, def.name) }, dur: 99, quiet: true, extra: { syCit: true, rd: def, ph: 'come', ang: a, tx: 0, ty: 0, anger: 0, foe: null, pt: 0 } });
        if (w) { w.atkT = 1e9; w.facing = u.x >= w.x ? 1 : -1; any = true; } });
      if (!any) return;
      u.buffs.push({ type: 'sySpeech', name: '연설', t: C.dur, dmgTaken: C.taken, nodispel: true });
      u.action = { type: 'sySpeech', step(dt) { t += dt; u.moving = false; if (u.dead) { u.action = null; return; }
        const cs = citizensOf(b, u);
        if (t > 1.2 && !cs.length) { u.action = null; panic(b, u, C); return; }
        if (t >= C.dur) { u.action = null; disperse(b, u); bubble(b, u, '해산!', '#c8d8ff'); return; }
        if (Math.random() < dt * 0.6) bubble(b, u, ['여러분!', '일어나십시오!', '들어 주시오!'][Math.floor(Math.random() * 3)], '#fff0c0'); } }; } };
  function panic(b, u, C) { bubble(b, u, '반동이다!', '#ff8a7a'); b.text(u.x, u.y - 84, '당황!', '#ff8a7a', 11); b.stats.syPanic = (b.stats.syPanic || 0) + 1; let t = 0; const bf = u.buff('sySpeech'); if (bf) bf.t = 0;
    u.action = { type: 'syPanic', step(dt) { t += dt; u.moving = false; u.facing = Math.sin(b.time * 20) > 0 ? 1 : -1; if (t >= C.panic || u.dead) u.action = null; } }; }
  function disperse(b, u) { const L = L0(b); const bf = u.buff('sySpeech'); if (bf) bf.t = 0;
    for (const w of citizensOf(b, u)) { const p = edge(b); L.leave.push({ def: w.summon.rd, x: w.x, y: w.y, tx: p.x, ty: p.y, t: 0 }); w.summon.ended = true; GHOUL.removeSummon(b, w); } }
  // t375u: 연설 도중 백병원이 완공되어 달려가거나 입원하면 연설을 정리 (시민은 해산, 연설 버프·분노 상태 해제). 안 그러면 시민이 계속 남아 싸우고 심영은 입원한 채 버프 고리만 남음
  function endSpeech(b, u) { if ((u.action && u.action.type === 'sySpeech') || u.buff('sySpeech') || citizensOf(b, u).length) { disperse(b, u); u.buffs = u.buffs.filter(x => x.type !== 'sySpeech'); if (u.action && u.action.type === 'sySpeech') u.action = null; bubble(b, u, '해산!', '#c8d8ff'); } }
  // t378u: 시민 자리 — 정해 둔 자리(각도·거리)가 벽·고체·맵 밖이면 갈 수 있는 다른 각도·거리로 다시 잡음 (못 가서 심영 쪽으로 몰려 밀치는 일 방지)
  function citSpot(b, u, S, C) { const at = (a, r) => ({ x: u.x + Math.cos(a) * r, y: u.y + Math.sin(a) * r * 0.7 });
    const ok = (p) => { const q = b.clampPos(p.x, p.y, 4); return Math.abs(q.x - p.x) < 1 && Math.abs(q.y - p.y) < 1 && !b.blockAt(p.x, p.y - 4, 8) && Math.hypot(p.x - u.x, p.y - u.y) > 22; };
    if (S.rr == null) S.rr = C.r; let p = at(S.ang, S.rr); if (ok(p)) return p;
    for (const r of [C.r, C.r * 1.25, C.r * 0.8, C.r * 1.5, C.r * 0.65]) for (const da of [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.6, -1.6, 2.1, -2.1, 2.6, -2.6, Math.PI]) { const a = S.ang + da, q = at(a, r); if (ok(q)) { S.ang = a; S.rr = r; return q; } }
    return { x: S.x0, y: S.y0 }; } // 갈 곳이 없으면 그 자리에 가만히 (심영을 밀지 않음)
  function speechLive(u) { return !!(u && !u.dead && !u.syIn && !u.airborne && u.action && u.action.type === 'sySpeech'); }
  function citStep(b, w, dt) { const S = w.summon, u = S.owner, C = D.speech; if (!speechLive(u)) { endSpeech(b, u); return; } S.pt += dt; w.kx = w.ky = 0; w.statuses = []; w.action = null; S.t = 99;
    const goTo = (tx, ty, sp) => { const dx = tx - S.x0, dy = ty - S.y0, d = Math.hypot(dx, dy); if (d < 2) return true; const st = Math.min(d, sp * dt); S.x0 += dx / d * st; S.y0 += dy / d * st; w.facing = dx >= 0 ? 1 : -1; S.walk = (S.walk || 0) + dt; return false; };
    if (S.x0 == null) { S.x0 = w.x; S.y0 = w.y; }
    if (S.anger > 0 && S.foe && !S.foe.dead) { S.anger -= dt; const f = S.foe, d = Math.hypot(f.x - S.x0, f.y - S.y0);
      if (d > 18 + f.pad) goTo(f.x + (S.x0 < f.x ? -14 : 14), f.y, C.walk * 1.3);
      else { S.punch = (S.punch || 0) - dt; w.facing = f.x >= S.x0 ? 1 : -1; if (S.punch <= 0) { S.punch = C.punch; b.damage(u, f, u.st.atk * C.mult, { element: 'blunt', delivery: 'melee', noCrit: true, color: '#ffd0b0' }); b.sparks(f.x, f.y - 18, '#ffd0b0', 3, 100); b.stats.syCitHit = (b.stats.syCitHit || 0) + 1; } } }
    else { const sp = citSpot(b, u, S, C), tx = sp.x, ty = sp.y; if (goTo(tx, ty, C.walk)) { S.walk = 0; w.facing = u.x >= S.x0 ? 1 : -1; } }
    const q = b.clampPos(S.x0, S.y0, 4); S.x0 = q.x; S.y0 = q.y; w.x = S.x0; w.y = S.y0; }
  function angerAll(b, u, src) { const cs = citizensOf(b, u); if (!cs.length || !src || src.summon) return; let fresh = false;
    for (const w of cs) { if (w.summon.anger <= 0) fresh = true; w.summon.anger = D.speech.angerT; w.summon.foe = src; }
    if (fresh) { b.text(u.x, u.y - 86, '분노한 시민들!', '#ff9a7a', 11); b.stats.syAnger = (b.stats.syAnger || 0) + 1; for (const w of cs) bubble(b, w, ['이 반동놈!', '심영 동지를 지켜라!', '때려라!'][Math.floor(Math.random() * 3)], '#ffb0a0'); } }

  // ---------- 3. 전위대 소환 ----------
  const guardsOf = (b, u) => b.u.filter(o => o.summon && o.summon.syGuard && o.summon.owner === u);
  SKILLS.syGuard = { desc: '전위대 1명을 불러 냅니다. 전위대는 9초 동안 상대를 계속 쫓아가 몸으로 길을 막고 상대를 밀어냅니다(상대에게 피해는 주지 않음, 몸으로 막는 오브젝트). 전위대 반경 70px 안에 있는 상대는 이동 속도가 45% 느려집니다(느려진 상대 발밑에 작은 표시). 전위대는 피해를 받지 않지만 공격을 한 번이라도 받으면 바로 날아가 사라집니다.',
    canUse: (u, e, d, b) => e && !e.dead && !u.syIn && d < 340 && !guardsOf(b, u).length,
    use(u, e0, b, s) { const C = { ...D.guard, ...s }; bubble(b, u, '전위대, 나와라!', '#d0d8ff'); b.stats.syGuard = (b.stats.syGuard || 0) + 1;
      for (let i = 0; i < C.n; i++) { const a = angTo(u, e0) + (i ? 0.7 : -0.7);
        const w = GHOUL.summon(b, u, 'syGuard', u.x + Math.cos(a) * 26, u.y + Math.sin(a) * 20, { def: GUARD_U, dur: C.dur, quiet: true, extra: { syGuard: true, C, i } });
        if (w) { w.atkT = 1e9; b.smoke(w.x, w.y - 10, '#9aa0b0', 6); } } } };
  function guardStep(b, w, dt) { const S = w.summon, u = S.owner, C = S.C; w.kx = w.ky = 0; w.statuses = []; w.action = null; if (S.x0 == null) { S.x0 = w.x; S.y0 = w.y; }
    const f = mainFoe(b, u); if (f) { const side = S.i ? 1 : -1, tx = f.x + side * 6, ty = f.y + (S.i ? 8 : -8), dx = tx - S.x0, dy = ty - S.y0, d = Math.hypot(dx, dy), stop = 14 + f.pad + C.gap;
      const df = Math.hypot(f.x - S.x0, f.y - S.y0); w.facing = f.x >= S.x0 ? 1 : -1;
      if (df > stop && d > 1) { const st = Math.min(d, C.spd * dt), nx = S.x0 + dx / d * st, ny = S.y0 + dy / d * st; if (!b.blockAt(nx, ny - 4, 6)) { S.x0 = nx; S.y0 = ny; } S.walk = (S.walk || 0) + dt; } else S.walk = 0;
      // 몸으로 막기: 상대가 전위대 몸에 파고들면 밀어냄
      const R = 14 + f.pad; if (df < R && !f.airborne && df > 0.01) { const pen = R - df, nx = (f.x - S.x0) / df, ny = (f.y - S.y0) / df, px = f.x + nx * pen, py = f.y + ny * pen, q = b.clampPos(px, py, f.pad, f);
        if (!b.blockAt(q.x, q.y - 4, 9 + f.pad)) { f.x = q.x; f.y = q.y; b.stats.syBlock = (b.stats.syBlock || 0) + dt; } } }
    // t376u: 전위대 가까이(slowR) 있는 상대는 이동 속도 감소 (0.25초짜리 버프를 계속 갱신, 작은 표시는 drawOver)
    for (const o of b.foes(u)) { if (o.summon || o.hidden) continue; if (Math.hypot(o.x - S.x0, o.y - S.y0) < C.slowR + o.pad * 0.5) { const sb = o.buffs.find(x => x.type === 'sySlow'); if (sb) sb.t = 0.25; else o.buffs.push({ type: 'sySlow', t: 0.25, spdMul: C.slow }); S.slowed = (S.slowed || 0) + dt; b.stats.syGuardSlow = (b.stats.syGuardSlow || 0) + dt; } }
    const q = b.clampPos(S.x0, S.y0, 4); S.x0 = q.x; S.y0 = q.y; w.x = S.x0; w.y = S.y0; }

  // ---------- 4. 백병원 건설 ----------
  SKILLS.syHospital = { desc: '맵 무작위 지점(상대에게서 먼 곳)에서 의사양반이 5초 동안 백병원을 천천히 짓습니다. 건설 중인 백병원은 피해를 1이라도 받으면 바로 무너집니다. 무사히 완공되면 심영이 곧바로 달려가 안으로 들어가고, 상대를 놀리며 체력을 천천히 회복합니다(초당 최대 체력의 1.5%). 완공된 백병원의 내구도(380)는 시간이 지나면 초당 27씩 줄어들어 약 14초 뒤 0이 되고, 안에 있는 동안 심영은 직접 맞지 않고 상대의 공격은 건물 내구도가 대신 받습니다. 내구도가 0이 되거나 상대가 부수면 백병원이 사라지고 심영이 나옵니다.',
    canUse: (u, e, d, b) => !u.syIn && !(L0(b).hosp) && u.hp < u.maxHp * 0.9,
    use(u, e0, b, s) { const C = { ...D.hosp, ...s }, f = mainFoe(b, u), p = spot(b, 34, f, 170);
      const site = GHOUL.summon(b, u, 'sySite', p.x, p.y, { def: SITE_DEF, dur: 99, quiet: true, extra: { sySite: true } }); if (!site) return; site.atkT = 1e9;
      L0(b).hosp = { u, x: site.x, y: site.y, ph: 'build', t: 0, hp: C.hp, maxHp: C.hp, C, site, tauntT: 0.5 };
      bubble(b, u, '의사양반! 병원 좀 지어 주시오!', '#e0f0ff'); b.stats.syHosp = (b.stats.syHosp || 0) + 1; b.ring(p.x, p.y, 4, 30, 0.4, '#e0f0ff'); } };
  function collapse(b, H, why) { const L = L0(b); if (L.hosp !== H) return; L.hosp = null; const u = H.u;
    if (H.site && b.u.includes(H.site)) { H.site.summon.ended = true; GHOUL.removeSummon(b, H.site); }
    b.debris(H.x, H.y - 20, 14); b.smoke(H.x, H.y - 20, '#c8c0b8', 12); b.shake(1.2); b.text(H.x, H.y - 70, why, '#ffd0b0', 11);
    if (u.syIn === H) { u.syIn = null; u.action = null; const q = b.clampPos(H.x, H.y + 18, u.pad, u); u.x = q.x; u.y = q.y; b.resolveBuildings(u, true); bubble(b, u, '의사양반!!', '#ffd0b0'); } }
  function hospStep(b, dt) { const H = b.simyoung && b.simyoung.hosp; if (!H) return; const u = H.u, C = H.C;
    if (u.dead || !b.u.includes(u)) { collapse(b, H, '백병원 철거'); return; }
    H.t += dt;
    if (H.ph === 'build') { if (H.site) { H.site.x = H.x; H.site.y = H.y; H.site.kx = H.site.ky = 0; H.site.statuses = []; H.site.summon.t = 99; }
      if (Math.random() < dt * 4) b.sparks(H.x + rand(-26, 26), H.y - rand(10, 40), '#e0d0a0', 1, 60);
      if (H.t >= C.build) { H.ph = 'run'; H.t = 0; endSpeech(b, u); if (H.site && b.u.includes(H.site)) { H.site.summon.ended = true; GHOUL.removeSummon(b, H.site); } H.site = null; b.text(H.x, H.y - 74, '백병원 완공!', '#a0ffb0', 12); b.ring(H.x, H.y - 20, 6, 40, 0.4, '#a0ffb0'); b.stats.syHospDone = (b.stats.syHospDone || 0) + 1;
        u.action = { type: 'syRun', step(dt2) { const tx = H.x, ty = H.y - 2, d = Math.hypot(tx - u.x, ty - u.y); u.moving = true; u.walk += dt2 * 30;
          if (d < 8 || H.t > 1.2) { u.x = tx; u.y = ty; u.action = null; enter(b, u, H); return; } const st = Math.min(d, C.run * dt2); u.x += (tx - u.x) / d * st; u.y += (ty - u.y) / d * st; u.facing = tx >= u.x ? 1 : -1; } }; }
      return; }
    if (H.ph === 'run') { if (u.syIn !== H && H.t > 1.5) enter(b, u, H); return; }
    if (H.ph === 'in') { u.x = H.x; u.y = H.y - 2; u.kx = u.ky = 0; u.push = null; u.pull = null;
      H.hp -= C.decay * dt; H.acc = (H.acc || 0) + u.maxHp * C.heal * dt; H.hT = (H.hT || 0) + dt; // 내구도는 시간에 따라 줄어듦 / 회복은 0.5초마다 정수로 모아서 (b.heal 은 소수를 반올림해 프레임마다 0 이 되어 안 올랐음)
      if (H.hT >= 0.5 || H.hp <= 0) { H.hT = 0; const n = Math.floor(H.acc); if (n >= 1) { H.acc -= n; const h0 = u.hp; b.heal(u, n, true); const g = Math.round(u.hp - h0); if (g > 0) { H.healed = (H.healed || 0) + g; b.stats.syHeal = (b.stats.syHeal || 0) + g; b.text(H.x + rand(-8, 8), H.y - 84, '+' + g, '#9cf0a0', 10); } } }
      H.tauntT -= dt; if (H.tauntT <= 0) { H.tauntT = C.taunt; bubble(b, u, ['날 잡아 봐라~ 메롱!', '여기는 백병원이야~', '의사양반, 나 좀 더 쉬겠소!', '약 오르지?'][Math.floor(Math.random() * 4)], '#c0ffd0'); }
      if (H.hp <= 0) collapse(b, H, '내구도 소진! 퇴원'); } }
  function enter(b, u, H) { if (H.ph === 'in') return; endSpeech(b, u); H.ph = 'in'; H.t = 0; u.syIn = H; u.statuses = u.statuses.filter(s => { const d = STATUS_DEFS[s.id]; return d && d.positive; }); b.smoke(H.x, H.y - 10, '#e8e8f0', 8); bubble(b, u, '의사양반, 나 입원하오!', '#c0ffd0');
    u.action = { type: 'syIn', step() { u.moving = false; if (!u.syIn) u.action = null; } }; }

  // ---------- 피해 훅: 시민·전위대 → 날아감 / 건설 중 백병원 → 무너짐 / 입원 중 → 건물이 맞음 / 연설 중 피격 → 시민 분노 ----------
  function fly(b, w, src) { const S = w.summon; if (S.gone) return; S.gone = true; const dir = src ? (w.x >= src.x ? 1 : -1) : -w.facing;
    L0(b).fly.push({ def: S.syCit ? S.rd : GUARD_DEF, x: w.x, y: w.y, vx: dir * 120 + rand(-20, 20), t: 0, spin: dir * rand(9, 14), face: w.facing });
    b.shock(w.x, w.y - 16, 4, 22, '#ffffff', 0.25, 3); b.text(w.x, w.y - 50, S.syCit ? '으악!' : '퍽!', '#ffffff', 9); b.stats[S.syCit ? 'syCitFly' : 'syGuardFly'] = (b.stats[S.syCit ? 'syCitFly' : 'syGuardFly'] || 0) + 1; GHOUL.removeSummon(b, w); }
  const isCit = u => !!(u && u.summon && u.summon.syCit), isG = u => !!(u && u.summon && u.summon.syGuard), isSite = u => !!(u && u.summon && u.summon.sySite);
  function hospHit(b, u, amt) { const H = u.syIn; if (!H) return 0; const a = Math.max(1, Math.round(amt)); H.hp -= a; if (!H.hitMsg) { H.hitMsg = 1; b.text(H.x, H.y - 84, '건물이 대신 맞는다!', '#ffe0a0', 11); } b.text(H.x + rand(-10, 10), H.y - 60, '내구도 -' + a, '#ffd0c0', 10); b.sparks(H.x + rand(-20, 20), H.y - rand(10, 40), '#d8d8e0', 3, 90); b.stats.syHospDmg = (b.stats.syHospDmg || 0) + a;
    if (H.hp <= 0) collapse(b, H, '백병원 붕괴!'); return a; }
  const oDmg = Battle.prototype.damage;
  Battle.prototype.damage = function (src, tgt, amt, o = {}) {
    if (isCit(tgt) || isG(tgt)) { if (src && src.team !== tgt.team && !this.over) fly(this, tgt, src); return 0; }
    if (isSite(tgt)) { if (src && src.team !== tgt.team && !this.over && amt > 0) { const H = this.simyoung && this.simyoung.hosp; if (H) collapse(this, H, '건설 실패! 와르르'); } return 0; }
    if (tgt.syIn) { if (src && src.team !== tgt.team && !this.over && !o.dot) { const h = hospHit(this, tgt, amt); if (h > 0) smashNear(this, tgt.x, tgt.y, src); return h; } return 0; }
    const r = oDmg.call(this, src, tgt, amt, o);
    if (r > 0 && src && src.team !== tgt.team && !o.dot) { smashNear(this, tgt.x, tgt.y, src); if (tgt.action && tgt.action.type === 'sySpeech') angerAll(this, tgt, src.summon ? src.summon.owner : src); }
    return r; };
  // t378u: 오쿠야스 '공간 삭제' 등이 입원 중인 유닛에게 닿으면 백병원을 무너뜨려 밖으로 내보냄 (그 뒤 평소 규칙으로 피해)
  Battle.prototype.syEvict = function (u, why) { const H = u && u.syIn; if (!H) return false; collapse(this, H, why || '백병원 철거'); if (u.syIn) { u.syIn = null; u.action = null; } return true; };
  const oFixed = Battle.prototype.fixedDamage;
  Battle.prototype.fixedDamage = function (src, tgt, amt, o) {
    if (isCit(tgt) || isG(tgt)) { if (src && src.team !== tgt.team) fly(this, tgt, src); return 0; }
    if (isSite(tgt)) { const H = this.simyoung && this.simyoung.hosp; if (H && src && src.team !== tgt.team) collapse(this, H, '건설 실패! 와르르'); return 0; }
    if (tgt.syIn) { if (src && src.team !== tgt.team) { const h = hospHit(this, tgt, amt); if (h > 0) smashNear(this, tgt.x, tgt.y, src); return h; } return 0; }
    const r = oFixed.call(this, src, tgt, amt, o); if (r > 0 && src && src.team !== tgt.team) smashNear(this, tgt.x, tgt.y, src); return r; };
  const oSt = Battle.prototype.applyStatus; Battle.prototype.applyStatus = function (tgt, id, dur, src, o) { if (isCit(tgt) || isG(tgt) || isSite(tgt)) return null; if (tgt.syIn) { const d = STATUS_DEFS[id]; if (!d || !d.positive) return null; } return oSt.call(this, tgt, id, dur, src, o); };
  const oKb = Battle.prototype.knockback; Battle.prototype.knockback = function (tgt, ...a) { if (isCit(tgt) || isG(tgt) || isSite(tgt) || tgt.syIn) return; return oKb.call(this, tgt, ...a); };
  const oPull = Battle.prototype.pull; Battle.prototype.pull = function (tgt, ...a) { if (isCit(tgt) || isG(tgt) || isSite(tgt) || tgt.syIn) return; return oPull.call(this, tgt, ...a); };

  // t378u: 심영의 시민·전위대·건설 현장은 같은 편 유닛과 몸이 부딪혀도 서로 밀치지 않음 (game.js collide 의 밀어내기 자체를 건너뜀). 상대와는 그대로 (전위대 길막)
  const oCollide = Battle.prototype.collide;
  Battle.prototype.collide = function (a, c) { if (a.team === c.team && (isCit(a) || isG(a) || isSite(a) || isCit(c) || isG(c) || isSite(c))) return; return oCollide.call(this, a, c); };

  // ---------- 스테이지 훅 (모든 스테이지) ----------
  STAGE_HOOKS.push({
    match: () => false,
    step(b, dt) {
      if (b.winner && b.winner.summon && (isCit(b.winner) || isG(b.winner) || isSite(b.winner))) b.winner = b.winner.summon.owner;
      for (const u of b.u) if (!u.dead && u.buffs && u.buffs.length && !(u.action && u.action.type === 'sySpeech') && u.buffs.some(x => x.type === 'sySpeech')) u.buffs = u.buffs.filter(x => x.type !== 'sySpeech'); // t378u: 연설이 끝났는데 남은 연설 버프(고리) 정리
      const L = b.simyoung; if (L) { for (const f of L.fly) { f.t += dt; f.x += f.vx * dt; } L.fly = L.fly.filter(f => f.t < 0.9);
        for (const v of L.leave) { v.t += dt; const dx = v.tx - v.x, dy = v.ty - v.y, d = Math.hypot(dx, dy); if (d > 2) { v.x += dx / d * Math.min(d, 150 * dt); v.y += dy / d * Math.min(d, 150 * dt); v.face = dx >= 0 ? 1 : -1; } } L.leave = L.leave.filter(v => v.t < 1.6);
        L.fx = L.fx.filter(f => b.time - f.t0 < f.dur); }
      if (held(b) || b.over) return;
      for (const u of b.u) if (!u.dead && u.syBoom && b.time >= u.syBoom) boomFire(b, u);
      if (L) { cakeStep(b, dt); hospStep(b, dt); }
      if (b.u.some(o => o.summon && (o.summon.syCit || o.summon.syGuard))) for (const w of b.u.slice()) { if (!b.u.includes(w)) continue; if (isCit(w)) citStep(b, w, dt); else if (isG(w)) guardStep(b, w, dt); }
    },
    drawOver(ctx, b) {
      const V = b._v3d, T = b.time, L = b.simyoung;
      const st = (x, y, z, w, h, fn) => { if (V) V.stand({ x, y, z, w, h, draw: fn }); else { ctx.save(); ctx.translate(0, -z); fn(ctx); ctx.restore(); } };
      if (L) { for (const k of L.cakes) { const bob = Math.round(Math.sin(T * 6 + k.x) * 1), a = k.life - k.t < 3 ? (Math.sin(T * 14) > 0 ? 1 : 0.4) : 1; st(k.x, k.y, 0, 60, 50, c => { c.save(); c.globalAlpha = a; c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(Math.round(k.x) - 16, Math.round(k.y) - 2, 32, 5); drawCake(c, k.x, k.y - 1 + bob, D.bomb.size); c.restore(); }); }
        const H = L.hosp; if (H) st(H.x, H.y, 0, 90, 100, c => { drawHosp(c, H, T);
          if (H.ph === 'build') { const k = Math.min(1, H.t / H.C.build), hop = Math.abs(Math.sin(T * 10)) * 2; drawSpr(c, DOC_DEF, H.x + 40, H.y + 6 - hop, -1); bar(c, H.x, H.y + 10, 56, k, '#7ac0ff', `건설 ${Math.floor(k * 100)}%`); }
          else bar(c, H.x, H.y - 72, 56, H.hp / H.maxHp, H.hp / H.maxHp > 0.4 ? '#6ee070' : '#ff6a5a', `내구도 ${Math.max(0, Math.ceil(H.hp))}/${H.maxHp}`); });
        for (const f of L.fly) { const k = f.t / 0.9; st(f.x, f.y, Math.sin(k * Math.PI) * 46, 90, 110, c => drawSpr(c, f.def, f.x, f.y, f.face, { rot: f.spin * f.t, a: 1 - k * k })); }
        for (const v of L.leave) st(v.x, v.y, 0, 80, 100, c => drawSpr(c, v.def, v.x, v.y, v.face, { a: Math.min(1, (1.6 - v.t) / 0.5) }));
        for (const f of L.fx) if (f.k === 'boom') { const q = (T - f.t0) / f.dur; if (!V) { ctx.save(); ctx.globalAlpha = (1 - q) * 0.55; ctx.fillStyle = '#ffb060'; ctx.fillRect(AR.x, AR.y, AR.w, AR.h); ctx.restore(); } } }
      for (const w of b.u) { if (!w.summon) continue; const S = w.summon;
        if (S.syCit) { const bob = S.walk ? Math.round(Math.abs(Math.sin(T * 12)) * 2) : (Math.sin(T * 5 + w.x) > 0.7 ? 1 : 0), up = S.owner && S.owner.y < w.y - 4 && S.anger <= 0;
          st(w.x, w.y, 0, 80, 100, c => { drawSpr(c, S.rd, w.x, w.y - bob, w.facing, { back: up }); if (S.anger > 0) { c.save(); c.fillStyle = '#ff4a3a'; c.font = 'bold 11px sans-serif'; c.textAlign = 'center'; c.fillText('💢', w.x + 10, w.y - 50); c.restore(); } }); }
        else if (S.syGuard) { const bob = S.walk ? Math.round(Math.abs(Math.sin(T * 14)) * 2) : 0; st(w.x, w.y, 0, 60, 70, c => drawSpr(c, GUARD_DEF, w.x, w.y - bob, w.facing)); } }
      for (const o of b.u) { if (o.dead || o.summon || o.syIn || !o.buffs.some(x => x.type === 'sySlow')) continue; // 전위대에 느려진 상대: 발밑 작은 표시
        st(o.x, o.y, 0, 40, 20, c => { c.save(); c.strokeStyle = 'rgba(150,190,255,0.85)'; c.lineWidth = 1; c.beginPath(); c.ellipse(Math.round(o.x), Math.round(o.y) + 1, 11, 4.5, 0, 0, TAU); c.stroke(); c.fillStyle = 'rgba(150,190,255,0.9)'; const bx = Math.round(o.x), by = Math.round(o.y) + 7; c.fillRect(bx - 5, by, 3, 2); c.fillRect(bx - 1, by + 1, 3, 2); c.fillRect(bx + 3, by, 3, 2); c.restore(); }); }
      for (const u of b.u) { if (u.dead) continue; const n = u.syCake || 0; // 모은 호두과자 개수 (머리 위, 크게)
        if (n > 0 || (L && L.cakes.some(k => k.u === u))) { const y = u.syIn ? u.y - 96 : u.y - 76 - b.airZ(u); st(u.x, u.y, 0, 60, 120, c => { c.save(); drawCake(c, u.x - 15, y + 5, 1); c.font = 'bold 11px "Galmuri11", "Malgun Gothic", sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.9)';
          const s = `${n}/${D.bomb.need}`; c.strokeText(s, u.x - 7, y + 1); c.fillStyle = n >= D.bomb.need - 2 ? '#ffb060' : '#ffe8b0'; c.fillText(s, u.x - 7, y + 1); c.restore(); }); } }
    },
  });

  CHARACTERS.push({
    id: ID, name: '심영', fullName: '심영 (야인시대)', gender: 'male', color: COL,
    stats: { hp: 1150, atk: 28, spd: 230, range: 46, atkRate: 0.95, def: 22, crit: 0.06, critMult: 1.7 },
    attack: { element: 'blunt', delivery: 'melee' },
    resist: {},
    skills: [
      { id: 'syBomb', name: '폭★8', cd: 7 },
      { id: 'sySpeech', name: '무작위 시민 선동', cd: 16 },
      { id: 'syGuard', name: '전위대 소환', cd: 13 },
      { id: 'syHospital', name: '백병원 건설', cd: 24 },
    ],
    passiveDesc: '버텨서 유리하게 싸우는 캐릭터. 시민·전위대로 시간을 끌고, 호두과자 8개를 모아 대폭발을 노리며, 백병원에서 회복합니다.',
    sprite: { src: IMG + 'sy_front.png', back: IMG + 'sy_back.png', scale: 1.15, foot: 1, faces: { front: 'right', back: 'right' } }, // 원본 50칸 도트(1칸=1px) 43x49 / 37x49 → 약 56px
    portrait: IMG + 'sy_portrait.png',
    poses: POSES, pickPose, // 달리기 프레임 미리 불러오기는 main.js 가 poses 로 함
    extraDefs: [GUARD_DEF, DOC_DEF, REST_DEF], // 전위대·의사양반·병원 휴식 그림 미리 불러오기 (main.js)
    lines: {
      skill: { '폭★8': [BOMB_SHOUT], '무작위 시민 선동': ['학생과 시민 여러분!'], '전위대 소환': ['전위대, 나와라!'], '백병원 건설': ['의사양반!'] },
      event: {
        battleStart: ['나 심영이오!', '학생과 시민 여러분!'],
        lowHp: ['의사양반! 의사양반!'], stunned: ['으억…!'],
        win: ['버티니까 이기는구먼!'], lose: ['의사양반… 으으…'],
      },
    },
  });
})();

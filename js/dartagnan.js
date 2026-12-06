/**
 * 달타냥 — 푸른 삼각모·금발 총사. 레이피어(찌르기)와 화승총을 쓰는 근접 캐릭터 (평타: 레이피어 찌르기)
 *  1. 쾌검     : 레이피어로 3번 찌름. 찌를 때마다 정해진 거리(92)만큼 상대 쪽으로 찌르며 나아가고(비추적), 그 뒤 무작위 방향으로 80px 빠르게 이동했다가 다시 조준해 찌름.
 *                마지막 3타에 맞으면 상대를 벽까지 밀쳐 냄 (벽에 부딪혀도 피해 없음 — b.knockback 은 벽 피해가 없음)
 *  2. 가이드 샷 : 화승총을 들고 제자리에 서서 5번 연사. 쏠 때마다 상대를 다시 조준. 산탄 9발은 멀수록 넓게 퍼지고 도중에 사라짐 (가까이서만 아픔)
 *  3. 스프링   : (패시브) 시간이 지날수록 이동속도가 점점 빨라짐(12초에 +50%). 공격을 받으면 처음부터. 속도 +20% 이상일 때 피해를 받으면 공중 상태(이동 가능)
 *  4. 피어싱   : 레이피어로 한 번 찌름. 맞히면 반대로 물러난 뒤 무작위 방향으로 움직이고 이동속도 +5%(스프링과 중첩). 제한 시간 안에 쿨타임 없이 또 찌를 수 있음(최대 9회, 적중마다 속도 중첩, 제한 시간은 점점 줄어듦)
 *  난수는 전부 Math.random/rand (전투 중 시드 난수). 그리기 코드는 난수·전투 값을 바꾸지 않음 (b.time 기반)
 *  그림: 몸 assets/dartagnan/front·back·portrait.png (원본 assets/d'Artagnan/달타냥.png 에서 잘라냄, tools/gen_dartagnan_sprites.py), 레이피어·화승총은 js/game.js WEAPONS 의 코드 도트
 */
(() => {
  const TAU = Math.PI * 2, ID = 'dartagnan', COL = '#3a6ad8', GOLD = '#ffd870', ICE = '#bfe0ff', FIRE = '#ffb060', SMOKE = '#e8e0d8';
  const IMG = 'assets/dartagnan/';
  const angTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const isD = u => !!(u && u.def && u.def.id === ID);
  const held = b => !!(window.BSB_HELD && window.BSB_HELD(b)); // 야구장: 공을 치기 전엔 산탄 정지
  const S0 = b => b.dartagnan || (b.dartagnan = { shots: [], fx: [] });
  const D = {
    quick: { n: 3, wind: 0.12, adv: 92, advT: 0.13, stop: 30, hop: 80, hopT: 0.14, mult: 0.55, finMult: 0.9, push: 950, pushT: 0.9, end: 0.25 },
    shot: { shots: 5, aim: 0.45, gap: 0.2, tail: 0.3, pellets: 9, cone: 0.22, spd: 900, rMin: 90, rMax: 260, hitR: 12, mult: 0.075, minK: 0.5, muzzle: 30 },
    spring: { max: 0.5, ramp: 12, air: 1.2, airDur: 1.1, airH: 20 },
    pierce: { mult: 1.25, pierce: 0.3, reach: 100, lunge: 46, lungeT: 0.1, hold: 0.08, back: 80, backT: 0.16, rnd: 0.3, rndMul: 1.2, spd: 0.05, spdT: 4, max: 9, win0: 2.8, winStep: 0.25, winMin: 0.9, miss: 0.18 },
  };

  // 한 걸음 (경기장 밖·장애물이면 막힘): 움직였으면 true
  function stepMove(b, u, ang, len) {
    const px = u.x + Math.cos(ang) * len, py = u.y + Math.sin(ang) * len, q = b.clampPos(px, py, u.pad, u);
    const blocked = Math.abs(q.x - px) > 0.3 || Math.abs(q.y - py) > 0.3 || b.blockAt(px, py - 4, 9 + u.pad);
    if (!blocked) { u.x = px; u.y = py; } return !blocked;
  }
  // 무작위 방향: 끝 지점이 열린 방향만 (8번 뽑아 열린 곳이 없으면 상대 반대쪽)
  function openAngle(b, u, len, away) {
    for (let k = 0; k < 8; k++) { const a = rand(0, TAU), px = u.x + Math.cos(a) * len, py = u.y + Math.sin(a) * len, q = b.clampPos(px, py, u.pad, u);
      if (Math.abs(q.x - px) <= 0.3 && Math.abs(q.y - py) <= 0.3 && !b.blockAt(px, py - 4, 9 + u.pad)) return a; }
    return away != null ? away : rand(0, TAU);
  }
  // 찌르기 판정: 몸 앞(ang 방향) 길이 len·너비 w 안의 상대
  const stab = (u, o, ang, len, w) => { const dx = o.x - u.x, dy = (o.y - u.y) / 0.8, al = dx * Math.cos(ang) + dy * Math.sin(ang), pe = Math.abs(-dx * Math.sin(ang) + dy * Math.cos(ang));
    return al >= -10 && al <= len + o.pad && pe <= w + o.pad; };
  const liveFoe = (b, u, e0) => (e0 && !e0.dead && !e0.hidden ? e0 : b.foes(u).find(o => !o.hidden) || null);
  const faceTo = (u, ang) => { u.facing = Math.cos(ang) >= 0 ? 1 : -1; };
  const afterImg = (b, u) => b.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.22, a: 0.3 });

  // ---------- 1. 쾌검 ----------
  SKILLS.dtQuick = { desc: '레이피어로 3번 찌릅니다. 찌를 때마다 정해진 거리(92px)를 상대 쪽으로 찌르며 나아가고(비추적, 상대에 닿으면 멈춤), 찌른 뒤엔 무작위 방향으로 80px 빠르게 이동했다가 다시 상대를 조준해 찌릅니다. 1·2타는 ATK×0.55, 마지막 3타는 ATK×0.9이며 맞으면 상대를 벽까지 밀쳐 냅니다(벽에 부딪혀도 추가 피해 없음). 공중의 상대는 맞지 않습니다.',
    canUse: (u, e, d) => e && !e.dead && !e.airborne && d < 170,
    use(u, e0, b, s) { const C = { ...D.quick, ...s }; let i = 0, ph = 'wind', t = 0, ang = angTo(u, e0), go = 0, lim = C.adv, hit = false, hopA = 0, hopGo = 0, tgt = e0;
      b.text(u.x, u.y - 64, '쾌검!', ICE, 10); b.stats.dtQuick = (b.stats.dtQuick || 0) + 1;
      const startWind = () => { ph = 'wind'; t = 0; tgt = liveFoe(b, u, tgt) || tgt; if (tgt) { ang = angTo(u, tgt); faceTo(u, ang); b.telegraphLine(u.x, u.y - 14, u.x + Math.cos(ang) * (C.adv + 60), u.y - 14 + Math.sin(ang) * (C.adv + 60) * 0.8, 6, C.wind, 'rgba(160,210,255,0.5)'); } };
      startWind();
      u.action = { type: 'dtQuick', trail: '#bcd8ff', step(dt) {
        t += dt; u.moving = false;
        if (u.dead) { u.action = null; return; }
        if (ph === 'wind') {
          if (tgt && !tgt.dead) { ang = angTo(u, tgt); faceTo(u, ang); }
          if (t >= C.wind) { ph = 'thrust'; t = 0; go = 0; hit = false; const d0 = tgt ? Math.hypot(tgt.x - u.x, tgt.y - u.y) : C.adv; lim = Math.min(C.adv, Math.max(20, d0 - C.stop));
            u.wSwing = { t: 0, dur: 0.24, ang: Math.atan2((tgt ? tgt.y - 18 : u.y) - (u.y - 20), (tgt ? tgt.x : u.x + Math.cos(ang)) - u.x), k: 'rapier' }; playSfx('dash'); charSfx(u, 'dtQuick');
            b.sparks(u.x + Math.cos(ang) * 30, u.y - 18, ICE, 3, 120); }
          return; }
        if (ph === 'thrust') {
          if (go < lim) { const st = Math.min(lim - go, C.adv / C.advT * dt); if (stepMove(b, u, ang, st)) go += st; else go = lim; afterImg(b, u); }
          if (!hit) for (const o of b.foes(u)) { if (o.hidden || o.airborne || !stab(u, o, ang, 62, 17)) continue; hit = true;
            const fin = i === C.n - 1;
            b.damage(u, o, u.st.atk * (fin ? C.finMult : C.mult), { element: 'slash', delivery: 'melee', noCrit: !fin, color: '#cfe6ff' }); b.sparks(o.x, o.y - 18, ICE, fin ? 8 : 4, 170);
            if (fin) { b.shock(o.x, o.y - 10, 4, 34, ICE, 0.3, 3); b.shake(1.6); b.stats.dtWall = (b.stats.dtWall || 0) + 1;
              if (!o.dead) { b.text(o.x, o.y - 76, '날려버려!', '#e0f0ff', 10); b.knockback(o, ang, C.push, C.pushT, () => { b.shake(1.2); b.text(o.x, o.y - 66, '쾅!', '#e0f0ff', 9); }); } } }
          if (t >= C.advT + 0.06) { i++; if (i >= C.n) { ph = 'end'; t = 0; } else { ph = 'hop'; t = 0; hopGo = 0; hopA = openAngle(b, u, C.hop, ang + Math.PI); } }
          return; }
        if (ph === 'hop') {
          if (hopGo < C.hop) { const st = Math.min(C.hop - hopGo, C.hop / C.hopT * dt); if (stepMove(b, u, hopA, st)) hopGo += st; else hopGo = C.hop; afterImg(b, u); u.moving = true; u.walk += dt * 40; }
          if (t >= C.hopT + 0.02) startWind(); return; }
        if (t >= C.end) { u.action = null; u.wSwing = null; u.dir = fixAngle(ang + Math.PI + rand(-0.8, 0.8)); }
      } };
    } };

  // ---------- 2. 가이드 샷 ----------
  SKILLS.dtShot = { desc: '화승총을 들고 그 자리에 선 채 0.45초 조준한 뒤 0.2초 간격으로 5번 쏩니다. 쏠 때마다 상대를 다시 조준하고 산탄 9발을 퍼뜨립니다(탄 1발 ATK×0.075, 가까울수록 위력이 커서 먼 거리의 절반(×0.5)까지 줄어듦). 멀수록 산탄이 넓게 퍼지고 탄이 90~260px 사이에서 사라져서, 가까이서는 아프지만 멀리서는 거의 맞지 않습니다. 쏘는 동안은 제자리에 고정됩니다.',
    canUse: (u, e, d) => e && !e.dead && d < 150,
    use(u, e0, b, s) { const C = { ...D.shot, ...s }; let t = 0, k = 0, since = 9, tgt = e0, ang = angTo(u, e0);
      b.text(u.x, u.y - 64, '가이드 샷!', FIRE, 10); b.stats.dtShot = (b.stats.dtShot || 0) + 1; faceTo(u, ang);
      const W = u.wSwing = { t: 9, dur: 99, ang, k: 'matchlock' };
      b.telegraphFan(u.x, u.y - 18, ang, C.cone * 2, 200, C.aim, 'rgba(255,170,90,0.35)');
      u.action = { type: 'dtShot', step(dt) {
        t += dt; since += dt; u.moving = false;
        if (u.dead) { u.action = null; u.wSwing = null; return; }
        tgt = liveFoe(b, u, tgt) || tgt; if (tgt) { ang = Math.atan2(tgt.y - 18 - (u.y - 20), tgt.x - u.x); faceTo(u, ang); }
        W.ang = ang; W.t = since; u.wSwing = W; // 조준 방향·반동은 그리기가 읽음
        if (k < C.shots && t >= C.aim + k * C.gap) { k++; since = 0; W.t = 0; fire(b, u, C, ang, k); }
        if (k >= C.shots && t >= C.aim + (C.shots - 1) * C.gap + C.tail) { u.action = null; u.wSwing = null; u.dir = fixAngle(ang + Math.PI + rand(-0.8, 0.8)); }
      } };
    } };
  function fire(b, u, C, ang, n) { // 산탄 한 번: 탄마다 각도가 퍼지고(멀리 갈수록 벌어짐) 날아갈 수 있는 거리가 제각각
    const mx = u.x + Math.cos(ang) * C.muzzle, my = u.y + Math.sin(ang) * C.muzzle * 0.8, sh = { u, C, t: 0, cnt: new Map(), pel: [] };
    for (let j = 0; j < C.pellets; j++) sh.pel.push({ x: mx, y: my, a: ang + rand(-C.cone, C.cone), max: rand(C.rMin, C.rMax), go: 0, dead: false });
    S0(b).shots.push(sh); S0(b).fx.push({ k: 'flash', x: mx, y: my - 14, a: ang, t0: b.time, dur: 0.12 });
    playSfx('shot'); b.shake(0.8); b.puff(mx, my - 14, SMOKE); b.stats.dtVolley = (b.stats.dtVolley || 0) + 1;
  }
  function shotStep(b, sh, dt) {
    const u = sh.u, C = sh.C; sh.t += dt; if (u.dead) { sh.dead = true; return; }
    let alive = 0;
    for (const p of sh.pel) { if (p.dead) continue;
      const st = C.spd * dt, nx = p.x + Math.cos(p.a) * st, ny = p.y + Math.sin(p.a) * st, q = b.clampPos(nx, ny, 2);
      p.go += st;
      if (p.go >= p.max || Math.abs(q.x - nx) > 0.3 || Math.abs(q.y - ny) > 0.3 || b.blockAt(nx, ny - 4, 2)) { p.dead = true; b.sparks(p.x, p.y - 14, p.go >= p.max ? SMOKE : FIRE, 1, 40); continue; } // 사거리 끝(사라짐)·벽·장애물
      p.x = nx; p.y = ny;
      for (const o of b.foes(u)) { if (o.hidden || Math.hypot(o.x - p.x, (o.y - p.y) / 0.8) > C.hitR + o.pad) continue;
        p.dead = true; sh.cnt.set(o, (sh.cnt.get(o) || 0) + Math.max(C.minK, 1 - (1 - C.minK) * p.go / C.rMax)); b.sparks(o.x, o.y - 16, FIRE, 2, 110); break; }
      if (!p.dead) alive++; }
    if (!alive) { // 이 사격의 탄이 모두 끝남 → 맞은 탄 수만큼 한 번에 피해 (피해 숫자가 탄마다 뜨지 않게)
      for (const [o, w] of sh.cnt) if (!o.dead) { b.damage(u, o, u.st.atk * C.mult * w, { element: 'blunt', delivery: 'ranged', color: '#ffd8a0' }); b.stats.dtPellet = (b.stats.dtPellet || 0) + Math.round(w); }
      sh.dead = true; }
  }

  // ---------- 3. 스프링 (패시브) ----------
  SKILLS.dtSpring = { desc: '(패시브) 전투 중 시간이 지날수록 이동속도가 점점 빨라집니다(12초에 걸쳐 최대 +50%). 상대에게 공격을 받으면 이 효과가 처음부터 초기화됩니다(독 같은 지속 피해는 제외). 이동속도가 +20% 이상인 상태에서 피해를 받으면 1.1초 동안 공중 상태가 됩니다(이동은 그대로 가능, 공중에서는 근접 공격을 맞지 않음).',
    canUse: () => false, use() {} };
  const springK = u => D.spring.max * Math.min(1, (u.dtSp || 0) / D.spring.ramp); // 0 ~ 0.5
  function springStep(b, u, dt) {
    u.dtSp = Math.min(D.spring.ramp, (u.dtSp || 0) + dt); const m = 1 + springK(u);
    let bf = u.buff('dtSpring'); if (!bf) { bf = { type: 'dtSpring', name: '스프링', t: 1, nodispel: true, spdMul: m }; u.buffs.push(bf); }
    bf.t = 1; bf.spdMul = m;
  }
  function onHurt(u, src, b, dmg, o) {
    if (u.dead || (o && (o.dot || o.reflected))) return;
    const m = 1 + springK(u), C = D.spring;
    if (m >= C.air && !u.air) { u.air = { t: 0, dur: C.airDur, h: C.airH, ride: true }; b.text(u.x, u.y - 66, '튀어올라!', ICE, 10); b.ring(u.x, u.y, 4, 24, 0.25, ICE); b.stats.dtAir = (b.stats.dtAir || 0) + 1; }
    if ((u.dtSp || 0) > 0.5) b.stats.dtReset = (b.stats.dtReset || 0) + 1;
    u.dtSp = 0;
  }

  // ---------- 4. 피어싱 ----------
  SKILLS.dtPierce = { desc: '레이피어로 상대를 한 번 찌릅니다(앞으로 46px 나아가며 ATK×1.25, 방어 30% 무시). 맞히면 찌른 방향의 반대로 80px 물러난 뒤 무작위 방향으로 잠깐 움직이고, 4초 동안 이동속도가 +5% 오릅니다(스프링과 중첩). 맞히면 제한 시간 안에 쿨타임 없이 피어싱을 또 쓸 수 있고(최대 9회) 맞힐 때마다 이동속도 +5%가 쌓입니다. 제한 시간은 첫 적중 뒤 2.8초에서 시작해 적중할 때마다 0.25초씩 줄어듭니다(최소 0.9초).',
    canUse: (u, e, d) => e && !e.dead && !e.airborne && d < 100,
    use(u, e0, b, s) { const C = { ...D.pierce, ...s }, si = u.skills.findIndex(q => q.id === 'dtPierce'); let ph = 'lunge', t = 0, go = 0, hit = false, ang = angTo(u, e0), backGo = 0, rndA = 0, rndT = 0;
      const n0 = u.dtPc ? u.dtPc.n : 0; u.dtPc = null; faceTo(u, ang);
      u.wSwing = { t: 0, dur: 0.24, ang: Math.atan2(e0.y - 18 - (u.y - 20), e0.x - u.x), k: 'rapier' };
      b.text(u.x, u.y - 64, n0 ? `피어싱 ${n0 + 1}!` : '피어싱!', ICE, 10); b.stats.dtPierce = (b.stats.dtPierce || 0) + 1; b.sparks(u.x + Math.cos(ang) * 30, u.y - 18, ICE, 3, 120);
      u.action = { type: 'dtPierce', trail: '#bcd8ff', step(dt) {
        t += dt; u.moving = false;
        if (u.dead) { u.action = null; return; }
        if (ph === 'lunge') {
          if (go < C.lunge) { const st = Math.min(C.lunge - go, C.lunge / C.lungeT * dt); if (stepMove(b, u, ang, st)) go += st; else go = C.lunge; afterImg(b, u); }
          if (!hit) for (const o of b.foes(u)) { if (o.hidden || o.airborne || !stab(u, o, ang, 64, 17)) continue; hit = true;
            const n = n0 + 1;
            b.damage(u, o, u.st.atk * C.mult, { element: 'slash', delivery: 'melee', pierce: C.pierce, color: '#cfe6ff' }); b.sparks(o.x, o.y - 18, ICE, 6, 180); b.shock(o.x, o.y - 10, 4, 28, ICE, 0.25, 3);
            let bf = u.buff('dtPierceSpd'); const stack = Math.min(C.max, (bf ? bf.stack : 0) + 1); if (!bf) { bf = { type: 'dtPierceSpd', name: '피어싱 가속', t: C.spdT, stack: 0, spdMul: 1 }; u.buffs.push(bf); }
            bf.stack = stack; bf.spdMul = 1 + C.spd * stack; bf.t = C.spdT; b.stats.dtPierceHit = (b.stats.dtPierceHit || 0) + 1;
            if (n < C.max) { u.dtPc = { n, end: b.time + Math.max(C.winMin, C.win0 - C.winStep * (n - 1)) }; if (si >= 0) u.skillT[si] = 0; } }
          if (t >= C.lungeT + C.hold) { if (hit) { ph = 'back'; t = 0; backGo = 0; } else { ph = 'miss'; t = 0; } }
          return; }
        if (ph === 'back') {
          const ba = ang + Math.PI;
          if (backGo < C.back) { const st = Math.min(C.back - backGo, C.back / C.backT * dt); if (stepMove(b, u, ba, st)) backGo += st; else backGo = C.back; afterImg(b, u); u.moving = true; u.walk += dt * 40; }
          if (t >= C.backT + 0.02) { ph = 'rnd'; t = 0; rndA = openAngle(b, u, u.speed * C.rndMul * C.rnd, ba); rndT = 0; }
          return; }
        if (ph === 'rnd') {
          const st = u.speed * C.rndMul * dt; if (stepMove(b, u, rndA, st)) { u.moving = true; u.walk += dt * Math.min(u.speed, 160) * 0.15; } u.dir = fixAngle(rndA);
          if (t >= C.rnd) { u.action = null; u.wSwing = null; u.dir = fixAngle(rndA); }
          return; }
        if (t >= C.miss) { u.action = null; u.wSwing = null; u.dir = fixAngle(ang + Math.PI + rand(-0.8, 0.8)); }
      } };
    } };

  // ---------- 스테이지 훅 (모든 스테이지): 스프링·피어싱 제한 시간·산탄 진행 ----------
  STAGE_HOOKS.push({
    match: () => false,
    step(b, dt) {
      if (b.over || held(b)) return;
      for (const u of b.u) { if (!isD(u) || u.dead) continue;
        springStep(b, u, dt);
        if (u.dtPc && b.time >= u.dtPc.end && !(u.action && u.action.type === 'dtPierce')) { const si = u.skills.findIndex(q => q.id === 'dtPierce'); u.dtPc = null; if (si >= 0) u.skillT[si] = u.skills[si].cd; b.stats.dtWinEnd = (b.stats.dtWinEnd || 0) + 1; } } // 제한 시간 끝: 이제부터 쿨타임
      if (!b.dartagnan) return; const L = b.dartagnan;
      for (const sh of L.shots) if (!sh.dead) shotStep(b, sh, dt);
      L.shots = L.shots.filter(sh => !sh.dead); L.fx = L.fx.filter(f => b.time - f.t0 < f.dur);
    },
    drawOver(ctx, b) {
      const L = b.dartagnan; if (!L) return; const V = b._v3d, T = b.time;
      const flat = (x, y, fn) => { if (V) V.stand({ x, y, w: 40, h: 40, draw: c => fn(c) }); else fn(ctx); };
      for (const sh of L.shots) for (const p of sh.pel) { if (p.dead) continue; const px = p.x, py = p.y - 14;
        flat(p.x, p.y, c => { c.save(); c.strokeStyle = 'rgba(255,200,120,0.55)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(px - Math.cos(p.a) * 9, py - Math.sin(p.a) * 7); c.lineTo(px, py); c.stroke();
          c.fillStyle = '#fff2c0'; c.fillRect(Math.round(px) - 1, Math.round(py) - 1, 3, 3); c.fillStyle = FIRE; c.fillRect(Math.round(px), Math.round(py), 1, 1); c.restore(); }); }
      for (const f of L.fx) if (f.k === 'flash') { const q = (T - f.t0) / f.dur; if (q < 0 || q >= 1) continue;
        flat(f.x, f.y + 14, c => { c.save(); c.globalAlpha = 1 - q; c.translate(f.x, f.y); c.rotate(f.a); c.fillStyle = '#ffe9a8'; c.fillRect(0, -3, 16 * (1 - q * 0.4), 6); c.fillStyle = '#ffffff'; c.fillRect(0, -1, 10, 2); c.fillStyle = FIRE; c.fillRect(8, -5, 10, 2); c.fillRect(8, 3, 10, 2); c.restore(); }); }
    },
  });

  CHARACTERS.push({
    id: ID, name: '달타냥', fullName: '달타냥', gender: 'female', color: COL, weapon: 'rapier',
    stats: { hp: 880, atk: 30, spd: 250, range: 52, atkRate: 1.0, def: 14, crit: 0.1, critMult: 1.8 },
    attack: { element: 'slash', delivery: 'melee' },
    resist: {},
    skills: [
      { id: 'dtQuick', name: '쾌검', cd: 12 },
      { id: 'dtShot', name: '가이드 샷', cd: 14 },
      { id: 'dtSpring', name: '스프링', cd: 0, passive: true },
      { id: 'dtPierce', name: '피어싱', cd: 9 },
    ],
    passiveDesc: '레이피어로 찌르는 근접 캐릭터. 스프링: 시간이 지날수록 빨라지고, 공격을 받으면 처음부터 다시 빨라집니다.',
    sprite: { src: IMG + 'front.png', back: IMG + 'back.png', scale: 0.33, foot: 1, faces: { front: 'left', back: 'left' } }, // 원본 98x178 / 94x178 → 약 58px
    portrait: IMG + 'portrait.png',
    onHurt,
    drawUnder(ctx, u, b) { const k = springK(u) / D.spring.max; if (k < 0.15 || u.dead) return; // 스프링: 빨라질수록 발밑 용수철이 커짐
      ctx.save(); const m = ctx.getTransform(); if (m.a < 0) ctx.scale(-1, 1); const h = 3 + k * 5, bob = Math.round(Math.sin(b.time * 14) * k * 1.5);
      for (let i = 0; i < 4; i++) { const y = Math.round(-(i + 1) * h / 4) + bob; ctx.fillStyle = i % 2 ? '#8aa0b8' : '#d8e2ec'; ctx.fillRect(-5 + (i % 2) * 1, y, 9, 1); }
      ctx.restore(); },
    lines: {
      skill: { '쾌검': ['받아라!', '한 번, 두 번, 세 번!'], '가이드 샷': ['조준 완료!', '한 발도 안 놓쳐!'], '피어싱': ['찔렀다!', '거기!'] },
      event: {
        battleStart: ['모두를 위해, 한 명을 위해!', '총사 달타냥, 간다!'],
        lowHp: ['아직 끝나지 않았어!'], stunned: ['으윽…!'],
        win: ['총사의 승리야!', '깔끔했지?'], lose: ['내 검이… 닿지 않았어…'],
      },
    },
  });
})();

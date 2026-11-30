/**
 * 슬래셔 — 붉은 머리·검붉은 갑옷, 붉은 불꽃이 이는 거대한 검붉은 낫을 쓰는 근접 캐릭터 (낫 평타)
 *  1. 광속돌진 : 누운 자세로 팽이처럼 돌며(메탈 팽이 스테이지와 같은 4프레임 순환) 상대 쪽으로 일정 거리 돌진(비추적).
 *                맞은 상대는 띄워지고, 착지할 때까지 이동할 수 없음
 *                맞히면 연속베기 쿨타임 초기화 + 다음 공격은 반드시 연속베기 (u.slNext: 그동안 평타·다른 스킬 안 씀)
 *  2. 연속베기 : (공중의 상대도 맞음) 제자리에서 크게 돌며 주변 전방위를 4번 벰 (그동안 제자리). 마지막 베기에 맞으면 출혈(상태이상 slBleed, js/status.js)
 *                출혈 = 일정 텀마다 '움직인 거리에 비례한' 피해. 가만히 있으면 피해 없음
 *  3. 전륜난격 : 일정 시간 상대를 관통(몸 충돌 없음)하고, 몸 둘레에 칼날을 띄워 매우 빠르게 난도질. 닿은 상대는 빠르게 피해 + 그 자리에서 움찔
 *  4. 회전참격 : 상대가 있던 자리로 커다란 칼날을 던짐 → 그 자리에서 잠시 크게 회전 → 처음 날아가던 방향으로 계속 날아감
 *  5. 풍화륜격 : 칼날 바퀴를 굴림. 벽·건물에 부딪히면 튕기고 그 벽에 가시가 박힘(가시에 닿은 상대도 피해). 부딪힌 상대에게 피해
 *  난수는 전부 Math.random/rand (전투 중 시드 난수). 그리기 코드는 난수·전투 값을 바꾸지 않음 (b.time 기반)
 *  그림: 몸 assets/slasher/front·back·portrait.png (원본 '슬래셔 앞뒤.png'에서 잘라냄), 칼날 assets/slasher/blade.png (tools/gen_slasher_sprites.py 가 코드로 그린 도트)
 */
(() => {
  const TAU = Math.PI * 2, ID = 'slasher', COL = '#c8202a', RED = '#ff3a3a', RED2 = '#ff8a7a', DARK = '#4a1418';
  const IMG = 'assets/slasher/';
  const angTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const isS = u => !!(u && u.def && u.def.id === ID);
  const held = b => !!(window.BSB_HELD && window.BSB_HELD(b)); // 야구장: 공을 치기 전엔 던진 칼날·바퀴 정지
  const canLaunch = t => t && !t.dead && !t.airborne && !t.climb && !t.inTrain && !t.status('pin');
  const S0 = b => b.slasher || (b.slasher = { throws: [], wheels: [], spikes: [], fx: [] });
  const D = {
    dash: { len: 190, spd: 640, mult: 1.0, fly: 0.95, h: 46 },
    spin: { at: [0.12, 0.4, 0.68, 0.98], end: 1.2, r: 64, mult: 0.42, finMult: 0.6, bleed: 4, perPx: 0.0035 },
    storm: { dur: 3.2, tick: 0.1, r: 40, mult: 0.12, flinch: 0.14 },
    thr: { out: 520, spin: 1.1, tick: 0.18, r: 36, mult: 0.6, spinMult: 0.28, go: 560, goMax: 420 },
    wheel: { spd: 360, life: 4.5, bounce: 5, r: 14, mult: 0.7, gap: 0.45, spike: 6, spikeR: 16, spikeMult: 0.4, spikeGap: 0.7, spikeMax: 10 },
  };

  // ---------- 그림 ----------
  const BLADE_DEF = { id: ID + '@blade', name: '낫 칼날', color: COL, sprite: { src: IMG + 'blade.png', scale: 1, foot: 0 } };
  function drawBlade(ctx, x, y, rot, k, alpha) { // 칼날 PNG (48x48), 그림 중심을 축으로 회전
    const s = Sprites.get(BLADE_DEF); if (!s || !s.img) return; ctx.save(); ctx.globalAlpha *= alpha ?? 1; ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(rot); const w = s.fw * (k || 1), h = s.fh * (k || 1); ctx.drawImage(s.img, 0, 0, s.fw, s.fh, -w / 2, -h / 2, w, h); ctx.restore();
  }
  function drawWheel(ctx, x, y, rot, alpha) { // 칼날 바퀴: 칼날 3개를 바퀴살처럼 + 가운데 자루 고리와 붉은 보석
    ctx.save(); ctx.globalAlpha *= alpha ?? 1;
    for (let i = 0; i < 3; i++) { const a = rot + i * TAU / 3; drawBlade(ctx, x + Math.cos(a) * 8, y + Math.sin(a) * 8, a + 0.6, 0.42); }
    ctx.fillStyle = '#14080c'; ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), 5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5a4a50'; ctx.beginPath(); ctx.arc(Math.round(x), Math.round(y), 3.5, 0, TAU); ctx.fill();
    ctx.fillStyle = RED; ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2); ctx.restore();
  }
  function drawSpikes(ctx, P, T) { // 벽에 박힌 가시: 벽 쪽(밑변) → 경기장 안쪽(nx, ny)으로 뾰족
    const life = 1 - P.t / P.dur, a = Math.min(1, P.t / 0.12, life * 4); if (a <= 0) return;
    ctx.save(); ctx.globalAlpha = a; const px = -P.ny, py = P.nx;
    for (let i = 0; i < 5; i++) { const o = (i - 2) * 5, L = (i % 2 ? 9 : 13) * Math.min(1, P.t / 0.1), bx = P.x + px * o, by = P.y + py * o;
      ctx.fillStyle = '#2a0a10'; ctx.beginPath(); ctx.moveTo(bx + px * 3, by + py * 3); ctx.lineTo(bx - px * 3, by - py * 3); ctx.lineTo(bx + P.nx * L, by + P.ny * L); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#b01c24'; ctx.beginPath(); ctx.moveTo(bx + px * 1.5, by + py * 1.5); ctx.lineTo(bx, by); ctx.lineTo(bx + P.nx * (L - 1), by + P.ny * (L - 1)); ctx.closePath(); ctx.fill(); }
    ctx.globalAlpha = a * (0.35 + 0.2 * Math.sin(T * 9 + P.x)); ctx.fillStyle = RED; ctx.beginPath(); ctx.ellipse(P.x, P.y, 9, 4, 0, 0, TAU); ctx.fill(); ctx.restore();
  }
  function drawSlashRing(ctx, f, T) { // 연속베기 한 번: 몸 둘레를 한 바퀴 휘감는 붉은 호 (바닥 원근 0.55)
    if (f.fin) return drawBigSlash(ctx, f, T);
    const p = Math.min(1, (T - f.t0) / f.dur); if (p < 0 || p >= 1) return;
    const sweep = TAU * Math.min(1, p * 1.6), fade = p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4, R = f.r * (0.8 + 0.2 * p);
    ctx.save(); ctx.translate(f.x, f.y - 14); ctx.scale(1, 0.55);
    for (let k = 0; k < 3; k++) { ctx.globalAlpha = fade * [0.25, 0.55, 0.95][k]; ctx.strokeStyle = [DARK, RED, RED2][k]; ctx.lineWidth = [9, 5, 2][k];
      ctx.beginPath(); ctx.arc(0, 0, R - k * 2, f.a0, f.a0 + sweep * f.dir, f.dir < 0); ctx.stroke(); }
    ctx.restore();
  }
  // 연속베기 마지막(4타): 크게 베어지는 연출 — 판정 반경(64)보다 크게 퍼지는 두꺼운 초승달 호 2겹 + 몸을 가로지르는 X자 큰 베기 자국 + 순간 섬광 (그림 전용, 판정은 그대로)
  function drawBigSlash(ctx, f, T) {
    const p = Math.min(1, (T - f.t0) / f.dur); if (p < 0 || p >= 1) return;
    const cx = f.x, cy = f.y - 16, fade = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45;
    ctx.save();
    if (p < 0.3) { const k = 1 - p / 0.3, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 70); g.addColorStop(0, `rgba(255,240,235,${0.8 * k})`); g.addColorStop(0.35, `rgba(255,60,60,${0.45 * k})`); g.addColorStop(1, 'rgba(255,0,0,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 70, 0, TAU); ctx.fill(); } // 섬광
    for (let w = 0; w < 2; w++) { // 큰 호 2겹 (바깥 것은 조금 늦게, 더 크게)
      const q = Math.max(0, Math.min(1, (p - w * 0.08) / 0.5)), sweep = TAU * 1.1 * (1 - (1 - q) ** 3), R = f.r * (1.15 + 0.35 * w) * (0.85 + 0.25 * q);
      if (q <= 0) continue; ctx.save(); ctx.translate(cx, cy + 2); ctx.scale(1, 0.55);
      const a0 = f.a0 + w * 1.7, a1 = a0 + sweep * f.dir;
      for (let k = 0; k < 4; k++) { ctx.globalAlpha = fade * [0.3, 0.6, 0.9, 1][k] * (w ? 0.75 : 1); ctx.strokeStyle = [DARK, '#c0101e', RED, '#ffffff'][k]; ctx.lineWidth = [22, 15, 8, 3][k] * (w ? 0.7 : 1);
        ctx.beginPath(); ctx.arc(0, 0, R - k * 2, Math.min(a0, a1), Math.max(a0, a1)); ctx.stroke(); }
      ctx.restore(); }
    for (let i = 0; i < 2; i++) { // X자 큰 베기 자국: 한쪽 끝에서 반대쪽으로 그어짐 → 굵어졌다 가늘어지며 사라짐
      const q = Math.max(0, Math.min(1, (p - 0.1 - i * 0.07) / 0.22)); if (q <= 0) continue;
      const ang = (i ? -0.6 : 0.6) + f.a0 * 0.1, L = 150, ux = Math.cos(ang), uy = Math.sin(ang) * 0.75, x0 = cx - ux * L / 2, y0 = cy - uy * L / 2, x1 = x0 + ux * L * q, y1 = y0 + uy * L * q;
      const th = (p < 0.45 ? 1 : Math.max(0, 1 - (p - 0.45) / 0.4));
      for (let k = 0; k < 3; k++) { ctx.globalAlpha = fade * [0.35, 0.75, 1][k]; ctx.strokeStyle = [RED, '#ff6a6a', '#ffffff'][k]; ctx.lineWidth = [12, 6, 2][k] * th + 0.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke(); } }
    ctx.restore();
  }
  // 전륜난격: 칼날 6개가 몸 둘레 구(반지름 36)의 서로 기운 궤도 3개를 따라 돎 (궤도마다 칼날 2개, 구 전체도 세로축으로 천천히 돎)
  //  part 'back' = 몸 뒤(깊이 < 0) 칼날만 — 캐릭터 drawUnder 로 몸보다 먼저, 'front' = 몸 앞 칼날 + 꼬리 (drawOver)
  const ORB = [{ tilt: 0.35, ph: 0, spd: 9 }, { tilt: 1.25, ph: 2.1, spd: -10 }, { tilt: 2.3, ph: 4.2, spd: 11 }];
  function orbPt(o, th, phi, R) { const c = Math.cos(th) * R, s0 = Math.sin(th) * R, y = -s0 * Math.sin(o.tilt), z = s0 * Math.cos(o.tilt); return { x: c * Math.cos(phi) + z * Math.sin(phi), y, z: -c * Math.sin(phi) + z * Math.cos(phi) }; }
  function drawStorm(ctx, u, T, part, cx, cy) {
    const S = u.slStorm; if (!S) return; const k = Math.min(1, (D.storm.dur - S.t) / 0.2, S.t / 0.2), R = 36 * (0.6 + 0.4 * k), front = part !== 'back';
    if (front) { ctx.save(); const g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, R + 4); g.addColorStop(0, 'rgba(255,40,40,0)'); g.addColorStop(0.8, `rgba(255,40,40,${0.1 * k})`); g.addColorStop(1, 'rgba(255,40,40,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, TAU); ctx.fill(); ctx.restore(); } // 구 테두리 붉은 기운
    ORB.forEach((o, oi) => { const phi = T * 1.6 + o.ph;
      for (let j = 0; j < 2; j++) { const th = T * o.spd + j * Math.PI + oi;
        const P = orbPt(o, th, phi, R); if ((P.z >= 0) !== front) continue;
        const dk = 0.5 + 0.5 * P.z / R; // 깊이 0(뒤)~1(앞)
        ctx.save(); ctx.lineCap = 'round'; // 꼬리: 궤도를 따라 지나온 자리
        for (let t = 1; t <= 5; t++) { const A = orbPt(o, th - Math.sign(o.spd) * t * 0.14, phi, R), B = orbPt(o, th - Math.sign(o.spd) * (t - 1) * 0.14, phi, R); ctx.globalAlpha = k * (0.5 - t * 0.09) * (0.45 + 0.55 * dk); ctx.strokeStyle = t < 2 ? RED2 : RED; ctx.lineWidth = 3 - t * 0.4; ctx.beginPath(); ctx.moveTo(cx + B.x, cy + B.y); ctx.lineTo(cx + A.x, cy + A.y); ctx.stroke(); }
        ctx.restore();
        drawBlade(ctx, cx + P.x, cy + P.y, T * 30 + oi * 2 + j, 0.24 + 0.1 * dk, k * (0.55 + 0.45 * dk)); } });
  }

  // ---------- 1. 광속돌진 ----------
  SKILLS.slDash = { desc: '누운 자세로 팽이처럼 빠르게 회전하며 상대 쪽으로 일정 거리(190) 돌진합니다(비추적, 거리와 상관없이 같은 거리). 맞은 상대는 ATK×1.0 피해를 받고 공중으로 띄워지며, 착지할 때까지(약 1초) 이동할 수 없습니다. 맞히면 연속베기 쿨타임이 초기화되고, 다음 공격은 반드시 연속베기입니다(그 전까지 평타·다른 스킬 안 씀).',
    canUse: (u, e, d) => !u.slNext && e && !e.dead && !e.airborne && d > 40 && d < 230,
    use(u, e0, b, s) { const C = { ...D.dash, ...s }, ang = angTo(u, e0); let go = 0; const hit = new Set();
      u.facing = Math.cos(ang) >= 0 ? 1 : -1; u.slSpin = 0; u.slLie = u.facing; b.ring(u.x, u.y, 4, 26, 0.25, RED); b.text(u.x, u.y - 64, '광속돌진!', RED2, 10);
      u.action = { type: 'slDash', trail: '#ff6a6a', step(dt) {
        u.slSpin += dt * 16; u.slLie = Math.cos(ang) >= 0 ? 1 : -1;
        const st = C.spd * dt, px = u.x + Math.cos(ang) * st, py = u.y + Math.sin(ang) * st, q = b.clampPos(px, py, u.pad, u);
        const blocked = Math.abs(q.x - px) > 0.3 || Math.abs(q.y - py) > 0.3 || b.blockAt(px, py - 4, 9 + u.pad);
        if (!blocked) { u.x = px; u.y = py; go += st; }
        for (const o of b.foes(u)) { if (hit.has(o) || o.hidden || o.airborne || dist(u, o) > 15 * (u.size + o.size) + 8) continue; hit.add(o);
          b.damage(u, o, u.st.atk * C.mult, { element: 'slash', delivery: 'melee', color: '#ffb0b0' }); b.sparks(o.x, o.y - 18, RED, 8, 180); b.shock(o.x, o.y - 10, 4, 30, RED, 0.3, 3);
          if (!o.dead && canLaunch(o)) { o.action = null; o.push = null; o.air = { t: 0, dur: C.fly, h: C.h, tumble: true, noLand: true, slLift: true, fling: { x0: o.x, y0: o.y, x1: o.x, y1: o.y } }; b.text(o.x, o.y - 76, '띄움!', '#ffd0c0', 10); b.stats.slLaunch = (b.stats.slLaunch || 0) + 1; }
          const si = u.skills.findIndex(q => q.id === 'slSpin'); if (si >= 0) { u.skillT[si] = 0; u.slNext = true; u.atkT = Math.max(u.atkT, 0.02); u.bumpT = Math.max(u.bumpT || 0, 0.02); } } // 맞히면 연속베기 쿨타임 초기화 + 다음 공격은 연속베기
        if (blocked || go >= C.len) { u.action = null; u.slSpin = null; u.slLie = 0; u.dir = fixAngle(ang); b.dust(u.x, u.y); b.stats.slDash = (b.stats.slDash || 0) + 1; }
      } };
    } };

  // ---------- 2. 연속베기 ----------
  SKILLS.slSpin = { desc: '그 자리에 멈춰 크게 회전하며 주변 전방위(반경 64)를 4번 벱니다(1~3타 ATK×0.42, 4타 ATK×0.6, 공중에 뜬 상대도 맞음). 마지막 베기에 맞은 상대는 4초 동안 출혈 — 0.25초마다 그동안 움직인 거리에 비례한 피해(1px당 ATK×0.0035)를 받습니다. 가만히 있으면 출혈 피해는 없습니다.',
    canUse: (u, e, d, b) => e && !e.dead && (d < 72 || (u.slNext && b.foes(u).some(o => !o.hidden && Math.hypot(o.x - u.x, (o.y - u.y) / 0.8) < D.spin.r + o.pad))), // 광속돌진 뒤: 띄운 상대가 베기 범위에 있으면 바로
    use(u, e0, b, s) { const C = { ...D.spin, ...s }; let t = 0, i = 0; const dir = u.facing || 1;
      u.slSpin = 0; u.slLie = 0; u.slNext = false;
      u.action = { type: 'slSpin', step(dt) {
        t += dt; u.moving = false; u.slSpin += dt * 13;
        while (i < C.at.length && t >= C.at[i]) { const fin = i === C.at.length - 1; i++;
          S0(b).fx.push({ k: 'ring', x: u.x, y: u.y, r: C.r, t0: b.time, dur: fin ? 0.5 : 0.26, a0: rand(0, TAU), dir: i % 2 ? dir : -dir, fin });
          if (fin) { b.shock(u.x, u.y, 6, C.r, RED, 0.3, 3); b.shake(1.5); }
          for (const o of b.foes(u)) { if (o.hidden || Math.hypot(o.x - u.x, (o.y - u.y) / 0.8) > C.r + o.pad) continue;
            b.damage(u, o, u.st.atk * (fin ? C.finMult : C.mult), { element: 'slash', delivery: 'melee', airHit: true, noCrit: !fin, color: '#ffb0b0' }); b.sparks(o.x, o.y - 18, RED, 4, 160);
            if (fin && !o.dead) { const st = b.applyStatus(o, 'slBleed', C.bleed, u); if (st) { st.power = u.st.atk * C.perPx; b.stats.slBleed = (b.stats.slBleed || 0) + 1; } } } }
        if (t >= C.end) { u.action = null; u.slSpin = null; b.stats.slSpin = (b.stats.slSpin || 0) + 1; }
      } };
    } };

  // ---------- 3. 전륜난격 ----------
  SKILLS.slStorm = { desc: '3.2초 동안 상대를 관통(몸 충돌 없음)하는 상태가 되고, 몸 둘레(반경 40)에 칼날을 띄워 매우 빠르게 난도질합니다. 닿은 상대는 0.1초마다 ATK×0.12 피해를 받고 그 자리에서 움찔(이동·행동 잠깐 멈춤)합니다.',
    canUse: (u, e, d) => !u.slNext && e && !e.dead && !u.slStorm && d < 140,
    use(u, e0, b, s) { const C = { ...D.storm, ...s }; u.slStorm = { t: C.dur, tick: 0, C, n: 0 };
      u.buffs.push({ type: 'slStorm', name: '전륜난격', t: C.dur }); b.ring(u.x, u.y - 16, 4, C.r, 0.3, RED); b.text(u.x, u.y - 64, '전륜난격!', RED2, 10); b.stats.slStorm = (b.stats.slStorm || 0) + 1; } };
  function stormStep(b, u, dt) {
    const S = u.slStorm, C = S.C; S.t -= dt; if (S.t <= 0 || u.dead) { u.slStorm = null; return; }
    S.tick -= dt; if (S.tick > 0) return; S.tick += C.tick; S.n++;
    for (const o of b.foes(u)) { if (o.hidden || o.airborne || Math.hypot(o.x - u.x, (o.y - u.y) / 0.8) > C.r + o.pad) continue;
      b.damage(u, o, u.st.atk * C.mult, { element: 'slash', delivery: 'melee', noCrit: true, color: '#ffc0c0' });
      if (!o.dead) { b.applyStatus(o, 'flinch', C.flinch, u, { quiet: true }); o.kx += S.n % 2 ? 2.5 : -2.5; }
      if (S.n % 2) b.sparks(o.x, o.y - 18, RED, 2, 140); b.stats.slStormHit = (b.stats.slStormHit || 0) + 1; }
  }
  // 관통: 전륜난격·광속돌진 중에는 상대와 몸 충돌(밀기·튕김) 없음 (아군끼리는 그대로)
  const phase = u => isS(u) && !u.dead && (u.slStorm || (u.action && u.action.type === 'slDash'));
  const oCol = Battle.prototype.collide; Battle.prototype.collide = function (a, c) { if (a.team !== c.team && (phase(a) || phase(c))) return; return oCol.call(this, a, c); };

  // ---------- 4. 회전참격 ----------
  SKILLS.slThrow = { desc: '상대가 있던 자리로 커다란 칼날을 던집니다(지나가며 ATK×0.6, 대상별 1회). 칼날은 그 자리에서 1.1초 동안 크게 회전하며 0.18초마다 ATK×0.28 피해를 준 뒤, 처음 날아가던 방향으로 다시 날아갑니다(ATK×0.6, 대상별 1회, 벽에 닿으면 사라짐).',
    canUse: (u, e, d) => !u.slNext && e && !e.dead && d > 60 && d < 320,
    use(u, e0, b, s) { const C = { ...D.thr, ...s }, ang = angTo(u, e0);
      S0(b).throws.push({ u, C, x: u.x + Math.cos(ang) * 12, y: u.y + Math.sin(ang) * 8, tx: e0.x, ty: e0.y, ang, ph: 'out', t: 0, tick: 0, go: 0, rot: 0, hit: new Set() });
      b.text(u.x, u.y - 64, '회전참격!', RED2, 10); b.stats.slThrow = (b.stats.slThrow || 0) + 1; } };
  function throwStep(b, T, dt) {
    const C = T.C, u = T.u; T.t += dt; T.rot += dt * (T.ph === 'spin' ? 26 : 18);
    if (u.dead) { T.dead = true; return; }
    const hitFoes = (r, mult, once) => { for (const o of b.foes(u)) { if (o.hidden || o.airborne || Math.hypot(o.x - T.x, (o.y - T.y) / 0.8) > r + o.pad) continue; if (once) { if (T.hit.has(o)) continue; T.hit.add(o); }
      b.damage(u, o, u.st.atk * mult, { element: 'slash', delivery: 'ranged', noCrit: !once, color: '#ffb0b0' }); b.sparks(o.x, o.y - 18, RED, 4, 160); } };
    if (T.ph === 'out') { const dx = T.tx - T.x, dy = T.ty - T.y, d = Math.hypot(dx, dy), st = C.out * dt;
      if (d <= st) { T.x = T.tx; T.y = T.ty; T.ph = 'spin'; T.t = 0; b.ring(T.x, T.y, 4, C.r, 0.3, RED); } else { T.x += dx / d * st; T.y += dy / d * st; }
      hitFoes(18, C.mult, true); return; }
    if (T.ph === 'spin') { T.tick -= dt; if (T.tick <= 0) { T.tick += C.tick; hitFoes(C.r, C.spinMult, false); }
      if (T.t >= C.spin) { T.ph = 'go'; T.t = 0; T.hit = new Set(); } return; }
    const st = C.go * dt, px = T.x + Math.cos(T.ang) * st, py = T.y + Math.sin(T.ang) * st, q = b.clampPos(px, py, 6);
    if (Math.abs(q.x - px) > 0.3 || Math.abs(q.y - py) > 0.3 || b.blockAt(px, py, 6) || (T.go += st) > C.goMax) { T.dead = true; b.sparks(T.x, T.y - 16, RED, 10, 200); return; }
    T.x = px; T.y = py; hitFoes(18, C.mult, true);
  }

  // ---------- 5. 풍화륜격 ----------
  SKILLS.slWheel = { desc: '칼날 바퀴를 상대 쪽으로 굴립니다(4.5초). 바퀴는 벽·건물에 부딪히면 튕기고(최대 5번) 부딪힌 벽에 가시가 박힙니다(6초, 닿은 상대 0.7초마다 ATK×0.4). 바퀴에 부딪힌 상대는 ATK×0.7 피해(대상별 0.45초 간격)를 받고 살짝 밀립니다.',
    canUse: (u, e, d) => !u.slNext && e && !e.dead && d > 50 && d < 300,
    use(u, e0, b, s) { const C = { ...D.wheel, ...s }, ang = angTo(u, e0) + rand(-0.15, 0.15);
      const p = b.clampPos(u.x + Math.cos(ang) * 14, u.y + Math.sin(ang) * 10, C.r);
      S0(b).wheels.push({ u, C, x: p.x, y: p.y, vx: Math.cos(ang) * C.spd, vy: Math.sin(ang) * C.spd, t: 0, rot: 0, n: 0, hitT: new Map() });
      b.text(u.x, u.y - 64, '풍화륜격!', RED2, 10); b.dust(p.x, p.y); b.stats.slWheel = (b.stats.slWheel || 0) + 1; } };
  function addSpike(b, W, x, y, nx, ny) {
    const L = S0(b).spikes, own = L.filter(P => P.u === W.u && !P.dead); if (own.length >= W.C.spikeMax) own[0].dead = true;
    L.push({ u: W.u, C: W.C, x, y, nx, ny, t: 0, dur: W.C.spike, hitT: new Map() }); b.sparks(x, y - 4, RED, 6, 150); b.stats.slSpike = (b.stats.slSpike || 0) + 1;
  }
  // 바퀴의 벽 판정: 바퀴 가장자리가 실제 벽선(경기장 칸 b.play 테두리 / 원형 경기장 둘레)에 닿을 때 튕김. hits = 닿은 벽마다 벽선 위 점(px, py)과 안쪽 방향(nx, ny)
  function wheelWall(b, x, y, R) {
    const P = b.play || AR, hits = [];
    const x1 = clamp(x, P.x + R * 0.8, P.x + P.w - R * 0.8); if (x1 !== x) hits.push({ ax: 'x', px: x1 > x ? P.x : P.x + P.w, py: null, nx: x1 > x ? 1 : -1, ny: 0 });
    const y1 = clamp(y, P.y + 4, P.y + P.h - 3); if (y1 !== y) hits.push({ ax: 'y', px: null, py: y1 > y ? P.y : P.y + P.h, nx: 0, ny: y1 > y ? 1 : -1 });
    x = x1; y = y1;
    const C = b.stage && b.stage.circle;
    if (C) { const Rc = b.circleR(), dx = x - C.cx, dy = y - C.cy, d = Math.hypot(dx, dy) || 1; if (d > Rc - R) { x = C.cx + dx / d * (Rc - R); y = C.cy + dy / d * (Rc - R); hits.push({ ax: 'c', px: C.cx + dx / d * Rc, py: C.cy + dy / d * Rc, nx: -dx / d, ny: -dy / d }); } }
    for (const h of HK('clamp')) { const p = h.clamp(b, x, y, R * 0.5), dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy); if (d > 0.01) { hits.push({ ax: 'h', px: x, py: y, nx: dx / d, ny: dy / d }); x = p.x; y = p.y; } } // 야구장·다이빙 계단 등 스테이지 경계
    for (const H of hits) { if (H.px == null) H.px = x; if (H.py == null) H.py = y; }
    return { x, y, hits };
  }
  function wheelStep(b, W, dt) { // 빠른 바퀴 터널링 방지: 4px 단위로 쪼개 진행
    const n = Math.max(1, Math.ceil(Math.hypot(W.vx, W.vy) * dt / 4)); for (let i = 0; i < n && !W.dead; i++) wheelSub(b, W, dt / n);
  }
  function wheelSub(b, W, dt) {
    const C = W.C, u = W.u, R = C.r; W.t += dt; W.rot += dt * (W.vx >= 0 ? 1 : -1) * 16;
    if (u.dead || W.t > C.life) { W.dead = true; b.sparks(W.x, W.y - R, RED, 8, 160); return; }
    let nx = W.x + W.vx * dt, ny = W.y + W.vy * dt, bounced = false;
    const q = wheelWall(b, nx, ny, R);
    for (const H of q.hits) { bounced = true;
      if (H.ax === 'x') W.vx = -W.vx; else if (H.ax === 'y') W.vy = -W.vy; else { const vn = W.vx * H.nx + W.vy * H.ny; if (vn < 0) { W.vx -= 2 * vn * H.nx; W.vy -= 2 * vn * H.ny; } }
      addSpike(b, W, H.px ?? q.x, H.py ?? q.y, H.nx, H.ny); }
    nx = q.x; ny = q.y;
    if (!bounced && b.blockAt(nx, ny, R * 0.7)) { // 건물·장애물
      if (!b.blockAt(W.x, ny, R * 0.7)) { W.vx = -W.vx; addSpike(b, W, W.x + Math.sign(-W.vx) * R * 0.7, W.y, Math.sign(W.vx), 0); }
      else if (!b.blockAt(nx, W.y, R * 0.7)) { W.vy = -W.vy; addSpike(b, W, W.x, W.y + Math.sign(-W.vy) * R * 0.5, 0, Math.sign(W.vy)); }
      else { W.vx = -W.vx; W.vy = -W.vy; addSpike(b, W, W.x, W.y, Math.sign(W.vx) || 1, 0); }
      bounced = true; nx = W.x; ny = W.y;
    }
    W.x = nx; W.y = ny;
    if (bounced) { W.n++; b.shock(W.x, W.y, 3, 20, RED, 0.25, 2); if (W.n > C.bounce) { W.dead = true; b.sparks(W.x, W.y - R, RED, 10, 180); return; } }
    for (const o of b.foes(u)) { if (o.hidden || o.airborne || (W.hitT.get(o) || 0) > W.t || Math.hypot(o.x - W.x, (o.y - W.y) / 0.8) > R + 15 * o.size) continue;
      W.hitT.set(o, W.t + C.gap); b.damage(u, o, u.st.atk * C.mult, { element: 'slash', delivery: 'ranged', color: '#ffb0b0' }); b.sparks(o.x, o.y - 16, RED, 6, 170);
      if (!o.dead) b.knockback(o, Math.atan2(W.vy, W.vx), 160, 0.18); }
    if (b.balls && b.balls.length) b.pushBalls(W.x, W.y, R + 4, 120); // 축구장: 공을 참
  }
  function spikeStep(b, P, dt) {
    P.t += dt; if (P.t >= P.dur || P.u.dead) { P.dead = true; return; }
    for (const o of b.foes(P.u)) { if (o.hidden || o.airborne || (P.hitT.get(o) || 0) > P.t || Math.hypot(o.x - P.x, (o.y - P.y) / 0.8) > P.C.spikeR + o.pad) continue;
      P.hitT.set(o, P.t + P.C.spikeGap); b.damage(P.u, o, P.u.st.atk * P.C.spikeMult, { element: 'slash', delivery: 'ranged', pierce: 0.3, noCrit: true, color: '#ffb0b0' }); b.sparks(o.x, o.y - 10, RED, 4, 120); }
  }

  // ---------- 스테이지 훅 (모든 스테이지): 던진 칼날·바퀴·가시·전륜난격 진행 ----------
  STAGE_HOOKS.push({
    match: () => false,
    step(b, dt) {
      for (const u of b.u) if (isS(u) && u.slNext && !u.dead) { u.atkT = Math.max(u.atkT, 0.02); u.bumpT = Math.max(u.bumpT || 0, 0.02); } // 광속돌진 적중 뒤: 연속베기 전까지 평타·몸 충돌 공격 안 함
      for (const u of b.u) if (isS(u)) { const A = u.action, ty = A && A.type; if (ty !== 'slDash' && ty !== 'slSpin') { u.slSpin = null; u.slLie = 0; } } // 동작이 끊기면(기절 등) 회전·눕기 해제
      if (b.over || held(b)) return;
      for (const u of b.u) if (u.slStorm) stormStep(b, u, dt);
      if (!b.slasher) return;
      const L = b.slasher;
      for (const T of L.throws) if (!T.dead) throwStep(b, T, dt);
      for (const W of L.wheels) if (!W.dead) wheelStep(b, W, dt);
      for (const P of L.spikes) if (!P.dead) spikeStep(b, P, dt);
      L.throws = L.throws.filter(T => !T.dead); L.wheels = L.wheels.filter(W => !W.dead); L.spikes = L.spikes.filter(P => !P.dead);
      L.fx = L.fx.filter(f => b.time - f.t0 < f.dur);
    },
    drawOver(ctx, b) {
      const V = b._v3d, T = b.time, L = b.slasher; // 직접 플레이: 바닥 그림은 floor, 뜬 칼날은 flat/stand
      const floor = fn => { if (V) V.floor(fn); else fn(ctx); };
      if (L) {
        for (const P of L.spikes) floor(c => drawSpikes(c, P, T));
        for (const f of L.fx) if (f.k === 'ring') floor(c => drawSlashRing(c, f, T));
        for (const Th of L.throws) { const k = Th.ph === 'spin' ? 1.35 : 1;
          if (V) { V.shadow(Th.x, Th.y, 14 * k, 0.25); V.flat({ x: Th.x, y: Th.y, z: 16, r: 26 * k + 4, draw: c => drawBlade(c, Th.x, Th.y, Th.rot, k) }); }
          else { ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(Th.x, Th.y, 14 * k, 5 * k, 0, 0, TAU); ctx.fill(); ctx.restore(); drawBlade(ctx, Th.x, Th.y - 16, Th.rot, k); } }
        for (const W of L.wheels) { const fade = Math.min(1, (W.C.life - W.t) / 0.3);
          if (V) { V.shadow(W.x, W.y, 12, 0.25); V.stand({ x: W.x, y: W.y, w: 50, h: 50, draw: c => drawWheel(c, W.x, W.y - W.C.r, W.rot, fade) }); }
          else { ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(W.x, W.y + 1, 12, 4, 0, 0, TAU); ctx.fill(); ctx.restore(); drawWheel(ctx, W.x, W.y - W.C.r, W.rot, fade); } }
      }
      for (const u of b.u) if (u.slStorm && !u.dead && !u.hidden) { const cy = u.y - 20 - b.airZ(u); if (V) V.stand({ x: u.x, y: u.y, w: 110, h: 110, draw: c => drawStorm(c, u, T, 'front', u.x, cy) }); else drawStorm(ctx, u, T, 'front', u.x, cy); } // 몸 앞 칼날 (뒤쪽은 drawUnder)
    },
  });

  CHARACTERS.push({
    id: ID, name: '슬래셔', fullName: '슬래셔', gender: 'female', color: COL, weapon: 'scythe',
    stats: { hp: 920, atk: 31, spd: 255, range: 52, atkRate: 0.9, def: 16, crit: 0.08, critMult: 1.8 },
    attack: { element: 'slash', delivery: 'melee' },
    resist: { dark: 0.85, light: 1.15 },
    skills: [
      { id: 'slSpin', name: '연속베기', cd: 10 },
      { id: 'slStorm', name: '전륜난격', cd: 16 },
      { id: 'slDash', name: '광속돌진', cd: 8 },
      { id: 'slThrow', name: '회전참격', cd: 9 },
      { id: 'slWheel', name: '풍화륜격', cd: 12 },
    ],
    passiveDesc: '거대한 검붉은 낫으로 베는 근접 캐릭터. 연속베기의 마지막 베기는 움직일수록 피해가 커지는 출혈을 남깁니다.',
    sprite: { src: IMG + 'front.png', back: IMG + 'back.png', scale: 0.44, foot: 2, faces: { front: 'left', back: 'left' } }, // 원본 95x128 / 88x128 → 약 56px
    portrait: IMG + 'portrait.png',
    drawUnder(ctx, u, b) { if (!u.slStorm) return; const m = ctx.getTransform(); ctx.save(); if (m.a < 0) ctx.scale(-1, 1); drawStorm(ctx, u, b.time, 'back', 0, -20); ctx.restore(); }, // 전륜난격 몸 뒤 칼날: 몸 그림보다 먼저 (좌우 뒤집힘은 되돌려 앞쪽 궤도와 이어지게)
    extraDefs: [BLADE_DEF], // 칼날 그림 미리 불러오기 (main.js)
    lines: {
      skill: { '광속돌진': ['도망칠 수 있을 것 같아?'], '연속베기': ['베어 주지!'], '전륜난격': ['찢어발겨라!'], '회전참격': ['받아라!'], '풍화륜격': ['굴러라, 칼날이여!'] },
      event: {
        battleStart: ['피를 보여 줘.', '내 낫이 굶주렸어.'],
        lowHp: ['아직… 베어 낼 게 남았어.'], stunned: ['크윽…!'],
        win: ['붉게 물들었네.', '다음은 누구지?'], lose: ['내 낫이… 부러지다니…'],
      },
    },
  });
})();

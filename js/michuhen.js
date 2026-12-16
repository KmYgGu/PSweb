/* =========================================================
 * 미츄헨 데슈타프 (사용자 소설) — 도끼 + 권총 + 전자기 팔찌. 항상 남은 총알 수를 생각하며 싸움 (머리 위 탄창 UI)
 *  1. 히트호크 도끼 투척 : 상대 방향으로 비유도 투척 (베기). 멈춘 자리에 떨어져 있음. 손에 없으면 도끼 근접 공격 불가
 *  2. 히트호크 도끼 회수 : 팔찌 전자기장으로 회수. 제자리 회전 → 빠르게 회전하며 귀환. 도끼–미츄헨 사이 상대는 감전 + 귀환 도끼 피해
 *  3. 속사 / 4. 난사 / 5. 도탄 : 총알 사용 (탄창 6발)
 *  6. 장전 : 탄이 없거나 안전할 때 한 발씩 장전 (이동하며), 피격 시 중단
 *  난수는 전부 Math.random / rand (전투 중 리플레이 시드 난수로 교체됨)
 *  그림: 사용자 원본 assets/Michuhen/미츄헨 앞뒤.png (왼쪽 앞·오른쪽 뒤)에서 잘라낸 front·back·portrait.png — t419u
 * ========================================================= */
(() => {
  const TAU = Math.PI * 2, ID = 'michuhen', IMG = 'assets/Michuhen/';
  const angTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
  const foeOf = (b, u) => { const L = b.u.filter(o => o.team !== u.team && !o.summon && !o.dead); if (!L.length) return b.enemy(u); let m = L[0]; for (const o of L) if (dist(u, o) < dist(u, m)) m = o; return m; };
  const segD = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = clamp(((px - ax) * dx + (py - ay) * dy) / L, 0, 1); return [Math.hypot(px - ax - dx * t, py - ay - dy * t), t]; };
  // 전자기장 번개 판정 폭: 그림의 지그재그 진폭(최대 48, 거리×0.24)과 꺾임 굵기에 맞춤 — 가운데(t=0.5)일수록 넓고 양 끝은 좁음
  const emReach = (L, t) => 10 + Math.min(48, L * 0.24) * (0.4 + 0.6 * Math.sin(Math.PI * t));
  const inArena = (x, y) => x > AR.x + 6 && x < AR.x + AR.w - 6 && y > AR.y + 24 && y < AR.y + AR.h - 4;
  const MAG = u => (u.def.mc && u.def.mc.mag) || 6; // 슈르프 등 다른 캐릭터가 흡수해도 탄창 6
  const M = u => u.mc || (u.mc = { ammo: MAG(u), axe: { state: 'hand' }, rl: null, ric: [] });

  STATUS_DEFS.mcShock = { name: '감전', color: '#9ff0ff', particle: '#e8ffff', blocksAct: true, spdMul: 0.35, onApply(u) { u.action = null; },
    drawUnder: (ctx, u, b, s, fr, al) => shockFx(ctx, u, b, s, fr, al, false), drawOver: (ctx, u, b, s, fr, al) => shockFx(ctx, u, b, s, fr, al, true) };

  // 감전 연출 (그리기 전용, 캐릭터 그림 좌표 = 발 원점): 몸 뒤로 크기·폭·각도가 제각각인 깨진 빛 조각, 캐릭터 외곽을 따라 노란·흰 테,
  //  몸은 번쩍 밝아짐 ↔ 5프레임에 한 번 까맣게 탐, 그림 테두리에서 바깥으로 튀는 짧은 각진 번개. 난수 안 씀(시간 해시)
  const shEdges = new WeakMap();
  function edgesOf(s) { // 그림 외곽 점 + 바깥 방향 (file:// 등으로 픽셀을 못 읽으면 null → 타원 둘레로 대신)
    if (shEdges.has(s)) return shEdges.get(s); let E = null;
    try { const w = s.fw, h = s.fh, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(s.img, 0, 0, w, h, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data, A = (i, j) => i >= 0 && j >= 0 && i < w && j < h && d[(j * w + i) * 4 + 3] > 40, st = Math.max(1, Math.round(w / 60)); E = [];
      for (let j = 0; j < h; j += st) for (let i = 0; i < w; i += st) if (A(i, j) && (!A(i - st, j) || !A(i + st, j) || !A(i, j - st) || !A(i, j + st))) {
        let gx = 0, gy = 0; for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) if (!A(i + di * st, j + dj * st)) { gx += di; gy += dj; }
        const gl = Math.hypot(gx, gy) || 1; E.push([(i / w - 0.5) * s.dw, -s.dh + s.foot + j / h * s.dh, gx / gl, gy / gl]); }
      if (!E.length) E = null; } catch (e) { E = null; }
    shEdges.set(s, E); return E;
  }
  function shockFx(ctx, u, b, s, fr, al, over) {
    const T = b.time, tick = Math.floor(T * 22) + (u.team || 0) * 3 + (u.slot || 0) * 7, dh = s.dh, cy = -dh / 2 + s.foot;
    const off = tick % 6 === 5;                                   // 가끔 한 프레임 섬광 꺼짐
    if (!over) {
      if (!off) { const n = 5 + (tick % 3);                       // 1) 깨진 빛 조각
        for (let q = 0; q < n; q++) { const an = zh(tick * 3 + q, 61) * TAU, len = dh * (0.45 + 0.55 * zh(tick + q, 62)), wd = 0.12 + 0.3 * zh(tick + q, 63), bend = (zh(tick + q, 64) - 0.5) * 0.5;
          for (const [s2, col, a] of [[1, '#fff27a', 0.6], [0.6, '#ffffff', 0.85]]) { ctx.globalAlpha = al * a; ctx.fillStyle = col; ctx.beginPath();
            ctx.moveTo(Math.cos(an - wd) * dh * 0.12, cy + Math.sin(an - wd) * dh * 0.12);
            ctx.lineTo(Math.cos(an - wd * 0.6 + bend) * len * 0.6 * s2, cy + Math.sin(an - wd * 0.6 + bend) * len * 0.6 * s2);
            ctx.lineTo(Math.cos(an + bend * 0.5) * len * s2, cy + Math.sin(an + bend * 0.5) * len * s2);
            ctx.lineTo(Math.cos(an + wd) * len * 0.45 * s2, cy + Math.sin(an + wd) * len * 0.45 * s2);
            ctx.lineTo(Math.cos(an + wd) * dh * 0.12, cy + Math.sin(an + wd) * dh * 0.12); ctx.closePath(); ctx.fill(); } } }
      for (const [col, r, a] of [['#ffe94a', 5, 0.9], ['#ffffff', 2.5, 1]]) { ctx.globalAlpha = al * a; // 2) 외곽 테: 실루엣을 8방향으로 밀어 찍음
        for (let q = 0; q < 8; q++) { const an = q / 8 * TAU, j = 0.6 + 0.6 * zh(tick + q, 21); ctx.save(); ctx.translate(Math.round(Math.cos(an) * r * j), Math.round(Math.sin(an) * r * j)); Sprites.drawTint(ctx, s, fr, col); ctx.restore(); } }
      return;
    }
    const dark = tick % 5 === 3;                                  // 3) 몸: 까맣게 / 밝게
    ctx.globalAlpha = al * (dark ? 1 : 0.55 + 0.25 * (tick % 5 === 0)); Sprites.drawTint(ctx, s, fr, dark ? '#2a2208' : '#fff6a0');
    const E = edgesOf(s), n = 8;                                  // 4) 외곽에서 튀는 짧은 각진 번개
    ctx.globalAlpha = al; ctx.lineJoin = 'miter'; ctx.lineCap = 'butt';
    for (let q = 0; q < n; q++) { let px, py, nx, ny;
      if (E) { const e = E[Math.floor(zh(tick * 13 + q, 5) * E.length)]; [px, py, nx, ny] = e; }
      else { const an = zh(tick * 13 + q, 5) * TAU; nx = Math.cos(an); ny = Math.sin(an); px = nx * s.dw * 0.32; py = cy + ny * dh * 0.45; }
      const len = 6 + 10 * zh(tick + q, 9), pts = [[px, py]];
      for (let k = 1; k <= 3; k++) { const o = (zh(tick * 7 + q, k) - 0.5) * 8; pts.push([px + nx * len * k / 3 - ny * o, py + ny * len * k / 3 + nx * o]); }
      for (const [lw, col] of [[3.5, '#ffd83a'], [1.5, '#ffffff']]) { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); } }
  }

  const bulletHit = { element: 'pierce', delivery: 'ranged', color: '#ffe9a0' };
  function drawBullet(ctx, p) { const a = Math.atan2(p.vy, p.vx); ctx.translate(Math.round(p.x), Math.round(p.y)); ctx.rotate(a);
    ctx.globalAlpha = 0.5; ctx.fillStyle = '#ffd86a'; ctx.fillRect(-14, -1, 12, 2); ctx.globalAlpha = 1; ctx.fillStyle = '#fff4c0'; ctx.fillRect(-2, -1, 4, 2); }
  function fire(b, u, ang, spd, mult) { // 총알 1발 (비유도 직선)
    const Mc = M(u); if (Mc.ammo <= 0) return false; Mc.ammo--;
    b.shoot(u, { angle: ang, spd, dmg: u.st.atk * mult, kind: 'mcBullet', hit: { ...bulletHit, element: 'blunt', noCrit: true } }); /* 난사 총알: 치명타 없음 */
    Object.assign(b.proj[b.proj.length - 1], { life: 0.6, r: 4, draw: drawBullet, noAirLock: true });
    b.parts.push({ x: u.x + Math.cos(ang) * 14, y: u.y - 20 + Math.sin(ang) * 14, vx: 0, vy: 0, life: 0.06, max: 0.06, color: '#fff0a0', size: 4, glow: true });
    return true;
  }
  const aimAt = (u, e) => Math.atan2(e.y - 18 - (u.y - 20), e.x - u.x);

  // ---------- 1. 도끼 투척 ----------
  SKILLS.mcThrow = {
    desc: '히트호크 도끼를 상대 방향으로 던집니다(유도 없음, 베기). 맞거나 멈춘 자리에 떨어져 있고, 손에 없는 동안 도끼 근접 공격을 못 합니다.',
    canUse: (u, e, d) => M(u).axe.state === 'hand' && d > 70 && d < 300 && !u.mc.rl,
    use(u, e0, b, slot) { const e = foeOf(b, u), S = slot, A = M(u).axe, a = Math.atan2(e.y - u.y, e.x - u.x);
      Object.assign(A, { state: 'fly', x: u.x + Math.cos(a) * 12, y: u.y + Math.sin(a) * 12, a, left: clamp(dist(u, e) + 40, 90, S.range), spin: 0, hit: new Set(), S });
      u.facing = Math.cos(a) >= 0 ? 1 : -1; u.swing = 0.2; },
  };
  // ---------- 2. 도끼 회수 ----------
  SKILLS.mcRecall = {
    desc: '전자기 팔찌로 떨어진 도끼를 회수합니다. 도끼가 제자리에서 잠시 돌다가 빠르게 회전하며 돌아오고, 도끼와 미츄헨 사이에 있는 상대는 전자기장에 감전된 뒤 도끼에 맞습니다.',
    canUse: (u, e, d, b) => { const A = M(u).axe; if (A.state !== 'ground') return false; const e2 = foeOf(b, u); if (!e2) return true;
      const [sd, t] = segD(e2.x, e2.y, A.x, A.y, u.x, u.y); return (sd < emReach(Math.hypot(A.x - u.x, A.y - u.y), t) + 10 + e2.pad && t > 0.1 && t < 0.9) || b.time - A.landT > 2.2 || Math.hypot(A.x - u.x, A.y - u.y) > 200; },
    use(u, e, b, slot) { const A = M(u).axe; A.state = 'spin'; A.t = 0; A.S = slot; A.hit = new Set(); b.ring(A.x, A.y - 8, 3, 20, 0.3, '#9ff0ff'); },
  };
  // ---------- 3. 속사 ----------
  SKILLS.mcQuick = {
    desc: '눈에 보이지 않을 만큼 빠른 총알 한 발. 쏘는 순간 무조건 명중합니다. 총알 1발 사용.',
    canUse: (u, e, d) => M(u).ammo >= 1 && !u.mc.rl && d < 330,
    use(u, e0, b, slot) { const e = foeOf(b, u), Mc = M(u); if (!e || Mc.ammo <= 0) return; Mc.ammo--; // 무조건 명중 (즉발 히트스캔)
      const a = aimAt(u, e); u.facing = Math.cos(a) >= 0 ? 1 : -1; playSfx('shot');
      const x0 = u.x + Math.cos(a) * 14, y0 = u.y - 20 + Math.sin(a) * 14;
      b.streak(x0, y0, e.x, e.y - 18 - b.airZ(e), '#ffe9a0', 3, 0.15);
      b.parts.push({ x: x0, y: y0, vx: 0, vy: 0, life: 0.06, max: 0.06, color: '#fff0a0', size: 4, glow: true });
      b.damage(u, e, u.st.atk * slot.mult, { element: 'blunt', delivery: 'ranged', color: '#ffe9a0', piercesBarrier: true, sureHit: true, noCrit: true }); /* 속사: 치명타 없음 */ },
  };
  // ---------- 4. 난사 ----------
  SKILLS.mcDump = {
    desc: '남은 총알을 전부 짧은 간격으로 퍼지게 쏟아붓습니다.',
    canUse: (u, e, d) => M(u).ammo >= 3 && !u.mc.rl && d < 220,
    use(u, e0, b, slot) { const S = slot; let t = 0;
      u.action = { type: 'mcDump', step(dt) { const e = foeOf(b, u); t -= dt; if (t > 0) return; t = S.gap;
        if (!e || M(u).ammo <= 0) { u.action = null; return; }
        const a = aimAt(u, e) + rand(-S.spread, S.spread); u.facing = Math.cos(a) >= 0 ? 1 : -1; fire(b, u, a, S.spd, S.mult); } }; },
  };
  // ---------- 5. 도탄 ----------
  function ricAim(b, u, e) { // 벽 하나에 반사시켜 맞히는 각도 (거울상 중 가장 짧은 경로)
    const L = AR.x + 6, R = AR.x + AR.w - 6, T = AR.y + 24, B = AR.y + AR.h - 4, tx = e.x, ty = e.y;
    const C = [[2 * L - tx, ty], [2 * R - tx, ty], [tx, 2 * T - ty], [tx, 2 * B - ty]].map(([x, y]) => ({ x, y, d: Math.hypot(x - u.x, y - u.y) })).sort((p, q) => p.d - q.d);
    return Math.atan2(C[0].y - u.y, C[0].x - u.x);
  }
  SKILLS.mcRicochet = {
    desc: '매우 빠른 총알을 벽·장애물에 튕겨(최대 3번) 상대를 노립니다. 튕기는 소리가 들릴 땐 이미 다음 벽으로 가는 중. 총알 1발 사용.',
    canUse: (u, e, d) => M(u).ammo >= 1 && !u.mc.rl && d < 360,
    use(u, e0, b, slot) { const e = foeOf(b, u), Mc = M(u); if (Mc.ammo <= 0) return; Mc.ammo--;
      const a = ricAim(b, u, e); u.facing = Math.cos(a) >= 0 ? 1 : -1; playSfx('shot');
      Mc.ric.push({ x: u.x + Math.cos(a) * 10, y: u.y + Math.sin(a) * 10, vx: Math.cos(a) * slot.spd, vy: Math.sin(a) * slot.spd, n: slot.bounces, len: 0, S: slot, trail: [] }); },
  };
  // ---------- 6. 장전 ----------
  SKILLS.mcReload = {
    desc: '총알을 모두 쓰거나 안전하다고 판단하면 한 발씩 장전합니다(움직이며). 공격받으면 장전을 멈추고 계속 싸웁니다.',
    canUse: (u, e, d) => { const Mc = M(u); return !Mc.rl && Mc.ammo < MAG(u) && ((Mc.ammo === 0 && d > 80) || d > 200 || (Mc.ammo <= 2 && d > 150)); },
    say(u, e, b) { return b.line(u, 'skill', '장전'); },
    use(u, e, b, slot) { M(u).rl = { t: 0, each: slot.each }; },
  };

  // 피격 시 장전 중단
  const oDmg = Battle.prototype.damage; Battle.prototype.damage = function (src, tgt, amt, o = {}) {
    const r = oDmg.call(this, src, tgt, amt, o);
    if (r > 0 && tgt && tgt.mc && tgt.mc.rl && src !== tgt) { tgt.mc.rl = null; this.text(tgt.x, tgt.y - 70, '장전 중단!', '#ffd08a', 9); }
    return r;
  };

  function stepAxe(b, u, dt) {
    const A = u.mc.axe, S = A.S;
    if (A.state === 'fly') {
      const st = Math.min(A.left, S.spd * dt), nx = A.x + Math.cos(A.a) * st, ny = A.y + Math.sin(A.a) * st; A.spin += dt * 20;
      if (!inArena(nx, ny) || b.blockAt(nx, ny - 4, 4)) { A.state = 'ground'; A.landT = b.time; b.sparks(A.x, A.y - 10, '#e8eef4', 6, 120); playSfx('wall'); return; }
      A.x = nx; A.y = ny; A.left -= st;
      for (const o of b.foes(u)) if (!o.hidden && !o.dead && !A.hit.has(o) && Math.hypot(o.x - A.x, o.y - A.y) < 12 + o.pad) {
        A.hit.add(o); b.damage(u, o, u.st.atk * S.mult, { element: 'slash', delivery: 'ranged', color: '#e8eef4' }); A.left = Math.min(A.left, 6); } // 맞으면 그 자리에 떨어짐
      if (A.left <= 0) { A.state = 'ground'; A.landT = b.time; b.dust(A.x, A.y); }
    } else if (A.state === 'ground') {
      if (!u.airborne && Math.hypot(u.x - A.x, u.y - A.y) < 14 + u.pad) { A.state = 'hand'; b.text(u.x, u.y - 62, '도끼 회수', '#d8e2ec', 9); } // 직접 주움
    } else if (A.state === 'spin') {
      A.t += dt; A.spin += dt * 14;
      if (A.t >= S.spinT) { A.state = 'back';
        for (const o of b.foes(u)) { if (o.hidden || o.dead) continue; const [sd, t] = segD(o.x, o.y, A.x, A.y, u.x, u.y); // 전자기장: 도끼–미츄헨 사이
          if (sd < emReach(Math.hypot(A.x - u.x, A.y - u.y), t) + o.pad && t > 0.05 && t < 0.95) { b.applyStatus(o, 'mcShock', S.shock, u); b.damage(u, o, u.st.atk * S.emMult, { element: 'elec', delivery: 'ranged', color: '#9ff0ff' }); b.sparks(o.x, o.y - 18, '#c8faff', 10, 160); } }
        A.emT = 0.25; }
    } else if (A.state === 'back') {
      A.spin += dt * 30; if (A.emT > 0) A.emT -= dt;
      const d = Math.hypot(u.x - A.x, u.y - A.y), st = Math.min(d, S.back * dt); if (d > 0.1) { A.x += (u.x - A.x) / d * st; A.y += (u.y - A.y) / d * st; }
      for (const o of b.foes(u)) if (!o.hidden && !o.dead && !A.hit.has(o) && Math.hypot(o.x - A.x, o.y - A.y) < 13 + o.pad) { A.hit.add(o); b.damage(u, o, u.st.atk * S.mult, { element: 'slash', delivery: 'ranged', color: '#e8eef4' }); }
      if (d < 14) { A.state = 'hand'; b.ring(u.x, u.y - 20, 3, 16, 0.2, '#9ff0ff'); }
    }
  }
  function stepRic(b, u, dt) {
    const L = AR.x + 6, R = AR.x + AR.w - 6, T = AR.y + 24, B = AR.y + AR.h - 4;
    for (const r of u.mc.ric) {
      const sub = 6; for (let k = 0; k < sub && !r.dead; k++) {
        let nx = r.x + r.vx * dt / sub, ny = r.y + r.vy * dt / sub, bounce = false;
        if (nx < L || nx > R) { r.vx = -r.vx; nx = clamp(nx, L, R); bounce = true; }
        if (ny < T || ny > B) { r.vy = -r.vy; ny = clamp(ny, T, B); bounce = true; }
        if (!bounce && b.blockAt(nx, ny - 4, 2)) { const bx = b.blockAt(nx, r.y - 4, 2), by = b.blockAt(r.x, ny - 4, 2); if (bx) r.vx = -r.vx; if (by || !bx) r.vy = -r.vy; nx = r.x; ny = r.y; bounce = true; }
        r.trail.push([r.x, r.y]); if (r.trail.length > 10) r.trail.shift();
        r.x = nx; r.y = ny; r.len += Math.hypot(r.vx, r.vy) * dt / sub;
        if (bounce) { if (r.n-- <= 0) { r.dead = true; b.sparks(r.x, r.y - 18, '#fff0a0', 5, 100); break; } playSfx('wall'); b.sparks(r.x, r.y - 18, '#fff0a0', 6, 140); }
        for (const o of b.foes(u)) if (!o.hidden && !o.dead && Math.hypot(o.x - r.x, o.y - r.y) < 9 + o.pad) {
          b.damage(u, o, u.st.atk * r.S.mult * (1 + 0.15 * (r.S.bounces - Math.max(0, r.n))), { element: 'blunt', delivery: 'ranged', color: '#ffe9a0' }); r.dead = true; break; } // 튕길수록 조금 더 아픔
      }
      if (r.len > r.S.range) r.dead = true;
    }
    u.mc.ric = u.mc.ric.filter(r => !r.dead);
  }

  function mcRic(ctx, r) { ctx.save(); ctx.strokeStyle = '#ffe9a0'; ctx.globalAlpha = 0.6; ctx.lineWidth = 1.5; ctx.beginPath(); r.trail.forEach(([x, y], i) => i ? ctx.lineTo(x, y - 18) : ctx.moveTo(x, y - 18)); ctx.lineTo(r.x, r.y - 18); ctx.stroke();
    ctx.globalAlpha = 1; ctx.fillStyle = '#fff4c0'; ctx.fillRect(Math.round(r.x) - 1, Math.round(r.y - 18) - 1, 3, 3); ctx.restore();
  }
  // 전자기장 번개 (펜툴처럼 깔끔한 벡터): 각진 꺾임점만 이은 한 줄, 꺾이는 점이 굵고(3~4.6배) 마디 사이·양 끝은 가늘어짐, 남색 빛→파랑→하늘→흰 심.
  //  모양은 1/30초마다 새로, 가끔 번쩍. 난수 안 씀(시간 해시). 진폭은 emReach(판정 폭)와 같은 식
  const ZP = { glow: '#163a9a', blue: '#2a7cff', cyan: '#5ee6ff', white: '#ffffff' };
  const zh = (a, c) => { let n = Math.imul(a | 0, 374761393) + Math.imul(c | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  function emBolt(ctx, x0, y0, x1, y1, T, pw) {
    const tick = Math.floor(T * 30), L = Math.hypot(x1 - x0, y1 - y0) || 1, ux = (x1 - x0) / L, uy = (y1 - y0) / L, nx = -uy, ny = ux;
    const amp = Math.min(48, L * 0.24) * (0.55 + 0.45 * pw), n = Math.max(5, Math.min(12, Math.round(L / 26)));
    const P = [[x0, y0]]; let side = zh(tick, 1) < 0.5 ? 1 : -1;
    for (let i = 1; i < n; i++) { const f = i / n; if (zh(tick * 7 + 2, i) < 0.72) side = -side; // 대체로 번갈아, 가끔 같은 쪽
      const big = zh(tick * 7 + 3, i) < 0.3, o = side * amp * (big ? 0.8 + 0.4 * zh(tick, i + 30) : 0.15 + 0.45 * zh(tick, i + 60)) * (0.4 + 0.6 * Math.sin(Math.PI * f));
      const along = (zh(tick * 3 + 5, i) - 0.5) * L / n * 0.8;
      P.push([x0 + (x1 - x0) * f + ux * along + nx * o, y0 + (y1 - y0) * f + uy * along + ny * o]); }
    P.push([x1, y1]);
    const base = 2.2 + 1.6 * pw, Wv = P.map((_, i) => { const f = i / (P.length - 1), end = Math.min(1, Math.sin(Math.PI * f) * 2.2 + 0.25);
      return base * (i > 0 && i < P.length - 1 ? 3 + 1.6 * zh(tick * 13 + 3, i) : 0.6) * end; });
    const ribbon = (scale, add) => { const Lp = [], Rp = [];
      for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], p = P[i];
        const d1x = p[0] - a[0], d1y = p[1] - a[1], d2x = c[0] - p[0], d2y = c[1] - p[1], l1 = Math.hypot(d1x, d1y) || 1, l2 = Math.hypot(d2x, d2y) || 1;
        const n1x = i ? -d1y / l1 : -d2y / l2, n1y = i ? d1x / l1 : d2x / l2, n2x = i < P.length - 1 ? -d2y / l2 : n1x, n2y = i < P.length - 1 ? d2x / l2 : n1y;
        let mx = n1x + n2x, my = n1y + n2y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
        const w = (Wv[i] * scale + add) / 2 / Math.max(0.3, mx * n1x + my * n1y); // 뾰족한 마이터 모서리
        Lp.push([p[0] + mx * w, p[1] + my * w]); Rp.push([p[0] - mx * w, p[1] - my * w]); }
      ctx.beginPath(); ctx.moveTo(Lp[0][0], Lp[0][1]); for (const q of Lp.slice(1)) ctx.lineTo(q[0], q[1]);
      for (const q of Rp.reverse()) ctx.lineTo(q[0], q[1]); ctx.closePath(); ctx.fill(); };
    ctx.save(); const flash = zh(tick, 999) < 0.12 + 0.2 * pw;
    ctx.globalAlpha = 0.35; ctx.fillStyle = ZP.glow; ribbon(1, 9);
    ctx.globalAlpha = 1; ctx.fillStyle = ZP.blue; ribbon(1, 4); ctx.fillStyle = ZP.cyan; ribbon(1, 1.5); ctx.fillStyle = ZP.white; ribbon(flash ? 0.8 : 0.45, 0);
    for (const [cx, cy, r0] of [[x0, y0, 4.5], [x1, y1, 6]]) { const r = r0 * (0.8 + 0.4 * pw) + (tick % 2); // 양 끝 방전
      ctx.globalAlpha = 0.35; ctx.fillStyle = ZP.glow; ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = ZP.cyan; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
      ctx.fillStyle = ZP.white; ctx.beginPath(); ctx.arc(cx, cy, r * 0.55, 0, TAU); ctx.fill(); }
    ctx.restore();
  }
  function drawAxeIcon(ctx, x, y, a) { ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(a);
    ctx.fillStyle = '#6a4428'; ctx.fillRect(-7, -1, 14, 2); ctx.fillStyle = '#8a8f9c'; ctx.fillRect(3, -6, 5, 12); ctx.fillStyle = '#e0e6f0'; ctx.fillRect(7, -6, 1, 12); ctx.fillStyle = '#a02020'; ctx.fillRect(4, -1, 2, 2); ctx.restore(); }

  STAGE_HOOKS.push({
    match: () => false,
    init(b) { for (const u of b.u) if (u.def.id === ID) M(u); },
    step(b, dt) {
      for (const u of b.u) { if (u.def.id !== ID && !u.mc) continue; const Mc = M(u), me = u.def.id === ID;
        if (u.dead) { Mc.rl = null; continue; }
        if (!me && Mc.ammo <= 0 && !Mc.rl) Mc.rl = { t: 0, each: 0.4 }; // 흡수한 쪽은 장전 스킬이 없으니 0발이면 자동 장전
        if (me && Mc.axe.state !== 'hand') u.atkT = Math.max(u.atkT, 0.15); // 도끼가 없으면 근접 기본 공격 불가
        if (Mc.rl) { Mc.rl.t += dt; if (Mc.rl.t >= Mc.rl.each) { Mc.rl.t = 0; Mc.ammo++; b.text(u.x + 12, u.y - 58, '+1', '#ffe08a', 8); if (Mc.ammo >= MAG(u)) { Mc.rl = null; b.text(u.x, u.y - 70, '장전 완료', '#ffe08a', 9); } } }
        stepAxe(b, u, dt); stepRic(b, u, dt);
      }
    },
    drawOver(ctx, b) {
      const V = b._v3d; // 직접 플레이: 도끼 = 제자리(높이 z)에 세움 + 그림자, 전자기장 선 = 손(18)→도끼(10) 3D 띠, 도탄 = 몸 높이에 세움
      for (const u of b.u) { if (!u.mc) continue; const Mc = u.mc, A = Mc.axe;
        const emOn = A.state === 'spin' || (A.state === 'back' && A.emT > 0);
        const emPw = A.state === 'spin' ? 0.35 + 0.65 * Math.min(1, A.t / ((A.S && A.S.spinT) || 0.45)) : 0.6 + 0.4 * Math.max(0, A.emT) / 0.25; // 돌며 차오르고 귀환 순간 최대
        if (V && emOn) { const x0 = u.x - u.facing * 6;
          V.beam({ x1: x0, y1: u.y, x2: A.x, y2: A.y, z1: 18, z2: 10, w: 140, draw: (c, L) => emBolt(c, 0, 0, L, 0, b.time, emPw) }); }
        else if (emOn) emBolt(ctx, u.x - u.facing * 6, u.y - 18, A.x, A.y - 10, b.time, emPw); // 전자기장 번개
        if (A.state !== 'hand' && V) { const z = A.state === 'ground' ? 3 : 12, sp = A.state === 'ground' ? 0.6 : A.spin; V.shadow(A.x, A.y + 1, 7); V.stand({ x: A.x, y: A.y, z, w: 50, h: 60, draw: c => drawAxeIcon(c, A.x, A.y, sp) }); }
        else if (A.state !== 'hand') { const z = A.state === 'ground' ? 3 : 12, sp = A.state === 'ground' ? 0.6 : A.spin;
          ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(A.x, A.y + 1, 7, 2.5, 0, 0, TAU); ctx.fill(); ctx.restore(); drawAxeIcon(ctx, A.x, A.y - z, sp); }
        for (const r of Mc.ric) if (V) { const d = r.trail.reduce((m, [x]) => Math.max(m, Math.abs(x - r.x)), 0); V.stand({ x: r.x, y: r.y, w: d * 2 + 20, h: 50, draw: c => mcRic(c, r) }); } else mcRic(ctx, r);
        if (u.dead || u.hidden) continue;
        if (u.def.id !== ID && !(u.schCopy && /^mc/.test(u.schCopy.id))) continue; // 흡수 중에만 탄창 표시
        // 탄창 UI (머리 위)
        const mag = MAG(u), w = 4, gap = 1, x0 = Math.round(u.x - (mag * (w + gap) - gap) / 2), y0 = Math.round(u.y + u.ky - b.airZ(u) - 66);
        ctx.save(); ctx.fillStyle = 'rgba(16,14,22,0.7)'; ctx.fillRect(x0 - 2, y0 - 2, mag * (w + gap) - gap + 4, 9);
        for (let i = 0; i < mag; i++) { const full = i < Mc.ammo, next = Mc.rl && i === Mc.ammo;
          ctx.fillStyle = full ? '#e8b84a' : next ? (Math.floor(b.time * 8) % 2 ? '#8a7040' : '#3a3240') : '#3a3240'; ctx.fillRect(x0 + i * (w + gap), y0 + 1, w, 4);
          if (full) { ctx.fillStyle = '#fff0b0'; ctx.fillRect(x0 + i * (w + gap), y0, w, 1); } }
        if (A.state !== 'hand') { ctx.fillStyle = '#ff7a6a'; ctx.fillRect(x0 + mag * (w + gap) + 2, y0 + 1, 2, 4); } // 도끼 없음 표시
        ctx.restore(); }
    },
  });

  CHARACTERS.push({
    id: ID, name: '미츄헨', fullName: '미츄헨 데슈타프', gender: 'neutral', color: '#5a7aa0',
    stats: { hp: 820, atk: 30, spd: 265, range: 54, atkRate: 0.95, def: 12, crit: 0.04, critMult: 1.6 },
    attack: { element: 'slash', delivery: 'melee' },
    resist: { elec: 0.7 },
    weapon: 'axe',
    mc: { mag: 6 },
    skills: [
      { id: 'mcRecall', name: '히트호크 도끼 회수', cd: 3, spinT: 0.45, back: 560, shock: 0.9, emMult: 0.5, mult: 1.3, element: 'elec', delivery: 'ranged' },
      { id: 'mcDump', name: '난사', cd: 10, gap: 0.09, spread: 0.22, spd: 900, mult: 0.75, delivery: 'ranged' },
      { id: 'mcRicochet', name: '도탄', cd: 6, spd: 1100, bounces: 3, range: 900, mult: 1.3, delivery: 'ranged' },
      { id: 'mcQuick', name: '속사', cd: 2.5, spd: 1500, mult: 1.2, delivery: 'ranged' },
      { id: 'mcThrow', name: '히트호크 도끼 투척', cd: 6, spd: 520, range: 260, mult: 1.6, element: 'slash', delivery: 'ranged' },
      { id: 'mcReload', name: '장전', cd: 1, each: 0.4 },
    ],
    sprite: { src: IMG + 'front.png', back: IMG + 'back.png', scale: 0.5, foot: 0, faces: { front: 'left', back: 'left' } }, // t419u: 사용자 원본 (54×108) → 예전 임시 그림과 같은 화면 높이 54px. 원본이 왼쪽을 봄
    portrait: IMG + 'portrait.png',
    lines: {
      skill: {
        '히트호크 도끼 투척': ['받아라.', '도끼부터 간다.'],
        '히트호크 도끼 회수': ['돌아와.', '자력, 최대.'],
        '속사': ['한 발.', '빗나갈 리 없지.'],
        '난사': ['남은 거 전부다!', '아끼는 건 여기까지.'],
        '도탄': ['벽이 내 편이야.', '어디로 올지 알겠어?'],
        '장전': ['장전.', '여섯 발, 다시.'],
      },
      event: {
        battleStart: ['남은 탄 여섯. 충분해.', '{opp}, 한 발이면 될까.'],
        lowHp: ['계산이… 빠듯하군.'],
        stunned: ['젠장, 손이…'],
        win: ['탄은 남았다.', '끝.'],
        lose: ['…탄이 모자랐나.'],
      },
    },
  });
})();

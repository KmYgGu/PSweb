/* =========================================================
 * 확장 스테이지 로직 5 (STAGE_HOOKS): 인형뽑기 크레인, 메탈 팽이 경기장
 *  - 인형뽑기: 싸우지 않는 캐릭터 인형(무적, 튕기기만) + 가끔 나타나는 크레인 (위로 1번 → 옆으로 1번 → 집게 내림)
 *  - 메탈 팽이: 원형 경기장, 스프라이트 항상 회전, 벽에 닿으면 외곽 한 바퀴 → 그 순간 상대 위치로 직선 돌진(비유도)
 * ========================================================= */
(() => {
  const TAU = Math.PI * 2;
  const P = Battle.prototype;
  const sys = (b, t) => b.hooks.onSystem && b.hooks.onSystem(t);
  const FONT = '"Galmuri11", "Malgun Gothic", sans-serif';

  // 집게에 잡힘: 행동·이동 불가 (저항 무시)
  STATUS_DEFS.clawed = { name: '집게에 잡힘', color: '#ff9ad8', blocksMove: true, blocksAct: true, noResistScale: true, stack: 'ignore',
    onApply(u) { u.action = null; u.push = null; u.pull = null; } };

  // ================= 인형뽑기 크레인 =================
  const CLAW = {
    match: st => !!st.claw,
    init(b) {
      const C = b.stage.claw; if (!C) return;
      const ids = new Set(b.u.map(u => u.def.id)); for (const u of b.u) if (u.def.partner) ids.add(u.def.partner.id);
      const pool = CHARACTERS.filter(c => !ids.has(c.id));
      b.claw = { C, pool, dolls: [], crane: null, next: C.first, respawn: [], got: [] };
      for (let i = 0; i < C.dolls; i++) CLAW.spawnDoll(b, true);
    },
    bounds(b) { const A = AR; return { L: A.x + 24, R: A.x + A.w - 24, T: A.y + 40, B: A.y + A.h - 14 }; },
    spawnDoll(b, initial) {
      const K = b.claw, Bd = CLAW.bounds(b); if (!K.pool.length) return;
      const used = new Set(K.dolls.map(d => d.def.id)); const free = K.pool.filter(c => !used.has(c.id)); const def = (free.length ? free : K.pool)[Math.floor(Math.random() * (free.length || K.pool.length))];
      let x, y; for (let i = 0; i < 30; i++) { x = rand(Bd.L, Bd.R); y = rand(Bd.T, Bd.B); if (b.u.every(u => Math.hypot(u.x - x, u.y - y) > 60) && K.dolls.every(d => Math.hypot(d.x - x, d.y - y) > 30)) break; }
      const a = rand(0, TAU), d = { r: K.C.r * (def.size || 1), def, x, y, vx: Math.cos(a) * K.C.wander, vy: Math.sin(a) * K.C.wander, ph: rand(0, TAU), face: Math.random() < 0.5 ? 1 : -1, hitT: 0, pop: initial ? 1 : 0, z: 0, grab: false };
      K.dolls.push(d); if (!initial) { b.ring(x, y, 4, 22, 0.35, '#ffd0ec'); for (let i = 0; i < 8; i++) b.parts.push({ x, y: y - 12, vx: rand(-60, 60), vy: rand(-80, -20), g: 200, life: 0.6, max: 0.6, color: i % 2 ? '#ffb0e0' : '#ffffff', size: 2 }); }
    },
    bump(b, d, ax, ay, sp) { const m = Math.hypot(ax, ay) || 1; d.vx += ax / m * sp; d.vy += ay / m * sp; d.hitT = 0.3; },
    step(b, dt) {
      const K = b.claw; if (!K) return;
      const C = K.C, Bd = CLAW.bounds(b);
      // --- 인형 이동 / 튕김 ---
      for (const d of K.dolls) {
        d.ph += dt; d.hitT = Math.max(0, d.hitT - dt); d.pop = Math.min(1, d.pop + dt * 3);
        if (d.grab) continue;
        const v = Math.hypot(d.vx, d.vy);
        if (v > C.wander) { const k = Math.max(C.wander / v, Math.exp(-2.6 * dt)); d.vx *= k; d.vy *= k; }
        else if (Math.random() < dt * 0.4) { const a = rand(0, TAU); d.vx = Math.cos(a) * C.wander; d.vy = Math.sin(a) * C.wander; }
        d.x += d.vx * dt; d.y += d.vy * dt;
        if (d.x < Bd.L) { d.x = Bd.L; d.vx = Math.abs(d.vx); } if (d.x > Bd.R) { d.x = Bd.R; d.vx = -Math.abs(d.vx); }
        if (d.y < Bd.T) { d.y = Bd.T; d.vy = Math.abs(d.vy); } if (d.y > Bd.B) { d.y = Bd.B; d.vy = -Math.abs(d.vy); }
        if (Math.abs(d.vx) > 4) d.face = d.vx > 0 ? 1 : -1;
      }
      for (let i = 0; i < K.dolls.length; i++) for (let j = i + 1; j < K.dolls.length; j++) { // 인형끼리
        const a = K.dolls[i], c = K.dolls[j]; if (a.grab || c.grab) continue;
        const dx = c.x - a.x, dy = c.y - a.y, dd = Math.hypot(dx, dy), R = a.r + c.r; if (dd >= R || dd < 0.01) continue;
        const nx = dx / dd, ny = dy / dd, p = (R - dd) / 2; a.x -= nx * p; a.y -= ny * p; c.x += nx * p; c.y += ny * p;
        const rv = (c.vx - a.vx) * nx + (c.vy - a.vy) * ny; if (rv < 0) { a.vx += rv * nx; a.vy += rv * ny; c.vx -= rv * nx; c.vy -= rv * ny; }
      }
      // 캐릭터 ↔ 인형: 물리적 장애물 (둘 다 튕김, 벽 충돌 판정 아님)
      for (const u of b.u) {
        if (u.dead || u.airborne || u.hidden) continue;
        for (const d of K.dolls) {
          if (d.grab) continue;
          const dx = d.x - u.x, dy = d.y - u.y, dd = Math.hypot(dx, dy), R = d.r + 15 * u.size; if (dd >= R || dd < 0.01) continue; // 캐릭터끼리 충돌 반경과 같은 규칙 (15 × 크기)
          const nx = dx / dd, ny = dy / dd, p = R - dd;
          d.x += nx * p * 0.7; d.y += ny * p * 0.7; const q = b.clampPos(u.x - nx * p * 0.3, u.y - ny * p * 0.3, u.pad, u); u.x = q.x; u.y = q.y;
          const vx = Math.cos(u.dir), vy = Math.sin(u.dir), dot = vx * nx + vy * ny;
          if (dot > 0 && !u.action && !u.push) u.dir = fixAngle(Math.atan2(vy - 2 * dot * ny, vx - 2 * dot * nx) + rand(-0.2, 0.2));
          if (d.hitT <= 0) { CLAW.bump(b, d, nx, ny, 150 + (u.speed || 0) * 0.3); b.burst((u.x + d.x) / 2, (u.y + d.y) / 2 - 14, '#ffe0f0', 5); }
        }
      }
      for (const pr of b.proj) for (const d of K.dolls) { // 투사체가 스치면 인형만 튕김 (투사체는 그대로)
        if (d.grab || d.hitT > 0 || pr.life <= 0) continue;
        if (Math.hypot(pr.x - d.x, pr.y + 18 - d.y - 6) < d.r + 4) CLAW.bump(b, d, pr.vx || (d.x - pr.x), pr.vy || (d.y - pr.y), 170);
      }
      // --- 재등장 ---
      for (const r of K.respawn) r.t -= dt;
      while (K.respawn.length && K.respawn[0].t <= 0) { K.respawn.shift(); CLAW.spawnDoll(b, false); }
      // --- 크레인 ---
      if (!K.crane) { if (!b.over && (K.next -= dt) <= 0) CLAW.startCrane(b); }
      else CLAW.stepCrane(b, dt);
    },
    // 공격 이펙트 위치 → 근처 인형 튕김 (사라지지 않음)
    hitArea(b, x, y, r) {
      const K = b.claw; if (!K) return;
      for (const d of K.dolls) if (!d.grab && d.hitT <= 0 && Math.hypot(d.x - x, d.y - y) < r + d.r) { CLAW.bump(b, d, d.x - x || rand(-1, 1), d.y - y || rand(-1, 1), 210); d.squash = 0.25; }
    },
    targets(b) {
      const K = b.claw, L = K.dolls.filter(d => !d.grab).map(d => ({ doll: d }));
      for (const u of b.u) if (!u.dead && !u.hidden && !u.airborne && !u.climb && !u.inTrain && !u.schPin) L.push({ u });
      return L;
    },
    pos: t => t.doll ? t.doll : t.u,
    startCrane(b) {
      const K = b.claw, C = K.C, Bd = CLAW.bounds(b), L = CLAW.targets(b); if (!L.length) { K.next = 2; return; }
      const LF = L.filter(t => t.u), LD = L.filter(t => t.doll), pool = LF.length && (!LD.length || Math.random() < (C.fighterBias ?? 0.6)) ? LF : (LD.length ? LD : L); const tgt = pool[Math.floor(Math.random() * pool.length)], side = Math.random() < 0.5 ? -1 : 1; // -1: 왼쪽 아래에서 등장 → 위로 1번, 오른쪽 1번
      K.crane = { tgt, side, x: side < 0 ? Bd.L - 4 : Bd.R + 4, y: Bd.B, z: C.h, state: 'in', t: 0, open: 1, held: null };
      sys(b, `크레인 등장! 목표: ${tgt.doll ? tgt.doll.def.name + ' 인형' : tgt.u.def.name}`);
    },
    stepCrane(b, dt) {
      const K = b.claw, C = K.C, Cr = K.crane, Bd = CLAW.bounds(b), T = CLAW.pos(Cr.tgt);
      Cr.t += dt;
      const gone = Cr.tgt.u ? (Cr.tgt.u.dead) : (Cr.tgt.doll.grab || !K.dolls.includes(Cr.tgt.doll));
      if (Cr.state === 'in') { if (Cr.t > 0.4) { Cr.state = 'up'; Cr.t = 0; } }
      else if (Cr.state === 'up') { // 위로 한 번: 목표의 현재 높이까지 (내려가지는 않음)
        const goal = gone ? Cr.y : Math.max(Bd.T, Math.min(Cr.y, T.y));
        Cr.y = Math.max(goal, Cr.y - C.spd * dt);
        if (Cr.y <= goal + 0.5) { Cr.state = 'side'; Cr.t = 0; }
      } else if (Cr.state === 'side') { // 옆으로 한 번: 등장한 쪽 → 반대쪽 (되돌아가지 않음)
        const s = -Cr.side, goal = gone ? Cr.x : (s > 0 ? Math.max(Cr.x, Math.min(Bd.R, T.x)) : Math.min(Cr.x, Math.max(Bd.L, T.x)));
        Cr.x = s > 0 ? Math.min(goal, Cr.x + C.spd * dt) : Math.max(goal, Cr.x - C.spd * dt);
        if (Math.abs(Cr.x - goal) < 0.5) { Cr.state = 'aim'; Cr.t = 0; }
      } else if (Cr.state === 'aim') { if (Cr.t >= C.aim) { Cr.state = 'drop'; Cr.t = 0; } } // 집게 위치 표시 → 피할 시간
      else if (Cr.state === 'drop') {
        Cr.z = C.h * (1 - Math.min(1, Cr.t / C.drop)) + 4 * Math.min(1, Cr.t / C.drop);
        if (Cr.t >= C.drop * 0.55 && CLAW.grab(b, Cr.t < C.drop)) {} // 집게가 낮아진 뒤 지나가는 것도 잡힘
      } else if (Cr.state === 'lift') {
        Cr.z = Math.min(C.h + 30, Cr.z + 90 * dt); Cr.open = Math.max(0, Cr.open - dt * 6);
        const H = Cr.held;
        if (H && H.doll) { H.doll.x = Cr.x; H.doll.y = Cr.y; H.doll.z = Math.max(0, Cr.z - 14); if (Cr.t > 1.0) { H.doll.fade = Math.min(1, (Cr.t - 1.0) / 0.5); } if (Cr.t > 1.5) { K.dolls.splice(K.dolls.indexOf(H.doll), 1); K.got.push({ def: H.doll.def, t: 0 }); sys(b, `${H.doll.def.name} 인형 GET!`); Cr.held = null; Cr.state = 'out'; Cr.t = 0; } }
        else if (H && H.u) {
          const u = H.u; u.x = Cr.x; u.y = Cr.y; if (u.air) u.air.z = Math.max(0, Cr.z - 16); u.wiggle = 1;
          if (u.dead || Cr.t >= C.dangle || b.over) CLAW.release(b, u), Cr.held = null, Cr.state = 'out', Cr.t = 0;
        } else if (Cr.t > 0.7) { Cr.state = 'out'; Cr.t = 0; }
      } else if (Cr.state === 'out') { Cr.z = Math.min(C.h + 60, Cr.z + 160 * dt); Cr.fade = Math.min(1, Cr.t / 0.5); if (Cr.t > 0.5) { K.crane = null; K.next = rand(...C.gap); } }
      for (const g of K.got) g.t += dt; K.got = K.got.filter(g => g.t < 1.6);
    },
    grab(b, early) {
      const K = b.claw, C = K.C, Cr = K.crane;
      const cand = [];
      for (const d of K.dolls) if (!d.grab && Math.hypot(d.x - Cr.x, d.y - Cr.y) < C.grabR) cand.push({ doll: d, k: Math.hypot(d.x - Cr.x, d.y - Cr.y) });
      for (const u of b.u) if (!u.dead && !u.hidden && !u.airborne && !u.climb && !u.inTrain && !u.schPin && Math.hypot(u.x - Cr.x, u.y - Cr.y) < C.grabR + u.pad) cand.push({ u, k: Math.hypot(u.x - Cr.x, u.y - Cr.y) - (Cr.tgt.u === u ? 6 : 0) });
      cand.sort((a, c) => a.k - c.k); const g = cand[0];
      if (!g && early) return false;
      Cr.state = 'lift'; Cr.t = 0; b.ring(Cr.x, Cr.y, 3, C.grabR, 0.25, '#ffd0ec'); K.stats = K.stats || { doll: 0, fighter: 0, miss: 0 };
      if (!g) { b.text(Cr.x, Cr.y - 30, '허탕!', '#e8e0f0', 10); K.stats.miss++; return true; }
      K.stats[g.doll ? 'doll' : 'fighter']++;
      if (g.doll) { g.doll.grab = true; Cr.held = { doll: g.doll }; b.text(Cr.x, Cr.y - 34, '잡았다!', '#ffb0e0', 10); return true; }
      const u = g.u; Cr.held = { u };
      b.applyStatus(u, 'clawed', C.dangle + 1, null);
      u.air = { t: 0, dur: 999, h: 0, z: 0, claw: true, noLand: true }; u.action = null; u.push = null; u.pull = null;
      b.text(u.x, u.y - 60, '집게에 잡힘!', '#ff9ad8', 11); sys(b, `${u.def.name}, 크레인에 잡혔다!`); return true;
    },
    release(b, u) {
      const C = b.claw.C, z0 = u.air ? u.air.z : 0;
      u.air = { t: 0, dur: 0.3, h: z0, z: z0, claw: true, fall: true, noLand: true }; // noLand: 착지 충격파 없음
      u.wiggle = 0;
      b.later(0.31, () => {
        if (u.air && u.air.claw) u.air = null;
        const s = u.status('clawed'); if (s) s.t = 0;
        if (u.dead || b.over) return;
        b.dust(u.x, u.y); b.ring(u.x, u.y, 3, 18, 0.25, '#e8dcc8');
        const dmg = (u.def.duelist ? u.maxHp / CFG_LP() : u.maxHp) * C.fallDmg;
        if (dmg > 0) b.damage(u, u, dmg, { sure: true, noCrit: true, selfHit: true, element: 'blunt', color: '#ffd0ec' });
      });
    },
    sortItems(b) {
      const K = b.claw; if (!K) return [];
      const sc = (K.C && K.C.scale) || 0.62;
      return K.dolls.map(d => { const sp = Sprites.get(d.def), k = sc * (d.def.size || 1); // w/h: 직접 플레이에서 인형을 세울 캔버스 크기 (스프라이트 전체가 들어가게)
        return { y: d.y, x: d.x, w: Math.ceil((sp ? sp.dw : 60) * k * 1.3) + 10, h: Math.ceil((sp ? sp.dh : 60) * k + Math.max(0, d.z || 0)) + 20, draw: ctx => CLAW.drawDoll(ctx, b, d) }; });
    },
    drawDoll(ctx, b, d, thumb) {
      const C = (b.claw && b.claw.C) || { scale: 0.62 };
      const s = Sprites.get(d.def), k = C.scale * (d.def.size || 1) * (0.4 + 0.6 * easeOut(d.pop == null ? 1 : d.pop));
      const sq = d.hitT > 0 ? Math.sin(d.hitT * 30) * 0.12 : 0, bob = thumb ? 0 : -Math.abs(Math.sin(d.ph * 5)) * 1.5;
      ctx.save(); ctx.globalAlpha = 1 - (d.fade || 0);
      if (!d.z) { ctx.globalAlpha *= 0.3; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(d.x, d.y + 1, 9, 3, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1 - (d.fade || 0); }
      ctx.translate(Math.round(d.x), Math.round(d.y + bob - (d.z || 0)));
      if (d.grab) ctx.rotate(Math.sin(b.time * 6) * 0.15);
      ctx.scale(spriteSX(d.def, false, d.face) * k * (1 + sq), k * (1 - sq));
      Sprites.draw(ctx, s, 0, false);
      ctx.restore();
      // 인형 태그 (봉제 라벨) + 바느질 하트
      ctx.save(); ctx.globalAlpha = 1 - (d.fade || 0);
      const tx = Math.round(d.x + 7), ty = Math.round(d.y - 6 + bob - (d.z || 0));
      ctx.fillStyle = '#ffffff'; ctx.fillRect(tx, ty, 4, 5); ctx.fillStyle = '#ff7ab8'; ctx.fillRect(tx + 1, ty + 1, 2, 1); ctx.fillRect(tx + 1, ty + 3, 2, 1);
      ctx.restore();
    },
    drawCraneShadow(ctx, b) {
      const Cr = b.claw && b.claw.crane; if (!Cr) return; const C = b.claw.C;
      const aim = Cr.state === 'aim' || Cr.state === 'drop';
      ctx.save(); ctx.globalAlpha = (1 - (Cr.fade || 0)) * (aim ? 0.35 + 0.25 * Math.abs(Math.sin(b.time * 12)) : 0.22);
      ctx.fillStyle = aim ? '#ff3a7a' : '#000'; ctx.beginPath(); ctx.ellipse(Cr.x, Cr.y + 2, C.grabR, C.grabR * 0.42, 0, 0, TAU); ctx.fill();
      if (aim) { ctx.globalAlpha = 0.9; ctx.fillStyle = '#ff5a9a'; const r = C.grabR; for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.fillRect(Math.round(Cr.x + sx * r - (sx > 0 ? 4 : 0)), Math.round(Cr.y + 2 + sy * r * 0.42 - (sy > 0 ? 1 : 0)), 4, 1); ctx.fillRect(Math.round(Cr.x + sx * r - (sx > 0 ? 1 : 0)), Math.round(Cr.y + 2 + sy * r * 0.42 - (sy > 0 ? 3 : 0)), 1, 3); } }
      ctx.restore();
    },
    drawCrane(ctx, b) {
      const Cr = b.claw && b.claw.crane; if (!Cr) return;
      const x = Math.round(Cr.x), S = C_SC, hy = Math.round(Cr.y - Cr.z - 22 * S), barY = Math.max(AR.y + 6, hy - 46 * S), a = 1 - (Cr.fade || 0);
      ctx.save(); ctx.globalAlpha = a;
      // 갠트리 (가로 레일: 크레인 높이를 따라 이동) + 트롤리 + 케이블
      ctx.fillStyle = 'rgba(40,36,60,0.55)'; ctx.fillRect(AR.x + 4, barY - 2, AR.w - 8, 6);
      ctx.fillStyle = '#c8ccd8'; ctx.fillRect(AR.x + 4, barY - 2, AR.w - 8, 2); ctx.fillStyle = '#8a8ea0'; ctx.fillRect(AR.x + 4, barY, AR.w - 8, 2);
      ctx.fillStyle = '#ff7ab8'; ctx.fillRect(x - 12, barY - 6, 24, 12); ctx.fillStyle = '#ffd0ec'; ctx.fillRect(x - 12, barY - 6, 24, 3);
      ctx.fillStyle = '#d8dce8'; ctx.fillRect(x - 1, barY + 6, 3, hy - barY - 6);
      // 집게 머리 + 3갈래 집게 (open 1 = 벌림), C_SC배 크기 (픽셀 단위 확대)
      ctx.translate(x, hy); ctx.scale(S, S); ctx.translate(-x, -hy);
      const o = Cr.open, sw = Math.round(3 + o * 5);
      ctx.fillStyle = '#3a3448'; ctx.fillRect(x - 7, hy - 1, 14, 9); ctx.fillStyle = '#e8ecf4'; ctx.fillRect(x - 6, hy, 12, 7); ctx.fillStyle = '#a8aec0'; ctx.fillRect(x - 6, hy + 5, 12, 2);
      ctx.fillStyle = '#ffd860'; ctx.fillRect(x - 1, hy + 2, 2, 2);
      ctx.fillStyle = '#b8bccc';
      for (const s of [-1, 1]) { ctx.fillRect(x + s * sw - 1, hy + 8, 2, 8); ctx.fillRect(x + s * (sw - 2) - 1, hy + 15, 2, 2); ctx.fillRect(x + s * Math.max(1, sw - 3) - 1, hy + 16, 2, 2); }
      ctx.fillRect(x - 1, hy + 8, 2, 9);
      ctx.restore();
    },
    floor(x, st) {
      if (!st.claw) return;
      const A = AR;
      x.fillStyle = '#f6e6f0'; x.fillRect(A.x, A.y, A.w, A.h); // 바닥 매트 (체크)
      for (let j = 0; j < A.h; j += 16) for (let i = (j / 16) % 2 * 16; i < A.w; i += 32) { x.fillStyle = '#ecd2e2'; x.fillRect(A.x + i, A.y + j, 16, 16); }
      x.fillStyle = 'rgba(255,255,255,0.35)'; for (let j = 0; j < A.h; j += 16) x.fillRect(A.x, A.y + j, A.w, 1);
      // 기계 외곽 프레임 (분홍 몸체 + 금속 모서리)
      x.fillStyle = '#e0508e'; x.fillRect(A.x, A.y, A.w, 30); x.fillRect(A.x, A.y, 10, A.h); x.fillRect(A.x + A.w - 10, A.y, 10, A.h); x.fillRect(A.x, A.y + A.h - 6, A.w, 6);
      x.fillStyle = '#ff8ac0'; x.fillRect(A.x, A.y, A.w, 3); x.fillRect(A.x, A.y, 3, A.h); x.fillStyle = '#a8306a'; x.fillRect(A.x + A.w - 3, A.y, 3, A.h); x.fillRect(A.x, A.y + 27, A.w, 3);
      for (let i = 0; i < 14; i++) { x.fillStyle = i % 2 ? '#ffe27a' : '#ffffff'; x.fillRect(A.x + 16 + i * 22, A.y + 8, 6, 6); } // 전구
      x.fillStyle = '#ffffff'; x.font = `bold 10px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle';
      // 경품 출구 (오른쪽 위)
      const cx = A.x + A.w - 52; x.fillStyle = '#2a1a2a'; x.fillRect(cx, A.y + 4, 40, 22); x.fillStyle = '#5a3a5a'; x.fillRect(cx + 2, A.y + 6, 36, 4);
      x.fillStyle = '#ffe27a'; x.font = `bold 8px ${FONT}`; x.fillText('GET!', cx + 20, A.y + 18);
      x.fillStyle = '#c8ccd8'; for (const [px, py] of [[A.x + 2, A.y + 2], [A.x + A.w - 6, A.y + 2], [A.x + 2, A.y + A.h - 6], [A.x + A.w - 6, A.y + A.h - 6]]) x.fillRect(px, py, 4, 4);
    },
    drawUnder(ctx, b, thumb) {
      const K = b.claw; if (!K) return;
      if (thumb) { for (const d of K.dolls) CLAW.drawDoll(ctx, b, d, true); return; }
      CLAW.drawCraneShadow(ctx, b);
    },
    drawOver(ctx, b) { const K = b.claw; if (!K || b._v3dStand) return; for (const d of K.dolls) if (d.grab) CLAW.drawDoll(ctx, b, d); CLAW.drawCrane(ctx, b); }, // 직접 플레이(b._v3dStand): 크레인은 js/direct.js 가 3D 로
    drawTop(ctx, b) {
      const K = b.claw; if (!K || b._v3dStand) return; // 직접 플레이: 유리 반사광·GET 글자 생략
      ctx.save(); // 유리 반사광
      ctx.globalAlpha = 0.07; ctx.fillStyle = '#ffffff';
      for (const [x0, w] of [[40, 26], [84, 8], [230, 30], [282, 10]]) { ctx.beginPath(); ctx.moveTo(AR.x + x0, AR.y + 30); ctx.lineTo(AR.x + x0 + w, AR.y + 30); ctx.lineTo(AR.x + x0 + w - 120, AR.y + AR.h - 6); ctx.lineTo(AR.x + x0 - 120, AR.y + AR.h - 6); ctx.closePath(); ctx.fill(); }
      ctx.globalAlpha = 1;
      for (const g of K.got) { const p = g.t / 1.6; ctx.globalAlpha = 1 - p; ctx.fillStyle = '#ffe27a'; ctx.font = `bold 10px ${FONT}`; ctx.textAlign = 'center'; ctx.fillText(`${g.def.name} GET!`, AR.x + AR.w - 32, AR.y + 40 + p * 10); }
      ctx.restore();
    },
  };
  const C_SC = 2; // 크레인 그림 배율
  const CFG_LP = () => (window.DUEL_LP_SCALE || 1);
  // 공격 이펙트 → 인형 튕김
  const wrapFx = (name, geo) => { const o = P[name]; if (!o) return; P[name] = function (...a) { const r = o.apply(this, a); if (this.claw) { const g = geo(...a); CLAW.hitArea(this, g.x, g.y, g.r); } return r; }; };
  wrapFx('slashFx', (x, y, dir, c, s) => ({ x, y: y + 18, r: 18 * (s || 1) }));
  wrapFx('shock', (x, y, r0, r1) => ({ x, y: y + 6, r: Math.min(r1 || 30, 90) }));
  wrapFx('crescent', (x, y, r) => ({ x, y: y + 18, r: (r || 20) + 4 }));
  wrapFx('explosion', (x, y, r) => ({ x, y, r: (r || 30) }));
  // 집게: 공중 높이 직접 지정
  const _airZ = P.airZ;
  P.airZ = function (u) {
    if (u.air && u.air.claw) { if (u.air.fall) return u.air.h * Math.max(0, 1 - u.air.t / u.air.dur); return u.air.z || 0; }
    return _airZ.call(this, u);
  };

  // ================= 메탈 팽이 경기장 =================
  // 외곽 회전·돌진 중엔 스킬/카드 사용 안 함 (blocksSkill 만 추가, 다른 상태 판정은 그대로)
  const _blocked = Unit.prototype.blocked;
  Unit.prototype.blocked = function (k) { if (k === 'blocksSkill' && this.beyBusy) return true; return _blocked.call(this, k); };
  const BEY = {
    match: st => !!st.bey,
    // t402u/t403u: 모든 모드에서 쓰는 팽이 기본값 (유전자 아님). AI 모드에서는 js/aimode.js 의 W 표 값을 쓰고, 그 밖에는 이 표
    DEF: { beySlope: 15, beySpiral: 0.15, beySpiralTime: 2.4, beySpiralEnd: 34, beySpiralGap: 1.6,
      beyKb: 0.11, beyKbBase: 8, beyKbMax: 95, beyKbAtt: 0.55, beyKbRush: 1.25,
      beyMomKeep: 0.6, beyMomFric: 1.1, beyMomRest: 0.55, beyMomMin: 40, beyMomMax: 3.0 },
    cfg(b, k) { const W = b.aiMode && window.AIMODE && AIMODE.W; const v = W ? W[k] : undefined; return v != null ? v : BEY.DEF[k]; },
    // t401u: 팽이끼리 부딪히면 속력에 따라 크게 튕김 (t403u: 모든 모드)
    kbInfo(a, c) { // 부딪히기 전: 법선 방향 접근 속도, 각자 법선 쪽 속력
      const d = Math.hypot(c.x - a.x, c.y - a.y) || 1, nx = (c.x - a.x) / d, ny = (c.y - a.y) / d;
      const va = a.speed, vc = c.speed, pa = (Math.cos(a.dir) * va) * nx + (Math.sin(a.dir) * va) * ny, pc = (Math.cos(c.dir) * vc) * nx + (Math.sin(c.dir) * vc) * ny;
      return { nx, ny, close: Math.max(0, pa - pc), ina: Math.max(0, pa), inc: Math.max(0, -pc), rushA: !!a.beyRush, rushC: !!c.beyRush };
    },
    kbApply(b, a, c, K) {
      const k = BEY.cfg(b, 'beyKb'), base = BEY.cfg(b, 'beyKbBase'), cap = BEY.cfg(b, 'beyKbMax'), att = BEY.cfg(b, 'beyKbAtt'), dur = 0.26;
      if (k <= 0) return;
      // 각자 받는 튕김: 기본 + 접근 속도 × 비율. 먼저 달려든(법선 쪽 속력이 더 큰) 쪽은 att 배로 덜 밀림. 돌진 중이면 접근 속도를 크게 봄
      const close = K.close * (K.rushA || K.rushC ? BEY.cfg(b, 'beyKbRush') : 1);
      const aAtk = K.ina > K.inc, cAtk = K.inc > K.ina;
      const da = Math.min(cap, (base + close * k) * (aAtk ? att : 1)), dc = Math.min(cap, (base + close * k) * (cAtk ? att : 1));
      const push = (u, ang, dist) => { if (dist < 2 || u.dead) return; const spd = dist / (dur * 0.675); b.knockback(u, ang, spd, dur); u.beyKbD = dist; u.beyKbP = u.push; u.beyKbV = spd * 0.35 * BEY.cfg(b, 'beyMomKeep'); u.beyKbA = ang; };
      push(a, Math.atan2(-K.ny, -K.nx), da); push(c, Math.atan2(K.ny, K.nx), dc);
      if (b.beyKbLog) b.beyKbLog.push([+close.toFixed(0), +da.toFixed(1), +dc.toFixed(1)]);
    },
    init(b) { if (b.stage.bey) b.bey = { S: b.stage.bey }; },
    lapOk(b, u) { return !u.dead && !u.action && !u.push && !u.pull && !u.airborne && !u.climb && !u.inTrain && !u.ghostChain && !u.hidden && !u.blocked('blocksMove') && !u.blocked('blocksAct'); },
    step(b, dt) {
      if (!b.bey) return;
      for (const u of b.u) {
        if (u.beyLap && !BEY.lapOk(b, u)) u.beyLap = null;
        const R = u.beyRush; // 돌진: 목표 지점까지 이동했거나 1.2초가 지나면 종료
        if (R) { R.t += dt; if (u.dead || u.action || u.push || u.pull || u.airborne || u.blocked('blocksMove') || R.t > 1.2 || Math.hypot(u.x - R.sx, u.y - R.sy) >= R.d) u.beyRush = null; else u.boost = Math.max(u.boost, b.bey.S.chargeBoost); }
        u.beyBusy = !!(u.beyLap || u.beyRush);
        if (b.aiMode && u.beyLap) { // t398u: AI 모드 — 바퀴 속도·진행 관찰 (AI 가 바퀴 끝나는 때를 예측하는 데 씀, 판정엔 영향 없음)
          const L = u.beyLap, O = u.beyObs && u.beyObs.L === L ? u.beyObs : (u.beyObs = { L, t0: b.time, t: b.time, acc: L.acc, lt: L.t, w: null });
          if (b.time - O.t >= 0.03) { const dtt = b.time - O.t, w = (L.acc - O.acc) / dtt; O.w = O.w ? O.w * 0.5 + w * 0.5 : w; b.beyRate = (L.t - O.lt) / dtt; O.t = b.time; O.acc = L.acc; O.lt = L.t; }
        }
        BEY.momentum(b, u, dt); // t402u: 충돌 튕김 뒤 남은 관성
        if (!u.summon) BEY.slope(b, u, dt); // t400u: 경기장 경사 (t403u: 모든 모드)
        if (!b.aiMode) BEY.normalSpiral(b, u, dt); // t403u: 일반 모드 나선 돌기
      }
    },
    // t402u: 남은 관성 — 충돌 넉백(0.26초)이 끝나면 남은 속도로 계속 미끄러지며 마찰로 줄어듦. 벽에 닿으면 에너지 손실(beyMomRest)을 두고 반사, 센 충돌이면 2~3번 튕김. 그 뒤 경사가 가운데로 데려옴
    momentum(b, u, dt) {
      const C = b.stage.circle; if (!C) return;
      if (u.beyKbP) { // 넉백이 끝났는지
        if (u.push === u.beyKbP) { u.beyKbSeen = true; return; }
        const P = u.beyKbP; u.beyKbP = null;
        if (u.dead || u.airborne) return;
        let vx = Math.cos(u.beyKbA) * u.beyKbV, vy = Math.sin(u.beyKbA) * u.beyKbV;
        // 벽에 닿아 넉백이 끊겼으면 그 자리에서 반사
        const R = b.circleR() - 12 - u.pad, dx = u.x - C.cx, dy = u.y - C.cy, d = Math.hypot(dx, dy) || 1;
        if (d >= R - 1.5) { const nx = dx / d, ny = dy / d, vn = vx * nx + vy * ny; if (vn > 0) { const e = BEY.cfg(b, 'beyMomRest'); vx -= (1 + e) * vn * nx; vy -= (1 + e) * vn * ny; BEY.momBounce(b, u); } }
        u.beyMom = { vx, vy, t: 0 };
      }
      const M = u.beyMom; if (!M) return;
      u.beyNoLap = Math.max(u.beyNoLap || 0, b.time + 0.05); // 남은 관성으로 벽에 닿으면 바퀴가 아니라 일반 반사
      if (u.dead || u.airborne || u.beyLap || u.push || u.pull || u.climb || u.hidden) { u.beyMom = null; return; }
      M.t += dt; const f = Math.exp(-BEY.cfg(b, 'beyMomFric') * dt); M.vx *= f; M.vy *= f;
      const spd = Math.hypot(M.vx, M.vy);
      if (spd < BEY.cfg(b, 'beyMomMin') || M.t > BEY.cfg(b, 'beyMomMax')) { u.beyMom = null; return; }
      const R = b.circleR() - 12 - u.pad;
      let nx = u.x + M.vx * dt, ny = u.y + M.vy * dt;
      const bl = b.blockAt(nx, ny - 4, 9 + u.pad);
      const dx = nx - C.cx, dy = ny - C.cy, d = Math.hypot(dx, dy);
      if (bl) { M.vx *= -BEY.cfg(b, 'beyMomRest'); M.vy *= -BEY.cfg(b, 'beyMomRest'); BEY.momBounce(b, u); return; }
      if (d > R) { const ux = dx / d, uy = dy / d, vn = M.vx * ux + M.vy * uy, e = BEY.cfg(b, 'beyMomRest'); if (vn > 0) { M.vx -= (1 + e) * vn * ux; M.vy -= (1 + e) * vn * uy; } nx = C.cx + ux * (R - 0.5); ny = C.cy + uy * (R - 0.5); BEY.momBounce(b, u); }
      u.x = nx; u.y = ny;
    },
    momBounce(b, u) { u.beyMomN = (u.beyMomN || 0) + 1; b.beyMomBnc = (b.beyMomBnc || 0) + 1; if (b.beyMomMax == null || u.beyMomN > b.beyMomMax) b.beyMomMax = u.beyMomN; b.dust(u.x, u.y); },
    // t403u: 일반 모드 나선 돌기 — 평소 이동 중(바퀴·돌진·넉백·기술 중이 아님) 가끔 가운데를 중심으로 돌며 안으로 좁혀 듦. 방향을 여기서 정하고 다음 이동에 쓰임
    normalSpiral(b, u, dt) {
      if (u.dead || u.summon || u.manual || u.beyLap || u.beyRush || u.push || u.beyMom || u.action || u.airborne || u.hidden) { if (u.beyQ) u.beyQ.spiral = null; return; }
      const Q = u.beyQ || (u.beyQ = { mode: '', q: null, next: 0, cutT: -9 });
      const W = { beySpiral: BEY.cfg(b, 'beySpiral'), beySpiralTime: BEY.cfg(b, 'beySpiralTime'), beySpiralEnd: BEY.cfg(b, 'beySpiralEnd'), beySpiralGap: BEY.cfg(b, 'beySpiralGap') };
      const was = !!Q.spiral; BEY.spiral(b, u, null, Q, W, () => null);
      if (Q.spiral) u.beySpin = true; else u.beySpin = false;
    },
    // t400u: 경기장 경사 — 그릇 바닥처럼 가운데 쪽으로 일정하게 약하게 당김. 위치만 옮기고 방향은 그대로라 반사·돌진 방향은 유지되고 길이 가운데로 휨. 외곽 회전 중엔 벽에 붙어 있으므로 안 함
    slope(b, u, dt) {
      const g = BEY.cfg(b, 'beySlope'); if (g <= 0 || u.dead || u.beyLap || u.summon || u.airborne || u.hidden || u.push || u.pull || u.climb) return; // 넉백 중엔 안 당김 (남은 관성은 따로 움직임)
      const C = b.stage.circle; if (!C) return; const dx = C.cx - u.x, dy = C.cy - u.y, d = Math.hypot(dx, dy); if (d < 3) return;
      const k = Math.min(d - 2, g * dt * 0.5); // 당기는 속도 = g/2 px/s
      u.x += dx / d * k; u.y += dy / d * k; // t402u: 앞 판에서 이 줄이 주석 안에 들어가 경사가 동작하지 않았음 → 고침
    },
    // ---- AI 모드 전용 팽이 AI (t398u, js/aimode.js steer 가 부름. AI 모드 끈 경기는 안 거침) ----
    //  벽 접촉 → 외곽 한 바퀴(출발한 자리에서 끝남) → 끝난 순간 상대 위치로 일직선 돌진 (돌진은 안 따라감)
    //  반환: true = 제자리, false = u.dir 로 이동(바퀴·돌진 중엔 건드리지 않음), null = 기존 AI 모드(전투) 이동
    //  1) 돌진 노리기: 벽에 닿는 방향 32곳마다 (들어가는 자리·도는 방향 → 바퀴 끝나는 자리·시각 → 그때 상대 예상 위치로 돌진했을 때 맞는지) 를 계산, 맞을 만한 때만 벽으로 감
    //  2) 돌진 피하기: 상대가 바퀴를 돌면 끝나는 자리·시각을 계산해 끝나기 직전부터 돌진선과 수직으로 비킴. 이미 돌진 중이면 돌진선에서 수직으로 벗어남
    //  3) 바퀴 끊기: 상대가 바퀴 돌고 가까우면(W.beyCut 확률로 바퀴마다 정해짐) 상대 앞 경로로 가로막아 부딪힘
    //  그 밖: 벽에 닿지 않게(기존 전투 방향이 벽으로 가면 안쪽으로 꺾음) 기존 AI 모드 전투
    lapEta(b, u, S) { // u 가 바퀴 중: { T 끝날 때까지(초), a 끝나는 각, w 각속도, s 방향 }
      const C = b.stage.circle, L = u.beyLap, R = b.circleR() - 12 - u.pad, O = u.beyObs, rate = b.beyRate || 2;
      const w = O && O.w ? O.w : u.speed / R, rem = Math.max(0, TAU - L.acc), T = Math.max(0, Math.min(rem / w, (S.lapMax - L.t) / rate));
      return { T, a: L.a + L.s * w * T, w, s: L.s, R };
    },
    // 상대(바퀴·돌진 아님)의 T 초 뒤 위치 예상: 지금 방향·속도로 직진, 벽에 닿으면 그 자리에 멈춘 걸로
    foePos(b, e, T) {
      const C = b.stage.circle, R = b.circleR() - 12 - e.pad; let x = e.x, y = e.y;
      if (e.beyRush) { const k = Math.min(T, Math.max(0, (e.beyRush.d - Math.hypot(e.x - e.beyRush.sx, e.y - e.beyRush.sy)) / Math.max(1, e.speed))); x += Math.cos(e.dir) * e.speed * k; y += Math.sin(e.dir) * e.speed * k; }
      else if (!e.beyLap && !e.action) { const sp = e.speed; x += Math.cos(e.dir) * sp * T; y += Math.sin(e.dir) * sp * T; }
      const dx = x - C.cx, dy = y - C.cy, d = Math.hypot(dx, dy); if (d > R) { x = C.cx + dx / d * R; y = C.cy + dy / d * R; }
      return { x, y };
    },
    // t400u: 나선 돌기 — 기존 팽이 AI 가 전투(keepIn)로 넘기려는 때에만, 가끔(beySpiral 확률, beySpiralGap 간격) 가운데를 중심으로 돌기 시작.
    //  큰 반지름에서 시작해 beySpiralTime 초 동안 반지름이 줄며 안으로 돎. 목표 반지름이 beySpiralEnd 아래면 끝. 상대를 돌진·피하기·노리기·바퀴 끊기가 시작되면 바로 그만둠(그 판단이 먼저 반환).
    spiral(b, u, foe, Q, W, keepIn) {
      const P = W.beySpiral ?? 0.15, dur = W.beySpiralTime ?? 2.4; if (P <= 0) return keepIn();
      const C = b.stage.circle, R = b.circleR() - 12 - u.pad, sp = Math.max(60, u.speed);
      const hash = k => { let h = Math.imul(Math.floor(k) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
      const cx = C.cx, cy = C.cy, rx = u.x - cx, ry = u.y - cy, r = Math.hypot(rx, ry), end = W.beySpiralEnd ?? 34;
      let S = Q.spiral;
      if (S && (b.time >= S.end || r < end - 8 || (u.beyNoLap || 0) > b.time && false)) { Q.spiral = null; Q.spiralNext = b.time + (W.beySpiralGap ?? 1.6); S = null; }
      if (!S) {
        if (b.time < (Q.spiralNext || 0) || r < 60) return keepIn();
        const slot = Math.floor(b.time / 0.5);
        if (slot === Q.spiralSlot) return keepIn(); Q.spiralSlot = slot;
        if (hash(slot * 31 + u.team * 1013 + 7) >= P) return keepIn();
        const a = Math.atan2(ry, rx), s = Math.cos(a) * Math.sin(u.dir) - Math.sin(a) * Math.cos(u.dir) >= 0 ? 1 : -1; // 지금 도는 방향 유지
        S = Q.spiral = { t0: b.time, end: b.time + dur, r0: Math.min(r, R - 20), s };
      }
      const k = Math.min(1, (b.time - S.t0) / dur), rt = S.r0 + (end - S.r0) * k; // 목표 반지름
      const a = Math.atan2(ry, rx), err = Math.max(-1, Math.min(1, (r - rt) / 40)), phi = a + S.s * (Math.PI / 2 - err * 0.9); // 반지름이 크면 안쪽으로, 작으면 바깥쪽으로 비스듬히
      let tx = cx + Math.cos(a) * r + Math.cos(phi) * sp * 0.25, ty = cy + Math.sin(a) * r + Math.sin(phi) * sp * 0.25;
      const d = Math.hypot(tx - cx, ty - cy); if (d > R - 22) { tx = cx + (tx - cx) / d * (R - 22); ty = cy + (ty - cy) / d * (R - 22); } // 벽에 닿지 않게
      u.dir = Math.atan2(ty - u.y, tx - u.x); Q.mode = 'spiral'; return false;
    },
    aiSteer(b, u, e, A, W) {
      const S = b.bey && b.bey.S; if (!S || b.over || u.dead || u.summon) return null;
      if (u.beyLap || u.beyRush) return false; // 바퀴·돌진 중엔 방향을 건드리지 않음
      const C = b.stage.circle, R = b.circleR() - 12 - u.pad, Q = u.beyQ || (u.beyQ = { mode: '', q: null, next: 0, cutT: -9 });
      const foe = e && !e.dead && !e.hidden ? e : null, sp = Math.max(60, u.speed), ux = u.x - C.cx, uy = u.y - C.cy;
      const hurt = A && A.hurt || 0; Q.mode = ''; const prevQ = Q.q; Q.q = null;
      const hash = k => { let h = Math.imul(Math.floor(k) ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
      // 벽 쪽으로 가는 방향이면 안쪽으로 꺾음 (벽에 닿으면 바퀴가 시작되므로, 노릴 때만 닿게)
      const keepIn = () => {
        const k = A && A.k || 0; if (!k) return null; const a = (k - 1) * Math.PI / 4, vx = Math.cos(a), vy = Math.sin(a), d = Math.hypot(ux, uy) || 1, nx = ux / d, ny = uy / d;
        const ahead = Math.hypot(ux + vx * sp * 0.35, uy + vy * sp * 0.35); if (ahead < R - (W.beyWall ?? 14) || vx * nx + vy * ny <= 0) return null;
        let wx = vx - (vx * nx + vy * ny) * nx * 1.2 - nx * 0.3, wy = vy - (vx * nx + vy * ny) * ny * 1.2 - ny * 0.3; u.dir = Math.atan2(wy, wx); return false;
      };
      const free = !u.action && !u.blocked('blocksMove');
      if (!foe || !free) return null;
      if (hurt > (W.beySafe ?? 30)) return keepIn();
      const eRs = b.circleR() - 12 - foe.pad;
      // ---- 2) 돌진 피하기 ----
      let line = null; // { x0, y0, ang } 상대 돌진선
      if (foe.beyRush) line = { x0: foe.beyRush.sx, y0: foe.beyRush.sy, ang: foe.dir, left: foe.beyRush.d - Math.hypot(foe.x - foe.beyRush.sx, foe.y - foe.beyRush.sy) };
      else if (foe.beyLap) {
        const E = BEY.lapEta(b, foe, S), ex = C.cx + Math.cos(E.a) * E.R, ey = C.cy + Math.sin(E.a) * E.R;
        const gap = R - Math.hypot(ux, uy); // 벽까지 남은 거리: 가까우면 벽에 닿아 바퀴를 돌며 비킴 (바퀴 중엔 돌진 목표 자리에 없음)
        if (gap <= (W.beyWallDodge ?? 70) && gap > 0 && E.T < gap / sp + 0.12 && E.T > 0.04 && !(b.time < (u.beyNoLap || 0))) { u.dir = Math.atan2(uy, ux); Q.mode = 'dodge'; Q.dodgeT = b.time; return false; }
        if (E.T < (W.beyDodgeT ?? 0.15)) line = { x0: ex, y0: ey, ang: Math.atan2(u.y - ey, u.x - ex), left: 1e9, early: true };
        else if (W.beyFar ?? 1) { // 바퀴가 끝나는 자리에서 멀어짐 (돌진 거리가 길수록 비킬 시간이 늚). 벽 가까이는 가지 않음
          const ax = u.x - ex, ay = u.y - ey, al = Math.hypot(ax, ay) || 1, nxp = ux + ax / al * sp * 0.3, nyp = uy + ay / al * sp * 0.3;
          if (Math.hypot(nxp, nyp) < R - 30) { u.dir = Math.atan2(ay, ax); Q.mode = 'far'; return false; }
        }
      }
      if (line) {
        const lx = Math.cos(line.ang), ly = Math.sin(line.ang), rx = u.x - line.x0, ry = u.y - line.y0, along = rx * lx + ry * ly, cr = rx * ly - ry * lx;
        if (along > -20 && along < line.left + 30 && Math.abs(cr) < (W.beyDodgeW ?? 60)) {
          let sg = Math.abs(cr) < 3 ? (ux * ly - uy * lx > 0 ? 1 : -1) : (cr > 0 ? -1 : 1); // 이미 한쪽이면 그쪽으로 더 벗어남, 정중앙이면 안쪽 방향
          const px = -ly * sg, py = lx * sg; if (Math.hypot(ux + px * sp * 0.4, uy + py * sp * 0.4) > R - 8) sg = -sg;
          u.dir = Math.atan2(lx * sg, -ly * sg); Q.mode = 'dodge'; Q.dodgeT = b.time; return false;
        }
        return keepIn();
      }
      const dF = Math.hypot(foe.x - u.x, foe.y - u.y);
      // ---- 3) 바퀴 끊기 ---- (상대가 지나갈 자리 한 곳을 정해 먼저 가서 기다림: 바퀴 한 번에 한 곳만, 다시 고르지 않음)
      if (foe.beyLap && foe.beyObs && (W.beyCut ?? 0.25) > 0) {
        const E = BEY.lapEta(b, foe, S), L = foe.beyLap, O = foe.beyObs;
        if (Q.cutLap !== O.t0 && b.time > Q.cutT + (W.beyCutGap ?? 2.5) && hash(O.t0 * 1000 + u.team * 7) < (W.beyCut ?? 0.25) && dF < (W.beyCutR ?? 130)) {
          for (let tau = 0.1; tau < E.T - 0.05; tau += 0.05) {
            const a = L.a + L.s * E.w * tau, px = C.cx + Math.cos(a) * (E.R - 24), py = C.cy + Math.sin(a) * (E.R - 24);
            if (Math.hypot(px - u.x, py - u.y) <= sp * tau * 0.8) { Q.cutLap = O.t0; Q.cutX = { a, px, py, s: L.s }; Q.cutT = b.time; break; }
          }
        }
        if (Q.cutLap === O.t0 && Q.cutX) { // 정한 자리로 가서 기다림 (상대가 이미 지나갔으면 포기)
          const X = Q.cutX, ahead = Math.atan2(Math.sin(L.a - X.a), Math.cos(L.a - X.a)) * X.s; // > 0: 상대가 이미 그 자리를 지남
          if (ahead < 0.35 && E.T > 0.05) { if (Math.hypot(X.px - u.x, X.py - u.y) > 6) u.dir = Math.atan2(X.py - u.y, X.px - u.x); Q.mode = 'cut'; return Math.hypot(X.px - u.x, X.py - u.y) <= 6 ? true : false; }
        }
      }
      if (foe.beyLap) return BEY.spiral(b, u, foe, Q, W, keepIn);
      // ---- 1) 돌진 노리기 ----
      if (b.time < (u.beyNoLap || 0) || b.time - (u.beyCharge || -9) < 0.3 || b.time < Q.next) { if (prevQ) { Q.q = prevQ; Q.mode = 'wall'; u.dir = Math.atan2(prevQ.y - u.y, prevQ.x - u.x); return false; } return BEY.spiral(b, u, foe, Q, W, keepIn); }
      Q.next = b.time + 0.1;
      let best = null; const spL = u.speed / (1 + u.boost) * (1 + S.lapBoost), spR = u.speed / (1 + u.boost) * (1 + S.chargeBoost + 0.5), rate = b.beyRate || 2;
      const w = spL * 0.998 / R, Tlap = Math.min(TAU / w, S.lapMax / rate), dA = w * Tlap, hitR = W.beyHit ?? 24;
      for (let i = 0; i < 32; i++) {
        const a = i * TAU / 32, vx = Math.cos(a), vy = Math.sin(a), bq = ux * vx + uy * vy, cq = ux * ux + uy * uy - R * R; if (cq >= 0) continue;
        const t = -bq + Math.sqrt(bq * bq - cq), ex = ux + vx * t, ey = uy + vy * t, tArr = t / sp; // 벽에 닿는 자리
        const s = (ex * vy - ey * vx) >= 0 ? 1 : -1, a0 = Math.atan2(ey, ex), a1 = a0 + s * dA, px = C.cx + Math.cos(a1) * R, py = C.cy + Math.sin(a1) * R, Tend = tArr + Tlap;
        const pe = BEY.foePos(b, foe, Tend), d = Math.hypot(pe.x - px, pe.y - py), tr = Math.min(1.2, d / spR); let md = 1e9;
        for (let k = 0; k <= 8; k++) { const f = k / 8, fp = BEY.foePos(b, foe, Tend + tr * f), rx = px + (pe.x - px) * f, ry = py + (pe.y - py) * f; md = Math.min(md, Math.hypot(fp.x - rx, fp.y - ry)); }
        const sc = -md - Tend * (W.beyTime ?? 6) + (Q.lastE === i ? 6 : 0);
        if (md < hitR && (!best || sc > best.sc)) best = { sc, x: C.cx + ex + vx * 6, y: C.cy + ey + vy * 6, i, md, Tend };
      }
      Q.lastE = best ? best.i : -1;
      if (best) { Q.q = { x: best.x, y: best.y }; Q.mode = 'wall'; u.dir = Math.atan2(best.y - u.y, best.x - u.x); return false; }
      return BEY.spiral(b, u, foe, Q, W, keepIn);
    },
    floor(x, st) {
      if (!st.bey) return;
      const A = AR, C = st.circle;
      x.fillStyle = '#1a1c24'; x.fillRect(A.x, A.y, A.w, A.h);
      for (let j = 0; j < A.h; j += 12) for (let i = (j / 12) % 2 * 12; i < A.w; i += 24) { x.fillStyle = '#20232c'; x.fillRect(A.x + i, A.y + j, 12, 12); }
      const R = C.r0;
      // 볼(그릇) 단계: 바깥 테두리 → 안쪽으로 밝아짐 (픽셀 원)
      const rings = [[R + 10, '#5a5e6c'], [R + 6, '#8a90a0'], [R + 2, '#3a3e4a'], [R - 6, '#4a4f5e'], [R - 34, '#555a6a'], [R - 70, '#5e6474'], [R - 104, '#68707f'], [28, '#7a8292']];
      for (const [r, col] of rings) { x.fillStyle = col; for (let yy = -r; yy <= r; yy += 2) { const w = Math.floor(Math.sqrt(r * r - yy * yy) / 2) * 2; x.fillRect(C.cx - w, C.cy + yy, w * 2, 2); } }
      x.fillStyle = '#c8ccd8'; for (let k = 0; k < 48; k++) { const a = k / 48 * TAU; x.fillRect(Math.round(C.cx + Math.cos(a) * (R + 4)) - 1, Math.round(C.cy + Math.sin(a) * (R + 4)) - 1, 2, 2); } // 리벳
      x.fillStyle = 'rgba(255,255,255,0.08)'; for (let k = 0; k < 6; k++) { const a = k / 6 * TAU; for (let r = 30; r < R - 8; r += 3) x.fillRect(Math.round(C.cx + Math.cos(a) * r), Math.round(C.cy + Math.sin(a) * r), 2, 2); } // 홈
      x.fillStyle = '#ffd860'; x.fillRect(C.cx - 3, C.cy - 3, 6, 6); x.fillStyle = '#e04a3a'; x.fillRect(C.cx - 1, C.cy - 1, 2, 2);
      x.fillStyle = '#e04a3a'; x.font = `bold 11px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('LET IT RIP!', 180, A.y + 14);
    },
  };
  // 벽(원형 테두리) 접촉 → 외곽 한 바퀴 → 상대(그 순간 위치)로 직선 돌진
  const _cw = P.circleWall;
  P.circleWall = function (u) {
    if (!this.bey) return _cw.call(this, u);
    const C = this.stage.circle; if (!C || u.dead) return;
    const R = this.circleR() - 12 - u.pad, dx = u.x - C.cx, dy = u.y - C.cy, d = Math.hypot(dx, dy) || 0.01;
    const L = u.beyLap;
    if (L) {
      if (!BEY.lapOk(this, u)) { u.beyLap = null; return _cw.call(this, u); }
      const a = Math.atan2(dy, dx);
      u.x = C.cx + Math.cos(a) * R; u.y = C.cy + Math.sin(a) * R;
      const da = Math.atan2(Math.sin(a - L.a), Math.cos(a - L.a)); if (da * L.s > 0) L.acc += Math.abs(da); L.a = a; L.t += 1 / 60;
      u.dir = fixAngle(a + L.s * (Math.PI / 2 + 0.06)); u.boost = Math.max(u.boost, this.bey.S.lapBoost);
      if (Math.random() < 0.5) this.parts.push({ x: u.x + rand(-3, 3), y: u.y + rand(-2, 2), vx: rand(-30, 30), vy: rand(-40, -10), life: 0.3, max: 0.3, color: Math.random() < 0.5 ? '#ffd860' : '#ffffff', size: 1.5 });
      if (L.acc >= TAU || L.t > this.bey.S.lapMax) { // 한 바퀴 완료 → 돌진 방향 고정 (비유도)
        u.beyLap = null; const e = this.enemy(u);
        if (e && !e.dead) u.dir = Math.atan2(e.y - u.y, e.x - u.x); else u.dir = Math.atan2(-dy, -dx);
        u.beyRush = { sx: u.x, sy: u.y, d: e && !e.dead ? Math.hypot(e.x - u.x, e.y - u.y) : R, t: 0 }; u.beyBusy = true;
        u.boost = Math.max(u.boost, this.bey.S.chargeBoost); u.beyCharge = this.time;
        this.ring(u.x, u.y, 3, 20, 0.25, '#ffd860'); this.text(u.x, u.y - 54, '돌진!', '#ffd860', 9); this.lastBeyCharge = (this.lastBeyCharge || 0) + 1;
      }
      return;
    }
    if (d < R - 0.5) return;
    if (!BEY.lapOk(this, u) || this.time - (u.beyCharge || -9) < 0.15 || this.time < (u.beyNoLap || 0)) return _cw.call(this, u);
    const nx = dx / d, ny = dy / d, vx = Math.cos(u.dir), vy = Math.sin(u.dir), cross = nx * vy - ny * vx;
    u.x = C.cx + nx * R; u.y = C.cy + ny * R;
    u.beyLap = { a: Math.atan2(dy, dx), acc: 0, s: cross >= 0 ? 1 : -1, t: 0 }; u.beyBusy = true;
    u.dir = fixAngle(u.beyLap.a + u.beyLap.s * (Math.PI / 2 + 0.06));
    this.dust(u.x, u.y); this.ring(u.x, u.y, 2, 12, 0.2, '#ffd860'); playSfx('wall'); this.lastBeyLap = (this.lastBeyLap || 0) + 1;
  };

  // 팽이끼리 부딪히면 외곽 회전 중단 (튕겨 나감)
  const _col = P.collide;
  P.collide = function (a, c) {
    const hit = this.bey && !a.airborne && !c.airborne && Math.hypot(a.x - c.x, a.y - c.y) < 15 * (a.size + c.size);
    const kb = hit && !a.summon && !c.summon && a.team !== c.team ? BEY.kbInfo(a, c) : null; // t401u: 부딪히기 전 속도로 튕김 계산
    const r = _col.call(this, a, c);
    if (hit) for (const u of [a, c]) { u.beyLap = null; u.beyRush = null; u.beyBusy = false; u.beyNoLap = this.time + 0.6; } // 충돌 직후 0.6초는 일반 반사
    if (kb) BEY.kbApply(this, a, c, kb);
    return r;
  };
  STAGE_HOOKS.push(CLAW, BEY);
  window.StageExt5 = { CLAW, BEY };
})();

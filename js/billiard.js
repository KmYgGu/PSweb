/* =========================================================
 * 당구장 (8볼 포켓볼) 스테이지 (STAGE_HOOKS)
 *  - 당구대 위에서 싸움. 공 16개 (1~7 단색, 9~15 줄무늬, 8 검은 공, 흰 공)
 *  - 흰 공만 캐릭터와 부딪힘: 몸으로 닿거나 공격(이펙트·투사체)에 맞으면 (공격력·이동속도에 비례) 굴러감. 빠른 흰 공에 맞으면 피해 + 넉백
 *  - 다른 공은 캐릭터·공격과 상관없이 흰 공/다른 공에 맞아야만 움직임 (완전 탄성에 가까운 충돌, 쿠션 반사, 마찰 작음)
 *  - 포켓에 들어간 공 = 마지막으로 흰 공을 친 캐릭터의 것. 처음 단색/줄무늬를 넣은 팀이 그 그룹, 상대는 다른 그룹. 상대 그룹 공을 넣으면 상대 공으로 인정
 *  - 흰 공이 빠지면(스크래치) 빈자리에 다시 놓고 마지막에 친 캐릭터 체력 조금 감소. 캐릭터가 포켓에 빠지면 체력 조금 감소 + 무작위 위치에서 다시 등장
 *  - 8번: 그룹 정하기 전(브레이크)에 들어가면 제자리로. 자기 공을 다 넣기 전에 넣으면 즉시 패배, 다 넣고 넣으면 승리 (같은 샷에 흰 공도 빠지면 패배). KO 도 승리
 *  - 공격 판정 공유는 js/stages5.js 의 FX_HOOKS (onFx). 난수는 step 안에서만 (리플레이 시드), 그리기에는 난수 없음
 * ========================================================= */
(() => {
  const TAU = Math.PI * 2, FONT = '"Galmuri11", "Malgun Gothic", sans-serif';
  const sys = (b, t) => b.hooks.onSystem && b.hooks.onSystem(t);
  const steer = (u, ang, rate, dt) => { const d = Math.atan2(Math.sin(ang - u.dir), Math.cos(ang - u.dir)); u.dir = fixAngle(u.dir + clamp(d, -rate * dt, rate * dt)); };
  const canSteer = u => !u.dead && !u.action && !u.airborne && !u.push && !u.pull && !u.ghostChain && !u.climb && !u.blocked('blocksMove') && !u.blocked('blocksAct');
  const segDist = (px, py, x1, y1, x2, y2) => { const vx = x2 - x1, vy = y2 - y1, L2 = vx * vx + vy * vy || 1, t = clamp(((px - x1) * vx + (py - y1) * vy) / L2, 0, 1); return [Math.hypot(px - (x1 + vx * t), py - (y1 + vy * t)), x1 + vx * t, y1 + vy * t]; };
  const hpBase = u => u.def.duelist ? u.maxHp / (window.DUEL_LP_SCALE || 1) : u.maxHp;
  const TN = t => t ? '2P' : '1P';
  const GN = { solid: '단색', stripe: '줄무늬' };
  const grpOf = n => n === 0 || n === 8 ? null : n < 8 ? 'solid' : 'stripe';
  const bodyR = u => 11 + (u.pad || 0);
  const outOf = u => u && u.bilOut;
  const GUIDE = 84, GUIDE_LEN = 480;
  // 몸통으로 쳤을 때와 같은 방향: 돌진·넉백은 캐릭터→공, 걷기는 공 방향 70% + 바라보는 방향 30% (표시용, 난수 없음)
  const cueHitAng = (u, C) => {
    const dx = C.x - u.x, dy = C.y - (u.y - 2), d = Math.hypot(dx, dy) || 1, nx = dx / d, ny = dy / d;
    const a = u.action, rush = a && (['dash', 'chase', 'charge', 'combo'].includes(a.type) || a.trail);
    if (u.push || rush) return Math.atan2(ny, nx);
    const mx = nx * 0.7 + Math.cos(u.dir) * 0.3, my = ny * 0.7 + Math.sin(u.dir) * 0.3;
    return Math.atan2(my, mx);
  };
  const dashSeg = (ctx, x1, y1, x2, y2, on, off) => {
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy); if (L < 0.5) return;
    const ux = dx / L, uy = dy / L; let t = 0, draw = true;
    while (t < L) {
      const n = Math.min(draw ? on : off, L - t);
      if (draw) { ctx.beginPath(); ctx.moveTo(x1 + ux * t, y1 + uy * t); ctx.lineTo(x1 + ux * (t + n), y1 + uy * (t + n)); ctx.stroke(); }
      t += n; draw = !draw;
    }
  };
  const paintRing = (ctx, x, y, r0, r1, col) => {
    const cx = Math.round(x), cy = Math.round(y), R = Math.ceil(r1) + 1;
    ctx.fillStyle = col;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const d = Math.hypot(i, j); if (d >= r0 && d < r1 + 0.55) ctx.fillRect(cx + i, cy + j, 1, 1); }
  };

  if (!STATUS_DEFS.bilOut) STATUS_DEFS.bilOut = { name: '재등장', color: '#ffe27a', blocksMove: true, blocksAct: true, onApply(u) { u.action = null; u.push = null; u.pull = null; } };


  STAGE_DEFS.billiard = {
    name: '당구장', desc: '흰공을 공격해서 여러 공을 넣어보세요!', theme: 'billiard',
    // table: 쿠션 안쪽(공이 구르는 면). r: 공 반지름. cap: 포켓 흡입 반경 (모서리/옆)
    // fric: 속도 비례 감속(/초), roll: 일정 감속(px/s²), rollSlow/slow: 저속(slow 미만) 추가 감속, stop: 이하면 정지, rest: 쿠션 반발, ballE: 공끼리 반발
    // kick: 흰 공 치는 힘 = base + 공격력 × atk + 이동속도 × spd (× 공격 배율, 몸으로 닿으면 × body), max 상한
    // hit: 흰 공이 캐릭터를 칠 때 (상대 속도 min 이상) 피해 = min(cap, (속도 − min) × k + base), 넉백 = kb0 + 속도 × kb (dur 초)
    // fall: 캐릭터 포켓 낙하 피해(최대 체력 비율)·발 판정 반경 (r 걸어서 / push 넉백 중)·wait 사라진 뒤 blink 초 깜빡이며 재등장·그다음 imm 초 무적·AI 회피 거리, scratch: 스크래치 피해, ann: 안내 시간
    billiard: { table: { L: 24, R: 336, T: 132, B: 518 }, r: 13, cap: { corner: 20, side: 18 }, fric: 0.08, roll: 6, rollSlow: 32, slow: 70, stop: 12, rest: 0.93, ballE: 0.985,
      kick: { base: 140, atk: 11, spd: 1.8, body: 0.7, max: 1800 }, hit: { min: 280, k: 0.035, base: 6, cap: 80, kb0: 200, kb: 0.42, dur: 0.3, cd: 0.45 },
      fall: { k: 0.05, r: 6, push: 12, imm: 2.5, avoid: 34, wait: 1.0, blink: 1.0 }, scratch: { k: 0.03, delay: 0.6 }, ann: 1.5, win8: 0.9,
      ai: { cue: 0.7, turn: 5.5, dur: [1.6, 3.2] } },
    spawns: [{ x: 180, y: 188 }, { x: 180, y: 486 }],
  };
  const S0 = STAGE_DEFS.billiard.billiard, TB = S0.table, MID = (TB.T + TB.B) / 2;
  const POCKETS = [[TB.L + 2, TB.T + 2, 'c'], [TB.R - 2, TB.T + 2, 'c'], [TB.L - 2, MID, 's'], [TB.R + 2, MID, 's'], [TB.L + 2, TB.B - 2, 'c'], [TB.R - 2, TB.B - 2, 'c']]; // 흡입 중심 (그림은 조금 바깥: HOLE)
  const HOLE = P => P[2] === 'c' ? [P[0] + (P[0] < 180 ? -4 : 4), P[1] + (P[1] < MID ? -4 : 4), 16] : [P[0] + (P[0] < 180 ? -4 : 4), P[1], 15];

  // ---------- 공 그림 (미리 렌더) ----------
  // SPR=27, r=13: 처음(15, r=7)보다 크고 t380u(39, r=19)보다 작음. 27px 공은 5×7 번호. HUD 는 13px 전용 그림
  const SPR = 27, HUD = 13;
  const COLS = { 1: '#f2c230', 2: '#2a5ad0', 3: '#d8342c', 4: '#7a2aa8', 5: '#f07a1a', 6: '#1a9040', 7: '#8a2a1a', 8: '#1a1a20' };
  const DIG5 = { // 5×7
    0: '.111.1...11...11...11...11...1.111.', 1: '..1...11....1....1....1....1...111.',
    2: '.111.1...1....1..11..1...1....11111', 3: '.111.'+'1...1'+'....1'+'.111.'+'....1'+'1...1'+'.111.',
    4: '1...11...11...111111....1....1....1', 5: '111111....1....1111.....11...1.111.',
    6: '.111.1...11....1111.1...11...1.111.', 7: '11111....1...1...1....1....1....1..',
    8: '.111.1...11...1.111.1...11...1.111.', 9: '.111.1...11...1.1111....11...1.111.',
  };
  const DIG3 = { 0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111' };
  const shadeC = (hex, k) => { const n = parseInt(hex.slice(1), 16), f = c => clamp(Math.round(c * k), 0, 255); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; };
  const sprC = {}, hudC = {};
  function paintBall(x, sz, n) {
    const c0 = (sz - 1) / 2, R = sz / 2, base = n === 0 ? '#f4f2ea' : COLS[n > 8 ? n - 8 : n], stripe = n > 8;
    const band = Math.round(sz * 0.23), edge = R - 1.15, rim = R - 0.35;
    for (let j = 0; j < sz; j++) for (let i = 0; i < sz; i++) {
      const dx = i - c0, dy = j - c0, d = Math.hypot(dx, dy); if (d > rim) continue;
      let col = stripe ? (Math.abs(dy) <= band ? base : '#f4f2ea') : base;
      const lit = (dx + dy) / (sz * 0.7);
      let k = 1 - Math.max(0, lit) * 0.38 + Math.max(0, -lit) * 0.12;
      if (d > edge) k *= 0.62;
      x.fillStyle = shadeC(col, k); x.fillRect(i, j, 1, 1);
    }
    if (n > 0) {
      const big = sz >= 24, cr = big ? 8 : 4, cx = Math.round(c0), cy = Math.round(c0);
      x.fillStyle = '#f8f6ee';
      for (let j = -cr; j <= cr; j++) for (let i = -cr; i <= cr; i++) if (i * i + j * j <= cr * cr + (big ? 3 : 1)) x.fillRect(cx + i, cy + j, 1, 1);
      x.fillStyle = '#16161c';
      const s = String(n);
      if (big) { // 5×7 숫자, 두 자리는 가는 1 + 5×7
        if (s.length === 1) { const g = DIG5[s], ox = cx - 2, oy = cy - 3; for (let k = 0; k < 35; k++) if (g[k] === '1') x.fillRect(ox + k % 5, oy + (k / 5 | 0), 1, 1); }
        else { const g = DIG5[s[1]], ox = cx - 4, oy = cy - 3; x.fillRect(ox + 1, oy, 1, 7); x.fillRect(ox, oy + 1, 1, 1); for (let k = 0; k < 35; k++) if (g[k] === '1') x.fillRect(ox + 4 + k % 5, oy + (k / 5 | 0), 1, 1); }
      } else {
        if (s.length === 1) { const g = DIG3[s], ox = cx - 1, oy = cy - 2; for (let k = 0; k < 15; k++) if (g[k] === '1') x.fillRect(ox + k % 3, oy + (k / 3 | 0), 1, 1); }
        else { const g = DIG3[s[1]], ox = cx - 3, oy = cy - 2; x.fillRect(ox + 1, oy, 1, 5); for (let k = 0; k < 15; k++) if (g[k] === '1') x.fillRect(ox + 3 + k % 3, oy + (k / 3 | 0), 1, 1); }
      }
    }
    const hx = Math.round(sz * 0.22), hy = Math.round(sz * 0.22);
    x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(hx, hy, sz >= 24 ? 3 : 2, 1); x.fillRect(hx, hy + 1, sz >= 24 ? 2 : 1, 1);
  }
  function ballSpr(n) {
    if (sprC[n]) return sprC[n];
    const c = document.createElement('canvas'); c.width = c.height = SPR; const x = c.getContext('2d');
    paintBall(x, SPR, n); return (sprC[n] = c);
  }
  function hudSpr(n) {
    if (hudC[n]) return hudC[n];
    const c = document.createElement('canvas'); c.width = c.height = HUD; const x = c.getContext('2d');
    paintBall(x, HUD, n); return (hudC[n] = c);
  }

  // ---------- 규칙·물리 ----------
  const BIL = {
    match: st => !!st.billiard,
    init(b) {
      const S = b.stage.billiard; if (!S) return;
      const mains = b.u.filter(u => !u.summon), side = Math.random() < 0.5 ? 0 : 1;
      const me = mains.find(u => u.team === side) || b.u[0];
      const dir = side === 0 ? 1 : -1, r = S.r, sp = 2 * r + 1.6, dy = sp * 0.866;
      const apexY = MID - dir * 2 * dy; // 꼭짓점이 흰 공 쪽
      const slots = []; for (let i = 0; i < 5; i++) for (let j = 0; j <= i; j++) slots.push([180 + (j - i / 2) * sp + rand(-0.7, 0.7), apexY + dir * i * dy + rand(-0.5, 0.5), i, j]); // 살짝 흐트러진 랙 (브레이크가 고르게 퍼지게)
      const solids = [1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5), stripes = [9, 10, 11, 12, 13, 14, 15].sort(() => Math.random() - 0.5);
      const corner = Math.random() < 0.5, nums = new Array(15);
      slots.forEach((s, k) => { if (s[2] === 2 && s[3] === 1) nums[k] = 8; else if (s[2] === 4 && s[3] === 0) nums[k] = corner ? solids.pop() : stripes.pop(); else if (s[2] === 4 && s[3] === 4) nums[k] = corner ? stripes.pop() : solids.pop(); });
      const rest = [...solids, ...stripes].sort(() => Math.random() - 0.5); slots.forEach((s, k) => { if (nums[k] == null) nums[k] = rest.pop(); });
      const balls = slots.map((s, k) => ({ n: nums[k], x: s[0], y: s[1], vx: 0, vy: 0, st: 'on', roll: 0, sink: null }));
      let cx = clamp(180 + rand(-40, 40), TB.L + r + 16, TB.R - r - 16);
      const cy = clamp(apexY - dir * (2 * r + 16), TB.T + r + 8, TB.B - r - 8); // 랙 꼭짓점 앞, 캐릭터는 짧은 쿠션 쪽 스폰
      const cue = { n: 0, x: cx, y: cy, vx: 0, vy: 0, st: 'on', roll: 0, sink: null };
      balls.unshift(cue);
      b.bil = { S, balls, cue, foot: { x: 180, y: MID }, grp: [null, null], last: null, hitT: -9, kickT: -9, lastSpd: 0, shot: { cueIn: false }, pend: null, respawnT: null,
        ann: { t: 0, dur: 2.6, big: '포켓볼!', sub: '흰공을 공격해서 여러 공을 넣어보세요!', col: '#ffe27a' }, sinks: [], sfxT: -1, t0: null, side };
      b.u.forEach(u => { u.bilAI = { mode: 'free', t: rand(0.5, 1.5) }; u.bilImm = 0; u.bilHitT = -9; u.bilBumpT = -9; });
      Object.assign(b.stats, { bilKicks: 0, bilPots: 0, bilScratch: 0, bilFalls: 0, bilCueHits: 0 });
    },
    power(D, a, mult) { const K = D.S.kick; return (K.base + (a ? a.st.atk * K.atk + a.speed * K.spd : 300)) * mult; },
    kick(b, ang, spd, actor) {
      const D = b.bil, C = D.cue; if (!C || C.st !== 'on' || b.over) return;
      if (actor && BIL.aiHold8(b, D, actor, ang)) { b.stats.bilAiHold8 = (b.stats.bilAiHold8 || 0) + 1; return; } // t391u: 당구 AI 유닛이 8번을 건드릴 방향이면 흰 공을 치지 않음 (공격·투사체·몸통 모두)
      if (b.time - D.kickT < 0.06 && spd <= D.lastSpd) return; // 같은 공격의 중복 이펙트
      spd = Math.min(spd, D.S.kick.max);
      C.vx = Math.cos(ang) * spd + C.vx * 0.15; C.vy = Math.sin(ang) * spd + C.vy * 0.15;
      D.kickT = b.time; D.lastSpd = spd;
      if (actor) { if (actor !== D.last || b.time - D.hitT > 0.3) D.shot = { cueIn: false }; D.last = actor; D.hitT = b.time; }
      b.stats.bilKicks++;
      b.ring(C.x, C.y, 2, 12, 0.18, '#ffffff'); if (b.time - D.sfxT > 0.08) { D.sfxT = b.time; playSfx('wall'); }
    },
    onFx(b, g) {
      const D = b.bil; if (!D || b.over) return;
      const C = D.cue; if (!C || C.st !== 'on') return;
      let d, qx = g.x, qy = g.y;
      if (g.kind === 'streak') [d, qx, qy] = segDist(C.x, C.y, g.x, g.y, g.x2, g.y2);
      else d = Math.hypot(C.x - g.x, (C.y - g.y) * 1.15);
      if (d > g.r + D.S.r + 3) return;
      const a = g.actor;
      let ang = d > 2 ? Math.atan2(C.y - qy, C.x - qx) : a ? Math.atan2(C.y - a.y, C.x - a.x) : rand(0, TAU);
      if (g.kind === 'streak' && d <= 4) ang = Math.atan2(g.y2 - g.y, g.x2 - g.x);
      BIL.kick(b, ang + rand(-0.06, 0.06), BIL.power(D, a, g.mult), a);
    },
    freeSpot(b, D, pad, who) {
      const ok = (x, y) => {
        if (POCKETS.some(P => Math.hypot(x - P[0], y - P[1]) < 40)) return false;
        if (D.balls.some(o => o.st === 'on' && Math.hypot(o.x - x, o.y - y) < pad)) return false;
        if (b.u.some(u => u !== who && !u.dead && !outOf(u) && Math.hypot(u.x - x, u.y - y) < pad + 6)) return false;
        return true;
      };
      for (let i = 0; i < 80; i++) {
        const x = rand(TB.L + 36, TB.R - 36), y = rand(TB.T + 36, TB.B - 36);
        if (ok(x, y)) return { x, y };
      }
      for (let rad = 8; rad <= 80; rad += 8) {
        for (let a = 0; a < 16; a++) {
          const x = 180 + Math.cos(a * TAU / 16) * rad, y = MID + Math.sin(a * TAU / 16) * rad;
          if (x > TB.L + 36 && x < TB.R - 36 && y > TB.T + 36 && y < TB.B - 36 && ok(x, y)) return { x, y };
        }
      }
      return { x: 180, y: MID };
    },
    left(D, t) { const g = D.grp[t]; if (!g) return 7; return D.balls.filter(o => grpOf(o.n) === g && o.st === 'on').length; },
    ann(D, big, sub, col, dur) { D.ann = { t: 0, dur: dur || D.S.ann, big, sub, col }; },
    pocket(b, ball, P) {
      const D = b.bil; ball.st = 'sink'; ball.sink = { x: P[0], y: P[1], t: 0, x0: ball.x, y0: ball.y }; ball.vx = ball.vy = 0;
      b.ring(P[0], P[1], 3, 16, 0.3, ball.n === 0 ? '#ffffff' : ball.n === 8 ? '#9aa0b0' : COLS[ball.n > 8 ? ball.n - 8 : ball.n]);
      if (b.over) return;
      const who = D.last, t = who ? who.team : null, nm = who ? who.def.name : '?';
      if (ball.n === 0) { // 스크래치
        b.stats.bilScratch++; D.shot.cueIn = true; D.respawnT = b.time + D.S.scratch.delay;
        if (D.pend) { const L = D.pend.team; D.pend = null; BIL.finish(b, 1 - L, `${TN(L)} 8번과 함께 흰 공도 빠짐 (반칙)`); BIL.ann(D, '반칙!', `8번 + 흰 공 → ${TN(1 - L)} 승리`, '#ff8a7a', 2.2); return; }
        let dmg = 0; if (who && !who.dead && !who.summon) { dmg = Math.round(hpBase(who) * D.S.scratch.k); b.damage(who, who, dmg, { sure: true, noCrit: true, selfHit: true, element: 'blunt', color: '#ffd0a0' }); }
        BIL.ann(D, '스크래치!', who ? `${nm} 체력 -${dmg} · 흰 공 다시 놓음` : '흰 공 다시 놓음', '#e0e6f4');
        sys(b, `스크래치! 흰 공이 포켓에 빠졌습니다${who ? ` (${nm} 체력 감소)` : ''}`);
        return;
      }
      b.stats.bilPots++;
      if (D.aiShot && D.aiShot.n === ball.n && D.aiShot.u === who && b.time - D.aiShot.t < 8) { b.stats.bilAiMade = (b.stats.bilAiMade || 0) + 1; D.aiShot = null; } // 통계: AI 가 노린 공이 들어감
      if (ball.n === 8) {
        if (t == null || (!D.grp[0] && !D.grp[1])) { // 브레이크·그룹 미정: 제자리로
          ball.respot = true; BIL.ann(D, '8번 볼!', '그룹 정하기 전 → 제자리로', '#c8d0e0'); sys(b, '8번 볼이 들어갔지만 그룹이 정해지기 전이라 제자리로 돌아갑니다.'); return;
        }
        if (BIL.left(D, t) > 0) { BIL.finish(b, 1 - t, `${nm}이(가) 8번을 너무 일찍 넣음`); BIL.ann(D, '8번 반칙!', `${nm} 자기 공이 남아 있음 → ${TN(1 - t)} 승리`, '#ff8a7a', 2.2); sys(b, `반칙! ${nm}이(가) 자기 공을 다 넣기 전에 8번을 넣었습니다.`); return; }
        if (D.shot.cueIn) { BIL.finish(b, 1 - t, `${nm} 8번과 함께 흰 공도 빠짐 (반칙)`); BIL.ann(D, '반칙!', `8번 + 흰 공 → ${TN(1 - t)} 승리`, '#ff8a7a', 2.2); return; }
        D.pend = { team: t, at: b.time }; BIL.ann(D, '8번 볼 IN!', `${nm} — 흰 공만 살아남으면 승리!`, '#ffe27a', 2.2); sys(b, `${nm}이(가) 8번을 넣었습니다!`); return;
      }
      const g = grpOf(ball.n);
      if (t != null && !D.grp[0] && !D.grp[1]) {
        D.grp[t] = g; D.grp[1 - t] = g === 'solid' ? 'stripe' : 'solid';
        BIL.ann(D, `${ball.n}번 볼 IN!`, `${TN(t)} ${GN[D.grp[t]]} · ${TN(1 - t)} ${GN[D.grp[1 - t]]} 결정!`, TEAM_COL[t]);
        sys(b, `${nm}이(가) ${ball.n}번을 넣어 ${TN(t)} = ${GN[D.grp[t]]}, ${TN(1 - t)} = ${GN[D.grp[1 - t]]}`);
        return;
      }
      const owner = D.grp[0] === g ? 0 : D.grp[1] === g ? 1 : null;
      if (owner == null) { BIL.ann(D, `${ball.n}번 볼 IN!`, `${nm}`, '#ffe27a'); return; }
      const own = owner === t;
      BIL.ann(D, `${ball.n}번 볼 IN!`, own ? `${nm} → ${TN(owner)} 남은 공 ${BIL.left(D, owner)}` : `${nm}의 실수 → ${TN(owner)} 공 인정 (남은 ${BIL.left(D, owner)})`, own ? TEAM_COL[owner] : '#c8d0e0');
      sys(b, `${ball.n}번 볼 포켓인! ${own ? '' : '(상대 공) '}${TN(owner)} 남은 공 ${BIL.left(D, owner)}`);
      if (BIL.left(D, owner) === 0) sys(b, `${TN(owner)} 자기 공을 모두 넣었습니다. 이제 8번!`);
    },
    finish(b, team, why) {
      if (b.over) return;
      const D = b.bil, w = b.teamBest(team);
      b.over = true; b.winner = w; b.endType = 'pool';
      b.resultText = label => { const m = b.u.filter(o => o.team === team && !o.summon); return `${m.map(label).join(' & ')} 승리! (${why})`; };
      b.u.forEach(o => { if (!o.dead) b.say(o, o.team === team ? 'win' : 'lose'); });
      b.hitstop(0.2); b.shake(2);
    },
    cueBody(b, D, C) {
      const S = D.S, r = S.r;
      if (!C || C.st !== 'on' || b.over) return;
      for (const u of b.u) {
        if (u.dead || u.airborne || u.hidden || u.noDraw || outOf(u)) continue;
        const R0 = 11 + u.pad + r, dx = C.x - u.x, dy = C.y - (u.y - 2), d = Math.hypot(dx, dy);
        if (d >= R0 || d < 1e-3) continue;
        const nx = dx / d, ny = dy / d, sp = Math.hypot(C.vx, C.vy), vrel = -(C.vx * nx + C.vy * ny);
        C.x = u.x + nx * R0; C.y = u.y - 2 + ny * R0;
        const H = S.hit, fresh = !(u === D.last && b.time - D.hitT < 0.4);
        if (vrel > H.min && fresh && b.time - u.bilHitT > H.cd) { // 빠른 흰 공에 맞음: 피해 + 넉백, 공은 튕김
          u.bilHitT = b.time; b.stats.bilCueHits++;
          const src = D.last && D.last.team !== u.team && !D.last.dead ? D.last : u;
          b.damage(src, u, Math.min(H.cap, (vrel - H.min) * H.k + H.base), { noCrit: true, element: 'blunt', sure: true, selfHit: src === u, color: '#ffffff' });
          b.knockback(u, Math.atan2(-ny, -nx), (H.kb0 || 200) + sp * H.kb, H.dur || 0.3);
          C.vx += vrel * nx * 1.5; C.vy += vrel * ny * 1.5;
          b.ring(C.x, C.y, 3, 18, 0.25, '#ffffff'); b.hitstop(0.04); b.text(u.x, u.y - 66, '딱!', '#ffffff', 11);
          continue;
        }
        if (u.push) { BIL.kick(b, Math.atan2(ny, nx), Math.max(u.push.spd * 0.9, BIL.power(D, u, S.kick.body)), u); continue; }
        const a = u.action, rush = a && (['dash', 'chase', 'charge', 'combo'].includes(a.type) || a.trail);
        if (rush) { BIL.kick(b, Math.atan2(ny, nx) + rand(-0.06, 0.06), BIL.power(D, u, 1.1), u); continue; }
        const ux = Math.cos(u.dir) * u.speed, uy = Math.sin(u.dir) * u.speed, vin = (u.moving ? ux * nx + uy * ny : 0) + vrel;
        if (vin <= 0) continue;
        if (b.time - u.bilBumpT > 0.2) { u.bilBumpT = b.time; const mx = nx * 0.7 + Math.cos(u.dir) * 0.3, my = ny * 0.7 + Math.sin(u.dir) * 0.3; BIL.kick(b, Math.atan2(my, mx), BIL.power(D, u, S.kick.body), u); }
      }
    },
    step(b, dt) {
      const D = b.bil; if (!D) return;
      const S = D.S, r = S.r, balls = D.balls, C = D.cue;
      if (D.t0 == null) { D.t0 = b.time; b.u.forEach(u => { u.bilImm = b.time + 1.2; }); }
      if (D.ann) { D.ann.t += dt; if (D.ann.t >= D.ann.dur) D.ann = null; }
      for (let i = D.sinks.length - 1; i >= 0; i--) { D.sinks[i].t += dt; if (D.sinks[i].t > 0.55) D.sinks.splice(i, 1); }
      for (const u of b.u) {
        const O = u.bilOut; if (!O || u.dead) continue;
        if (O.ph === 'gone') {
          if (D.sinks.some(f => f.u === u)) continue; // 싱크 연출이 끝난 뒤에 대기 시간 시작
          O.t += dt;
          if (O.t >= D.S.fall.wait) BIL.startBlink(b, D, u);
        } else if (O.ph === 'blink') {
          O.t += dt;
          if (O.x != null) { u.x = O.x; u.y = O.y; }
          if (O.t >= D.S.fall.blink) BIL.endOut(b, D, u);
        }
      }
      // 포켓으로 빨려 들어가는 공
      for (const o of balls) if (o.st === 'sink') {
        o.sink.t += dt; const k = Math.min(1, o.sink.t / 0.3); o.x = o.sink.x0 + (o.sink.x - o.sink.x0) * k; o.y = o.sink.y0 + (o.sink.y - o.sink.y0) * k;
        if (o.sink.t >= 0.3) {
          if (o.respot) { o.respot = false; const p = BIL.spotNear(b, D, D.foot.x, D.foot.y); o.x = p.x; o.y = p.y; o.st = 'on'; o.sink = null; b.ring(o.x, o.y, 2, 14, 0.3, '#c8d0e0'); }
          else if (o.n === 0) { o.st = 'wait'; }
          else o.st = 'in';
        }
      }
      if (C.st === 'wait' && D.respawnT != null && b.time >= D.respawnT && !b.over) { const p = BIL.freeSpot(b, D, 32); C.x = p.x; C.y = p.y; C.vx = C.vy = 0; C.st = 'on'; C.sink = null; D.respawnT = null; b.ring(C.x, C.y, 2, 18, 0.35, '#ffffff'); }
      if (D.pend && b.time - D.pend.at >= S.win8 && !b.over) { const t = D.pend.team; D.pend = null; BIL.finish(b, t, '8번 볼 포켓인'); }
      // ---- 공 물리 (서브스텝: 한 스텝이 r×0.4 를 넘지 않게 → 고속에서도 공·쿠션·포켓을 통과하지 않음) ----
      let vmax = 0; for (const o of balls) if (o.st === 'on') vmax = Math.max(vmax, Math.hypot(o.vx, o.vy));
      const step = Math.max(2, r * 0.4), n = clamp(Math.ceil(vmax * dt / step), 1, 24), h = dt / n, fr = Math.exp(-S.fric * h);
      let loud = 0;
      const nearPocket = (x0, y0, x1, y1) => {
        let best = null, bd = 1e9;
        for (const P of POCKETS) {
          const cap = P[2] === 'c' ? S.cap.corner : S.cap.side, [d] = segDist(P[0], P[1], x0, y0, x1, y1);
          if (d < cap && d < bd) { bd = d; best = P; }
        }
        return best;
      };
      for (let s = 0; s < n; s++) {
        for (const o of balls) {
          if (o.st !== 'on') continue;
          const x0 = o.x, y0 = o.y;
          o.x += o.vx * h; o.y += o.vy * h; o.vx *= fr; o.vy *= fr;
          const sp = Math.hypot(o.vx, o.vy);
          if (sp < S.stop) { o.vx = o.vy = 0; } else { const dec = (S.roll + (sp < S.slow ? S.rollSlow : 0)) * h, k = Math.max(0, sp - dec) / sp; o.vx *= k; o.vy *= k; o.roll += sp * h; }
          // 포켓 (이동 선분이 구멍에 스치면 흡입 — 고속 통과 방지)
          const pk = nearPocket(x0, y0, o.x, o.y);
          if (pk) { BIL.pocket(b, o, pk); continue; }
          // 쿠션
          if (o.x < TB.L + r) { o.x = TB.L + r; if (o.vx < 0) { loud = Math.max(loud, -o.vx); o.vx = -o.vx * S.rest; } }
          if (o.x > TB.R - r) { o.x = TB.R - r; if (o.vx > 0) { loud = Math.max(loud, o.vx); o.vx = -o.vx * S.rest; } }
          if (o.y < TB.T + r) { o.y = TB.T + r; if (o.vy < 0) { loud = Math.max(loud, -o.vy); o.vy = -o.vy * S.rest; } }
          if (o.y > TB.B - r) { o.y = TB.B - r; if (o.vy > 0) { loud = Math.max(loud, o.vy); o.vy = -o.vy * S.rest; } }
          for (const bl of b.buildings) { // 임시 지형 (병원·옷장 등)
            if (bl.dead) continue;
            const qx = clamp(o.x, bl.x, bl.x + bl.w), qy = clamp(o.y, bl.y, bl.y + bl.h), dx = o.x - qx, dy = o.y - qy, d = Math.hypot(dx, dy);
            if (d < r && d > 1e-3) { const nx = dx / d, ny = dy / d, vn = o.vx * nx + o.vy * ny; o.x = qx + nx * r; o.y = qy + ny * r; if (vn < 0) { o.vx -= (1 + S.rest) * vn * nx; o.vy -= (1 + S.rest) * vn * ny; } }
          }
          if (o === C && !b.over) BIL.cueBody(b, D, C); // 서브스텝마다 캐릭터 충돌 (고속 통과 방지)
        }
        // 공끼리 (같은 질량 탄성 충돌, 뭉친 공은 두 번 풀어 줌)
        for (let it = 0; it < 2; it++) for (let i = 0; i < balls.length; i++) {
          const A = balls[i]; if (A.st !== 'on') continue;
          for (let j = i + 1; j < balls.length; j++) {
            const B = balls[j]; if (B.st !== 'on') continue;
            const dx = B.x - A.x, dy = B.y - A.y, d2 = dx * dx + dy * dy; if (d2 >= 4 * r * r) continue;
            const d = Math.sqrt(d2) || 0.01, nx = d > 0.01 ? dx / d : 1, ny = d > 0.01 ? dy / d : 0, ov = 2 * r - d;
            A.x -= nx * ov / 2; A.y -= ny * ov / 2; B.x += nx * ov / 2; B.y += ny * ov / 2;
            const vn = (A.vx - B.vx) * nx + (A.vy - B.vy) * ny; if (vn <= 0) continue;
            const j0 = (1 + S.ballE) / 2 * vn; A.vx -= j0 * nx; A.vy -= j0 * ny; B.vx += j0 * nx; B.vy += j0 * ny;
            loud = Math.max(loud, vn);
            if (vn > 260) for (let q = 0; q < 3; q++) b.parts.push({ x: A.x + nx * r, y: A.y + ny * r - 2, vx: rand(-50, 50), vy: rand(-60, -10), g: 200, life: 0.25, max: 0.25, color: '#ffffff', size: 1.5 });
          }
        }
      }
      if (loud > 200 && b.time - D.sfxT > 0.09) { D.sfxT = b.time; playSfx('wall'); }
      if (b.over) return;
      // ---- 흰 공 ↔ 캐릭터 (흰 공만) ----
      if (C.st === 'on') {
        for (const p of b.proj) { // 투사체
          if (p.life <= 0 || p.bilHit || !p.src) continue;
          if (Math.hypot(p.x - C.x, p.y + 18 - C.y) > r + (p.r ? Math.min(p.r, 16) : 6)) continue;
          p.bilHit = true; const ang = Math.atan2(p.vy || 0, p.vx || 0) || Math.atan2(C.y - p.src.y, C.x - p.src.x);
          BIL.kick(b, ang + rand(-0.08, 0.08), BIL.power(D, p.src, 0.85), p.src);
        }
        // 몸통 충돌은 서브스텝의 cueBody 에서 처리 (고속 통과 방지)
      }
      // ---- 캐릭터가 포켓에 빠짐 ----
      for (const u of b.u) {
        if (u.dead || u.summon || u.airborne || u.hidden || u.air || u.climb || outOf(u) || b.time < (u.bilImm || 0)) continue;
        for (const P of POCKETS) {
          const q = b.clampPos(P[0], P[1], u.pad, u); if (Math.hypot(u.x - q.x, u.y - q.y) > (u.push ? S.fall.push : S.fall.r)) continue; // 밀려 날아갈 때는 넓게, 걸어 들어갈 때는 좁게
          BIL.fall(b, D, u, P); break;
        }
      }
      BIL.resolveChars(b, D);
      // ---- AI: 포켓 가장자리는 피하고, 가끔 흰 공을 목표 공·포켓 쪽으로 몰기 ----
      for (const u of b.u) {
        const A = u.bilAI; if (!A || u.dead || u.summon || u.manual || outOf(u) || u.hidden || (window.AIMODE && AIMODE.active(b, u))) continue; // AI 모드 유닛은 aiSteer(js/aimode.js 에서 부름)가 이동을 정함 // manual: 직접 조종 유닛은 건드리지 않음
        if (canSteer(u) && u.moving) { let near = null; for (const P of POCKETS) { const q = b.clampPos(P[0], P[1], u.pad, u); if (Math.hypot(u.x - q.x, u.y - q.y) < S.fall.avoid) { near = q; break; } }
          if (near && Math.cos(Math.atan2(near.y - u.y, near.x - u.x) - u.dir) > 0) { u.dir = fixAngle(Math.atan2(MID - u.y, 180 - u.x) + rand(-0.4, 0.4)); continue; } }
        A.t -= dt;
        if (A.t <= 0) { A.mode = Math.random() < S.ai.cue ? 'cue' : 'free'; A.t = rand(S.ai.dur[0], S.ai.dur[1]); A.tgt = null; }
        if (A.mode !== 'cue' || C.st !== 'on' || !canSteer(u) || Math.hypot(C.vx, C.vy) > 120) continue;
        if (!A.tgt || A.tgt.st !== 'on') { // 목표 공: 내 그룹(미정이면 아무 공, 다 넣었으면 8번) 중 흰 공에서 가까운 것
          const g = D.grp[u.team], L = BIL.left(D, u.team), cand = balls.filter(o => o.st === 'on' && o.n !== 0 && (g ? (L > 0 ? grpOf(o.n) === g : o.n === 8) : o.n !== 8));
          let best = null, bd = 1e9; for (const o of cand) { const d = Math.hypot(o.x - C.x, o.y - C.y); if (d < bd) { bd = d; best = o; } } A.tgt = best;
        }
        const T = A.tgt; let gx, gy;
        if (T) { let P = POCKETS[0], pd = 1e9; for (const Q of POCKETS) { const d = Math.hypot(Q[0] - T.x, Q[1] - T.y); if (d < pd) { pd = d; P = Q; } }
          const ux = (P[0] - T.x) / (pd || 1), uy = (P[1] - T.y) / (pd || 1); gx = T.x - ux * 2 * r; gy = T.y - uy * 2 * r; } // 고스트 볼 (목표 공을 포켓 쪽으로 미는 자리)
        else { gx = 180; gy = MID; }
        let g0 = gx - C.x, g1 = gy - C.y; const gl = Math.hypot(g0, g1) || 1; g0 /= gl; g1 /= gl;
        const rx = u.x - C.x, ry = u.y - C.y, along = rx * g0 + ry * g1, perp = rx * -g1 + ry * g0;
        let tx, ty;
        if (along < -6 && Math.abs(perp) < 10 + u.pad) { tx = C.x + g0 * 40; ty = C.y + g1 * 40; }
        else if (along < -6) { tx = C.x - g0 * (20 + u.pad); ty = C.y - g1 * (20 + u.pad); }
        else { const sd = perp >= 0 ? 1 : -1; tx = C.x - g0 * 26 - g1 * sd * (28 + u.pad); ty = C.y - g1 * 26 + g0 * sd * (28 + u.pad); }
        steer(u, Math.atan2(ty - u.y, tx - u.x), S.ai.turn, dt);
      }
    },
    // ---------- AI 모드 전용 당구 AI (t390u): 샷 계획 → 공을 돌아 칠 자리로 → 흰 공 중심으로 걸어 들어가 몸으로 침 ----------
    //  js/aimode.js steer 가 부름. 반환 null = 이번엔 기존 AI 모드(전투·회피) 이동, true = 제자리, false = u.dir 로 이동. 난수 없음(결정적)
    //  몸으로 칠 때 흰 공 방향 = 0.7 × (캐릭터→흰 공 중심) + 0.3 × 진행 방향 (cueBody) → 흰 공 중심을 향해 걸으면 두 값이 같아져 정확히 그 방향으로 감
    aiPlan(b, D, u, C) {
      const r = D.S.r, R0 = bodyR(u) + r, team = u.team, g = D.grp[team], L = BIL.left(D, team);
      const on = D.balls.filter(o => o.st === 'on' && o.n !== 0);
      const cand = on.filter(o => (g ? (L > 0 ? grpOf(o.n) === g : o.n === 8) : o.n !== 8) && Math.hypot(o.vx, o.vy) < 60); // 빨리 굴러가는 공은 노리지 않음
      const lane = (x0, y0, x1, y1, skip, w) => { for (const o of on) { if (skip.includes(o)) continue; if (segDist(o.x, o.y, x0, y0, x1, y1)[0] < w) return false; } return true; };
      const inPk = (x0, y0, x1, y1) => POCKETS.some(P => segDist(P[0], P[1], x0, y0, x1, y1)[0] < (P[2] === 'c' ? D.S.cap.corner : D.S.cap.side) + 2);
      const fits = (x, y) => { const q = b.clampPos(x, y, u.pad, u); if (Math.hypot(q.x - x, q.y - y) > 0.5) return false; if (on.some(o => Math.hypot(o.x - x, o.y - 2 - y + 2) < R0 + 2)) return false; return !POCKETS.some(P => { const p = b.clampPos(P[0], P[1], u.pad, u); return Math.hypot(p.x - x, p.y - y) < 30; }); };
      const shots = [];
      const walkIn = (x, y, qx, qy) => { const ex = C.x - qx * R0, ey = C.y - qy * R0; return on.every(o => segDist(o.x, o.y + 2, x, y, ex, ey)[0] >= R0 + 1); }; // 칠 자리 → 흰 공까지 들어가는 길에 다른 공이 없어야 함 (밀려 빗나가지 않게)
      // 8번 위험: 그룹을 다 넣기 전, 맞은 뒤 흰 공이 굴러갈 길(접선 방향 220px) 근처에 8번이 있으면 감점 (포켓 가까운 8번은 더 크게)
      const B8 = L > 0 ? on.find(o => o.n === 8) : null;
      const risk8 = (gx, gy, tx, ty) => { if (!B8) return 0; const tl = Math.hypot(tx, ty); if (tl < 0.1) return 0; const d = segDist(B8.x, B8.y, gx, gy, gx + tx / tl * 220, gy + ty / tl * 220)[0]; if (d > 2 * r + 8) return 0; return POCKETS.some(P => Math.hypot(P[0] - B8.x, P[1] - B8.y) < 80) ? 70 : 35; };
      const add = (T, P, gx, gy, kind) => {
        const qx0 = gx - C.x, qy0 = gy - C.y, dCG = Math.hypot(qx0, qy0); if (dCG < 1) return;
        const qx = qx0 / dCG, qy = qy0 / dCG;
        if (!lane(C.x, C.y, gx, gy, [T], 2 * r - 0.5) || inPk(C.x, C.y, gx, gy)) return; // 먼저 다른 공(상대 공·8번)에 맞거나 가는 길에 포켓
        // 칠 자리: 흰 공 뒤(고스트 볼 반대쪽). 멀리서 줄을 맞추고(stage) 흰 공 중심으로 걸어 들어감
        let st = null; for (const k of [40, 30, 20, 12]) { const x = C.x - qx * (R0 + k), y = C.y - qy * (R0 + k); if (fits(x, y) && walkIn(x, y, qx, qy)) { st = { x, y, k }; break; } }
        if (!st) return;
        let s = 100, px = 0, py = 0, cut = 0;
        if (P) {
          const dx = P[0] - T.x, dy = P[1] - T.y, dTP = Math.hypot(dx, dy) || 1; px = dx / dTP; py = dy / dTP;
          cut = Math.acos(clamp(qx * px + qy * py, -1, 1));
          s -= cut * 180 / Math.PI * 0.9 + dTP * 0.07 + dCG * 0.05 + (40 - st.k) * 0.4;
          // 흰 공이 맞은 뒤 접선 방향으로 굴러 포켓에 들어갈 것 같으면 크게 감점 (스크래치)
          const tx = qx - (qx * px + qy * py) * px, ty = qy - (qx * px + qy * py) * py, tl = Math.hypot(tx, ty);
          if (tl > 0.15 && BIL.aimPath(D, gx, gy, Math.atan2(ty, tx)).pocket) s -= 60 * Math.min(1, tl * 2); // 쿠션 반사까지 따라가 봄
          if (cut < 0.12 && inPk(gx, gy, gx + qx * 60, gy + qy * 60)) s -= 25; // 정면 샷: 흰 공이 조금 따라감
          s -= risk8(gx, gy, tx, ty) + (cut < 0.2 ? risk8(gx, gy, qx, qy) * 0.5 : 0);
          if (T.n === 8 && L > 0) s -= 200;
        }
        shots.push({ T, P, gx, gy, qx, qy, st, s, cut, kind, key: T.n * 10 + (P ? POCKETS.indexOf(P) : 9) });
      };
      for (const T of cand) {
        for (const P of POCKETS) {
          const dx = P[0] - T.x, dy = P[1] - T.y, dTP = Math.hypot(dx, dy) || 1, px = dx / dTP, py = dy / dTP;
          if (P[2] === 's' && Math.abs(px) < 0.45) continue; // 옆 포켓은 너무 비스듬하면 안 들어감
          if (!lane(T.x, T.y, P[0], P[1], [T], 2 * r - 1)) continue; // 목적구 → 포켓 길이 막힘
          const gx = T.x - px * 2 * r, gy = T.y - py * 2 * r;
          if (gx < TB.L + r - 1 || gx > TB.R - r + 1 || gy < TB.T + r - 1 || gy > TB.B - r + 1) continue;
          const cx = gx - C.x, cy = gy - C.y, dl = Math.hypot(cx, cy) || 1;
          if ((cx * px + cy * py) / dl < 0.26) continue; // 컷 75° 넘으면 못 넣음
          add(T, P, gx, gy, 'pot');
        }
      }
      // 쿠션 반사 샷·밀어 내기: 칠 수 있는 방향 48개를 aimPath(조준 안내와 같은 계산)로 따라가 첫 공을 봄. 흰 공이 쿠션에 붙어 바로 못 칠 때도 칠 길이 생김
      for (let k = 0; k < 48; k++) {
        const ang = k * TAU / 48, qx = Math.cos(ang), qy = Math.sin(ang);
        let st = null; for (const kk of [40, 30, 20, 12]) { const x = C.x - qx * (R0 + kk), y = C.y - qy * (R0 + kk); if (fits(x, y) && walkIn(x, y, qx, qy)) { st = { x, y, k: kk }; break; } }
        if (!st) continue;
        const path = BIL.aimPath(D, C.x, C.y, ang); if (path.pocket) continue; // 바로 스크래치
        let sc = -30, T = path.obj;
        if (T && cand.includes(T)) {
          const g0 = path.ghost, nx0 = T.x - g0.x, ny0 = T.y - g0.y, nl = Math.hypot(nx0, ny0) || 1, nx = nx0 / nl, ny = ny0 / nl;
          sc = -8;
          for (const P of POCKETS) {
            const dx = P[0] - T.x, dy = P[1] - T.y, dTP = Math.hypot(dx, dy) || 1, er = Math.acos(clamp((nx * dx + ny * dy) / dTP, -1, 1));
            if (er > 0.5 || !lane(T.x, T.y, P[0], P[1], [T], 2 * r - 1)) continue;
            sc = Math.max(sc, 30 - er * 180 / Math.PI * 1.5 - dTP * 0.05 - (path.segs.length - 1) * 8);
          }
          const ls = path.segs[path.segs.length - 1], vx = ls.x2 - ls.x, vy = ls.y2 - ls.y, vl = Math.hypot(vx, vy) || 1, dn = (vx * nx + vy * ny) / vl;
          sc -= risk8(g0.x, g0.y, vx / vl - dn * nx, vy / vl - dn * ny);
        } else if (T && T.n === 8 && L > 0) sc = -200; else if (T) sc = -45; // 상대 공·8번을 먼저 맞힘
        shots.push({ T: T || C, P: null, qx, qy, st, s: sc - (40 - st.k) * 0.4, kind: 'bank', key: 1000 + k });
      }
      return shots.sort((a, c) => c.s - a.s);
    },
    // 길찾기 격자 (칸 10px): 목적구·흰 공(크게)·포켓을 피함. 시작점에서 다익스트라 한 번 → 모든 후보 칠 자리까지 거리
    aiGrid(b, D, u, C) {
      const CS = 10, r = D.S.r, R0 = bodyR(u) + r, X0 = 20, Y0 = 140, NX = 33, NY = 40, N = NX * NY;
      const on = D.balls.filter(o => o.st === 'on' && o.n !== 0), pk = POCKETS.map(P => b.clampPos(P[0], P[1], u.pad, u));
      const blk = new Uint8Array(N), dist = new Float32Array(N).fill(1e9), par = new Int32Array(N).fill(-1);
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
        const x = X0 + i * CS, y = Y0 + j * CS, q = b.clampPos(x, y, u.pad, u), k = j * NX + i;
        if (Math.hypot(q.x - x, q.y - y) > 3) { blk[k] = 1; continue; }
        if (on.some(o => Math.hypot(o.x - x, o.y - 2 - y + 2) < R0 + 4)) { blk[k] = 1; continue; }
        if (C.st === 'on' && Math.hypot(C.x - x, C.y - y) < R0 + 14) { blk[k] = 1; continue; }
        if (pk.some(p => Math.hypot(p.x - x, p.y - y) < 28)) blk[k] = 1;
      }
      const cell = (x, y) => clamp(Math.round((y - Y0) / CS), 0, NY - 1) * NX + clamp(Math.round((x - X0) / CS), 0, NX - 1);
      const s0 = cell(u.x, u.y); dist[s0] = 0;
      const H = [s0], push = k => { H.push(k); let i = H.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (dist[H[p]] <= dist[H[i]]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } };
      const pop = () => { const t = H[0], l = H.pop(); if (H.length) { H[0] = l; let i = 0; for (;;) { const a = 2 * i + 1, c = a + 1; let m = i; if (a < H.length && dist[H[a]] < dist[H[m]]) m = a; if (c < H.length && dist[H[c]] < dist[H[m]]) m = c; if (m === i) break; [H[m], H[i]] = [H[i], H[m]]; i = m; } } return t; };
      const done = new Uint8Array(N);
      while (H.length) {
        const k = pop(); if (done[k]) continue; done[k] = 1; const i = k % NX, j = (k / NX) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue; const ni = i + di, nj = j + dj; if (ni < 0 || nj < 0 || ni >= NX || nj >= NY) continue;
          const nk = nj * NX + ni; if (blk[nk] || done[nk]) continue;
          if (di && dj && (blk[j * NX + ni] || blk[nj * NX + i])) continue; // 모서리 끼기 금지
          const nd = dist[k] + (di && dj ? 1.414 : 1) * CS; if (nd < dist[nk]) { dist[nk] = nd; par[nk] = k; push(nk); }
        }
      }
      const path = (x, y) => { let k = cell(x, y); if (dist[k] >= 1e9) return null; const pts = [{ x, y }]; while (k !== s0 && k >= 0) { pts.push({ x: X0 + (k % NX) * CS, y: Y0 + ((k / NX) | 0) * CS }); k = par[k]; } return pts.reverse(); };
      return { far: (x, y) => { const k = cell(x, y); return dist[k] >= 1e9 ? Infinity : dist[k] + Math.hypot(x - (X0 + (k % NX) * CS), y - (Y0 + ((k / NX) | 0) * CS)); }, path };
    },
    // 두 점 사이를 몸으로 지나갈 수 있나 (목적구·흰 공 피함)
    aiClear(D, u, x0, y0, x1, y1) {
      const r = D.S.r, R0 = bodyR(u) + r, C = D.cue;
      for (const o of D.balls) { if (o.st !== 'on') continue; if (segDist(o.x, o.y, x0, y0 - 2, x1, y1 - 2)[0] < (o.n === 0 ? R0 + 10 : R0 + 2)) return false; }
      return true;
    },
    // t391u: 8번 조기 반칙 막기 — 당구 AI 유닛(AI 모드)이 흰 공을 ang 방향으로 치면 8번이 맞거나 8번이 포켓 쪽으로 갈 수 있나 (샷 계획의 risk8 과 같은 기준)
    //  AI 샷(ph 'in')은 이미 계획에서 8번 위험을 보고 고른 샷이라 막지 않음. 그룹 정하기 전(8번은 제자리로)·내 공을 다 넣었으면 상관없음
    aiHold8(b, D, u, ang) {
      if (!b.aiMode || !window.AIMODE || !AIMODE.active(b, u) || u.dead) return false;
      if (!D.grp[0] && !D.grp[1]) return false;
      if (BIL.left(D, u.team) <= 0) return false;
      const P = u.bilP; if (P && P.ph === 'in') return false;
      const B8 = D.balls.find(o => o.n === 8 && o.st === 'on'); if (!B8) return false;
      const r = D.S.r, C = D.cue, path = BIL.aimPath(D, C.x, C.y, ang);
      if (path.obj === B8) return true; // 흰 공이 8번을 먼저 맞힘
      for (const s of path.segs) if (segDist(B8.x, B8.y, s.x, s.y, s.x2, s.y2)[0] < 2 * r + 4) return true;
      if (path.obj && path.ghost) { // 목적구를 맞힌 뒤: 목적구는 접점 법선 방향, 흰 공은 접선 방향으로 감
        const g = path.ghost, T = path.obj, nx0 = T.x - g.x, ny0 = T.y - g.y, nl = Math.hypot(nx0, ny0) || 1, nx = nx0 / nl, ny = ny0 / nl;
        const ls = path.segs[path.segs.length - 1], vx = ls.x2 - ls.x, vy = ls.y2 - ls.y, vl = Math.hypot(vx, vy) || 1, dn = (vx * nx + vy * ny) / vl;
        const near = (x0, y0, dx, dy) => { const l = Math.hypot(dx, dy); return l > 0.1 && segDist(B8.x, B8.y, x0, y0, x0 + dx / l * 220, y0 + dy / l * 220)[0] <= 2 * r + 8; };
        if (near(T.x, T.y, nx, ny) || near(g.x, g.y, vx / vl - dn * nx, vy / vl - dn * ny)) return true;
      }
      return false;
    },
    // t391u: 흰 공이 (80px/s 밑으로) 느려질 때까지 남은 시간과 그때쯤 위치 — 마찰·구름 감속·쿠션 반사만 (다른 공과의 충돌은 무시), 난수 없음
    aiCueEta(D) {
      const S = D.S, r = S.r, C = D.cue; let x = C.x, y = C.y, vx = C.vx, vy = C.vy, t = 0; const h = 1 / 30;
      while (t < 8) {
        const sp0 = Math.hypot(vx, vy); if (sp0 < 80) break;
        x += vx * h; y += vy * h; const fr = Math.exp(-S.fric * h); vx *= fr; vy *= fr;
        const sp = Math.hypot(vx, vy); if (sp < S.stop) { vx = vy = 0; } else { const k = Math.max(0, sp - (S.roll + (sp < S.slow ? S.rollSlow : 0)) * h) / sp; vx *= k; vy *= k; }
        if (x < TB.L + r) { x = TB.L + r; if (vx < 0) vx = -vx * S.rest; } if (x > TB.R - r) { x = TB.R - r; if (vx > 0) vx = -vx * S.rest; }
        if (y < TB.T + r) { y = TB.T + r; if (vy < 0) vy = -vy * S.rest; } if (y > TB.B - r) { y = TB.B - r; if (vy > 0) vy = -vy * S.rest; }
        t += h;
      }
      return { t, x, y };
    },
    aiSteer(b, u, e, A, W) {
      const D = b.bil; if (!D || b.over || outOf(u) || u.hidden) return null;
      const C = D.cue, P = u.bilP || (u.bilP = { next: 0, shot: null, path: null, ph: 'go', ban: {}, prog: 0, progT: 0, px: u.x, py: u.y, cx: 0, cy: 0, after: -9 });
      const csp = C.st === 'on' ? Math.hypot(C.vx, C.vy) : 1e9;
      const ed = e && !e.dead && !e.hidden ? Math.hypot(e.x - u.x, e.y - u.y) : 1e9;
      // t391u 샷 우선: 아주 위험한 공격(bilSafe 20% 넘음) · 상대가 바로 붙음(bilNear 24) · 방금 친 직후만 전투·회피.
      //  흰 공이 구르는 동안은 멈출 때까지 남는 시간에만 싸우고, 멈출 무렵에는 예상 위치의 칠 자리로 가 있음
      if (P.ph === 'in' && D.last === u && b.time - D.hitT < 0.2) { if (P.shot) { D.aiShot = { u, n: P.shot.T.n, pot: P.shot.kind === 'pot', t: b.time }; if (P.shot.kind === 'pot') b.stats.bilAiPotTry = (b.stats.bilAiPotTry || 0) + 1; } P.ph = 'go'; P.shot = null; P.after = b.time + 0.8; b.stats.bilAiShots = (b.stats.bilAiShots || 0) + 1; return null; } // 쳤음
      const late = P.shot && P.ph === 'in';
      if ((A && A.hurt > (W.bilSafe ?? 20) && !late) || (ed < (W.bilNear ?? 24) && !late) || (b.time < P.after && !late)) { if (!late) { P.shot = null; P.ph = 'go'; } return null; }
      let eta = null;
      if (csp > (W.bilRoll || 250) && C.st === 'on') {
        eta = BIL.aiCueEta(D);
        const Cp0 = { n: 0, st: 'on', x: eta.x, y: eta.y };
        let near = null, nd = Infinity; for (const s of BIL.aiPlan(b, D, u, Cp0).slice(0, 16)) { if (s.s < (W.bilMin ?? 0)) continue; const d = Math.hypot(s.st.x - u.x, s.st.y - u.y); if (d < nd) { nd = d; near = s; } }
        if (!near) { P.shot = null; P.ph = 'go'; return null; } // 멈출 자리에 칠 샷이 없으면 전투
        if (eta.t > nd / Math.max(60, u.speed) + (W.bilGo ?? 1.6)) { P.shot = null; P.ph = 'go'; return null; } // 아직 시간 여유 → 전투
      }
      const moved = Math.hypot(C.x - P.cx, C.y - P.cy) > 3;
      if (P.shot && (P.shot.T.st !== 'on' || Math.hypot(P.shot.T.vx, P.shot.T.vy) > 60)) P.shot = null;
      if (b.time >= P.next || (moved && b.time >= P.next - 0.15)) { // 흰 공이 움직였으면 0.15초마다 다시 계획
        P.next = b.time + 0.3; P.cx = C.x; P.cy = C.y;
        // 흰 공이 아직 구르면 도착할 즈음의 위치(직선·쿠션 안쪽으로 자름)를 보고 미리 자리를 잡음
        const tau = csp > 1 ? Math.min(1.2, Math.hypot(C.x - u.x, C.y - u.y) / Math.max(60, u.speed)) : 0, r0 = D.S.r;
        const et = eta || (csp > 80 && C.st === 'on' ? BIL.aiCueEta(D) : null); // t391u: 구르는 중이면 멈출 무렵 위치로 미리 감
        const Cp = et ? { n: 0, st: 'on', x: et.x, y: et.y, vx: 0, vy: 0 } : { n: 0, st: 'on', x: clamp(C.x + C.vx * tau, TB.L + r0, TB.R - r0), y: clamp(C.y + C.vy * tau, TB.T + r0, TB.B - r0), vx: 0, vy: 0 };
        const G = BIL.aiGrid(b, D, u, Cp), list = BIL.aiPlan(b, D, u, Cp);
        let best = null, bs = -Infinity;
        const idle = b.time - (P.okT ?? b.time) > 3, min = (W.bilMin ?? 0) - (idle ? 25 : 0); // 3초 넘게 넣을 샷이 없으면 내 공을 맞혀 판을 바꾸는 샷도 침
        for (const s of list.slice(0, 16)) {
          if ((P.ban[s.key] || 0) > b.time || s.s < min) continue; // 넣을 가망이 없는 샷(그냥 흩기)은 치지 않고 전투
          const w = G.far(s.st.x, s.st.y); if (!Number.isFinite(w)) continue;
          const sc = s.s - w * 0.04 * (W.bilWalk ?? 1) + (P.shot && P.shot.key === s.key ? 15 : 0); // 같은 샷 유지 가점 (왔다 갔다 방지)
          if (sc > bs) { bs = sc; best = s; }
        }
        b.stats.bilAiPlans = (b.stats.bilAiPlans || 0) + 1;
        if (P.okT == null) P.okT = b.time;
        if (!best) { P.shot = null; return null; }
        if (best.s >= (W.bilMin ?? 0)) P.okT = b.time;
        if (!P.shot || P.shot.key !== best.key) { P.ph = 'go'; P.progT = b.time; P.prog = 1e9; }
        P.shot = best; P.path = best ? G.path(best.st.x, best.st.y) : null;
      }
      const s = P.shot; if (!s) return null;
      const sx = s.st.x, sy = s.st.y, dS = Math.hypot(sx - u.x, sy - u.y);
      // t391u: 흰 공이 아직 구르면(80px/s 이상) 칠 자리 근처에서 기다리되 흰 공에 닿지 않게 비켜 있음 (몸에 닿으면 계획 없이 쳐 버림)
      if (P.ph !== 'in' && csp >= 80 && C.st === 'on') {
        const R0 = bodyR(u) + D.S.r, dx = u.x - C.x, dy = u.y - 2 - C.y, dc = Math.hypot(dx, dy);
        const tx = C.x + C.vx * 0.5, ty = C.y + C.vy * 0.5, fut = segDist(u.x, u.y - 2, C.x, C.y, tx, ty)[0]; // 0.5초 뒤까지 흰 공이 지나갈 길
        if (dc < R0 + 30 || fut < R0 + 14) {
          let ax = dx / (dc || 1), ay = dy / (dc || 1); if (dc < 1) { ax = -s.qx; ay = -s.qy; }
          const q = b.clampPos(u.x + ax * 40, u.y + ay * 40, u.pad, u);
          if (Math.hypot(q.x - u.x, q.y - u.y) < 2) return true;
          u.dir = Math.atan2(q.y - u.y, q.x - u.x); return false;
        }
        if (dS < 14 && dc < R0 + 70) return true; // 칠 자리 근처: 흰 공이 느려질 때까지 기다림
      }
      if (P.ph === 'in') { // 흰 공 중심을 향해 걸어 들어감 → 닿으면 cueBody 가 침
        const rx0 = u.x - C.x, ry0 = u.y - 2 - C.y;
        if (Math.hypot(rx0, ry0) > s.st.k + bodyR(u) + D.S.r + 24 || Math.abs(rx0 * s.qy - ry0 * s.qx) > 3) { P.ph = 'go'; return null; } // 밀려서 줄이 어긋나면 다시 맞춤
        const ld = Math.hypot(C.x - u.x, C.y - u.y) / Math.max(60, u.speed); u.dir = Math.atan2(C.y + C.vy * ld - (u.y - 2), C.x + C.vx * ld - u.x); return false; // 느리게 구르면 앞질러 겨눔
      }
      // 줄 맞추기: 흰 공 뒤 조준선 위(흰 공 중심에서 고스트 볼 반대쪽)에 몸이 정확히 오면 흰 공 중심으로 걸어 들어감
      const R0 = bodyR(u) + D.S.r, rx = u.x - C.x, ry = u.y - 2 - C.y, along = -(rx * s.qx + ry * s.qy), perp = Math.abs(rx * s.qy - ry * s.qx);
      if (along > R0 + 4 && along < R0 + 56 && perp < (W.bilTol || 2) && csp < 80) { P.ph = 'in'; u.dir = Math.atan2(C.y - (u.y - 2), C.x - u.x); return false; }
      if (along > R0 + 4 && along < R0 + 56 && perp < 16) { // 선 가까이: 선 위로 옆걸음 (흰 공 쪽으로는 다가가지 않음)
        const fx = C.x - s.qx * along, fy = C.y + 2 - s.qy * along, d = Math.hypot(fx - u.x, fy - u.y);
        if (d < 0.6) return true;
        u.dir = Math.atan2(fy - u.y, fx - u.x); return false;
      }
      if (dS < 14) { if (dS < 0.6) return true; u.dir = Math.atan2(sy - u.y, sx - u.x); return false; }
      // 진행이 막히면(1.2초 동안 8px 못 줄임) 이 샷을 잠깐 빼고 다시 계획
      if (dS < P.prog - 8) { P.prog = dS; P.progT = b.time; } else if (b.time - P.progT > 1.2) { P.ban[s.key] = b.time + 3; P.shot = null; return null; }
      // 경로 따라가기: 보이는 가장 먼 점으로 (공을 돌아감)
      let tx = sx, ty = sy;
      if (!BIL.aiClear(D, u, u.x, u.y, sx, sy) && P.path) {
        let pick = null; for (let i = Math.min(P.path.length - 1, 12); i >= 1; i--) { const q = P.path[i]; if (BIL.aiClear(D, u, u.x, u.y, q.x, q.y)) { pick = q; break; } }
        if (!pick) pick = P.path[Math.min(1, P.path.length - 1)];
        if (pick) { tx = pick.x; ty = pick.y; }
      }
      u.dir = Math.atan2(ty - u.y, tx - u.x); return false;
    },
    spotNear(b, D, x, y) {
      for (let k = 0; k < 30; k++) { const px = x, py = y + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (2 * D.S.r + 1); if (D.balls.every(o => o.st !== 'on' || Math.hypot(o.x - px, o.y - py) > 2 * D.S.r + 0.5)) return { x: px, y: clamp(py, TB.T + 10, TB.B - 10) }; }
      return { x, y };
    },
    fall(b, D, u, P) {
      b.stats.bilFalls++;
      D.sinks.push({ u, def: u.fdef || u.def, face: u.facing || 1, x: P[0], y: P[1], x0: u.x, y0: u.y, t: 0 });
      b.ring(P[0], P[1], 3, 20, 0.35, '#0a0a10'); b.dust(P[0], P[1]);
      const dmg = Math.round(hpBase(u) * D.S.fall.k);
      b.damage(u, u, dmg, { sure: true, noCrit: true, selfHit: true, element: 'blunt', color: '#ffd0a0' });
      sys(b, `${u.def.name}이(가) 포켓에 빠졌습니다! (체력 -${dmg})`);
      if (u.dead) return;
      u.action = null; u.push = null; u.pull = null;
      u.hidden = true; u.x = -200; u.y = -200; // 사라지는 동안 경기장 밖에 (충돌·클램프 제외)
      u.bilOut = { ph: 'gone', t: 0 };
      b.applyStatus(u, 'bilOut', D.S.fall.wait + D.S.fall.blink + 0.2, u, { quiet: true, noResistScale: true });
    },
    startBlink(b, D, u) {
      const pad = bodyR(u) + D.S.r + 10, p = BIL.freeSpot(b, D, pad, u), q = b.clampPos(p.x, p.y, u.pad, u);
      u.x = q.x; u.y = q.y; u.zone = b.zoneAt(u.x, u.y); u.bilOut = { ph: 'blink', t: 0, x: q.x, y: q.y };
      u.hidden = true; // 직접 그리지 않고 sortItems 에서 깜빡이며 그림 (조준·피격 대상에서 빠짐)
      b.applyStatus(u, 'bilOut', D.S.fall.blink + 0.15, u, { quiet: true, noResistScale: true });
      b.ring(u.x, u.y, 2, 22, 0.35, '#ffe27a'); b.text(u.x, u.y - 70, '퐁!', '#ffe27a', 12);
    },
    endOut(b, D, u) {
      const pad = bodyR(u) + D.S.r + 10;
      const blocked = D.balls.some(o => o.st === 'on' && Math.hypot(o.x - u.x, o.y - u.y) < pad) || b.u.some(o => o !== u && !o.dead && !outOf(o) && Math.hypot(o.x - u.x, o.y - u.y) < pad + 6);
      if (blocked) { const p = BIL.freeSpot(b, D, pad, u), q = b.clampPos(p.x, p.y, u.pad, u); u.x = q.x; u.y = q.y; }
      u.hidden = false; u.bilOut = null; u.bilImm = b.time + D.S.fall.imm;
      const s = u.status && u.status('bilOut'); if (s) s.t = 0;
    },
    // 오브젝트 공(1–15)은 캐릭터에게만 고체. 공은 절대 밀리지 않음 (흰 공은 cueBody 가 따로 처리)
    resolveChars(b, D) {
      const r = D.S.r;
      for (const u of b.u) {
        if (u.dead || u.hidden || u.airborne || outOf(u)) continue;
        for (let iter = 0; iter < 5; iter++) {
          let any = false;
          for (const o of D.balls) {
            if (o.st !== 'on' || o.n === 0) continue;
            const cx = u.x, cy = u.y - 2, dx = cx - o.x, dy = cy - o.y, d0 = Math.hypot(dx, dy), R = bodyR(u) + r;
            if (d0 >= R) continue;
            any = true;
            const d = d0 > 1e-3 ? d0 : 1e-3, nx = dx / d, ny = dy / d, pen = R - d0 + 0.2;
            u.x += nx * pen; u.y += ny * pen;
            const vx = Math.cos(u.dir), vy = Math.sin(u.dir), dot = vx * nx + vy * ny;
            if (dot < 0 && b.time - (u.bilBallT || -1) > 0.12) { u.bilBallT = b.time; u.dir = fixAngle(Math.atan2(vy - 2 * dot * ny, vx - 2 * dot * nx) + rand(-0.2, 0.2)); }
            if (u.push && Math.cos(u.push.ang) * nx + Math.sin(u.push.ang) * ny < 0) u.push = null;
            const a = u.action; if (a && (a.type === 'dash' || a.type === 'chase' || a.type === 'charge' || a.trail)) { u.action = null; u.dir = fixAngle(Math.atan2(ny, nx) + rand(-0.4, 0.4)); }
          }
          const p = b.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y;
          if (!any) break;
          if (iter === 4) { // 공과 쿠션 사이에 끼면 근처 빈자리로만 살짝 밀어냄 (멀리 텔레포트하지 않음)
            const need = bodyR(u) + r, tryAt = (x, y) => {
              const q = b.clampPos(x, y, u.pad, u);
              if (D.balls.some(o => o.st === 'on' && o.n !== 0 && Math.hypot(q.x - o.x, q.y - o.y) < need)) return null;
              return q;
            };
            let found = null;
            for (let rad = 6; rad <= 36 && !found; rad += 6) {
              for (let a = 0; a < 16; a++) { found = tryAt(u.x + Math.cos(a * TAU / 16) * rad, u.y + Math.sin(a * TAU / 16) * rad); if (found) break; }
            }
            if (found) { u.x = found.x; u.y = found.y; }
          }
        }
      }
    },
    noClamp(b, u) { return !!(b.bil && outOf(u) && u.bilOut.ph === 'gone'); },
    preDamage(b, src, tgt) { if (b.bil && tgt && outOf(tgt) && src !== tgt) return true; },
    leave(b) {
      for (const u of b.u) {
        if (!u.bilOut && !u.bilImm) continue;
        if (u.bilOut && u.bilOut.ph === 'gone') { const p = BIL.freeSpot(b, b.bil, bodyR(u) + 20, u); u.x = p.x; u.y = p.y; }
        u.hidden = false; u.bilOut = null; u.bilImm = 0;
        const s = u.status && u.status('bilOut'); if (s) s.t = 0;
      }
    },
    sortItems(b) {
      const D = b.bil; if (!D) return [];
      return b.u.filter(u => u.bilOut && u.bilOut.ph === 'blink' && !u.dead).map(u => {
        const def = u.fdef || u.def, face = u.facing || 1, on = (Math.floor(u.bilOut.t / 0.1) % 2) === 0;
        return { y: u.y, x: u.x, draw: ctx => {
          if (!on) return;
          const spr = Sprites.get(def); if (!spr) return;
          ctx.save(); ctx.globalAlpha = 0.9; ctx.translate(Math.round(u.x), Math.round(u.y)); ctx.scale(spriteSX(def, false, face), 1); Sprites.draw(ctx, spr, 0); ctx.restore();
        } };
      });
    },
    // 흰 공 궤도 예측 (그리기 전용: 상태·난수·물리 없음). 쿠션에서 반사, 첫 목적구 또는 포켓에서 멈춤
    aimPath(D, x, y, ang) {
      const r = D.S.r, L = TB.L + r, R = TB.R - r, T = TB.T + r, B = TB.B - r;
      let vx = Math.cos(ang), vy = Math.sin(ang), remain = GUIDE_LEN, bounces = 0;
      const segs = [];
      const pocketT = (x0, y0, x1, y1) => {
        let bt = Infinity;
        for (const P of POCKETS) {
          const cap = P[2] === 'c' ? D.S.cap.corner : D.S.cap.side, dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy || 1;
          const t = clamp(((P[0] - x0) * dx + (P[1] - y0) * dy) / L2, 0, 1), qx = x0 + dx * t, qy = y0 + dy * t;
          if (Math.hypot(P[0] - qx, P[1] - qy) < cap) bt = Math.min(bt, t);
        }
        return bt;
      };
      while (remain > 1 && bounces <= 3) {
        const tx = vx > 1e-8 ? (R - x) / vx : vx < -1e-8 ? (L - x) / vx : Infinity;
        const ty = vy > 1e-8 ? (B - y) / vy : vy < -1e-8 ? (T - y) / vy : Infinity;
        const tw = Math.min(tx, ty);
        let th = Infinity, hit = null;
        for (const o of D.balls) {
          if (o.st !== 'on' || o.n === 0) continue;
          const dx = x - o.x, dy = y - o.y, b2 = 2 * (dx * vx + dy * vy), c = dx * dx + dy * dy - 4 * r * r, disc = b2 * b2 - 4 * c;
          if (disc < 0) continue;
          const t = (-b2 - Math.sqrt(disc)) / 2;
          if (t > 0.4 && t < th) { th = t; hit = o; }
        }
        const tmax = Math.min(Number.isFinite(tw) ? tw : remain, remain);
        const tHit = th < tmax - 1e-6 ? th : Infinity;
        const x1 = x + vx * Math.min(tmax, tHit === Infinity ? tmax : tHit), y1 = y + vy * Math.min(tmax, tHit === Infinity ? tmax : tHit);
        const tp = pocketT(x, y, x1, y1);
        if (tp < 1 && (tHit === Infinity || tp * Math.hypot(x1 - x, y1 - y) < tHit)) {
          const px = x + (x1 - x) * tp, py = y + (y1 - y) * tp;
          segs.push({ x, y, x2: px, y2: py });
          return { segs, ghost: null, obj: null, pocket: true };
        }
        if (tHit < Infinity) {
          const gx = x + vx * tHit, gy = y + vy * tHit;
          segs.push({ x, y, x2: gx, y2: gy });
          return { segs, ghost: { x: gx, y: gy }, obj: hit };
        }
        segs.push({ x, y, x2: x1, y2: y1 });
        remain -= tmax;
        if (!Number.isFinite(tw) || tw >= remain + 1e-6) break;
        if (tx < ty) vx = -vx; else vy = -vy;
        x = x1; y = y1;
        x = clamp(x, L, R); y = clamp(y, T, B);
        bounces++;
      }
      return { segs, ghost: null, obj: null };
    },
    drawCueRing(ctx, X, Y, k, last) {
      if (!last || k < 0.2) return;
      const col = TEAM_COL[last.team] || TEAM_COL[0], rad = (SPR / 2 + 1) * k;
      ctx.globalAlpha = k;
      paintRing(ctx, X, Y, rad + 0.7, rad + 2.1, '#0e1018');
      paintRing(ctx, X, Y, rad - 0.2, rad + 1.3, col);
      ctx.globalAlpha = 1;
    },
    drawAim(ctx, b, D, C) {
      if (!C || C.st !== 'on' || b.over) return;
      let who = null, bd = GUIDE;
      for (const u of b.u) {
        if (u.dead || u.summon || u.hidden || u.airborne || outOf(u)) continue;
        const d = Math.hypot(C.x - u.x, C.y - (u.y - 2));
        if (d < bd) { bd = d; who = u; }
      }
      if (!who) return;
      const col = TEAM_COL[who.team], ang = cueHitAng(who, C), path = BIL.aimPath(D, C.x, C.y, ang), r = D.S.r;
      ctx.save(); ctx.imageSmoothingEnabled = false; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
      ctx.globalAlpha = 0.4; ctx.strokeStyle = '#0e1018'; ctx.lineWidth = 3;
      for (const s of path.segs) dashSeg(ctx, s.x, s.y, s.x2, s.y2, 6, 4);
      ctx.globalAlpha = 0.7; ctx.strokeStyle = col; ctx.lineWidth = 2;
      for (const s of path.segs) dashSeg(ctx, s.x, s.y, s.x2, s.y2, 6, 4);
      if (path.ghost && path.obj) {
        const g = path.ghost, o = path.obj, nx = o.x - g.x, ny = o.y - g.y, nd = Math.hypot(nx, ny) || 1;
        ctx.globalAlpha = 0.22; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(g.x, g.y, r, 0, TAU); ctx.fill();
        ctx.globalAlpha = 0.85; ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(g.x, g.y, r, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#0e1018'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + nx / nd * 22, o.y + ny / nd * 22); ctx.stroke();
        ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + nx / nd * 22, o.y + ny / nd * 22); ctx.stroke();
      }
      ctx.restore();
    },
    // ---------- 그리기 ----------
    floor(x, st) {
      if (!st.billiard) return;
      const L = TB.L, R = TB.R, T = TB.T, B = TB.B;
      x.fillStyle = '#5a3218'; x.fillRect(AR.x, AR.y, AR.w, AR.h); // 나무 테두리
      for (let i = 0; i < 140; i++) { x.fillStyle = i % 2 ? 'rgba(0,0,0,0.16)' : 'rgba(255,200,140,0.08)'; x.fillRect(AR.x + (i * 53) % AR.w, AR.y + (i * 97) % AR.h, 6 + (i % 3) * 4, 1); }
      x.fillStyle = '#1d6b3c'; x.fillRect(L - 4, T - 4, R - L + 8, B - T + 8); // 쿠션
      x.fillStyle = '#16582f'; x.fillRect(L - 4, T - 4, R - L + 8, 2); x.fillRect(L - 4, T - 4, 2, B - T + 8);
      x.fillStyle = '#23804a'; x.fillRect(L, T, R - L, B - T); // 천
      for (let i = 0; i < 420; i++) { x.fillStyle = i % 2 ? 'rgba(0,30,10,0.13)' : 'rgba(180,255,200,0.06)'; x.fillRect(L + (i * 71) % (R - L), T + (i * 131) % (B - T), 1, 1); }
      const g = x.createRadialGradient(180, MID, 40, 180, MID, 260); g.addColorStop(0, 'rgba(255,255,220,0.10)'); g.addColorStop(1, 'rgba(0,0,0,0.18)'); x.fillStyle = g; x.fillRect(L, T, R - L, B - T);
      // 헤드 스트링·스팟
      x.fillStyle = 'rgba(255,255,255,0.22)'; for (const yy of [T + (B - T) * 0.25, T + (B - T) * 0.75]) for (let i = L + 4; i < R - 4; i += 6) x.fillRect(i, Math.round(yy), 3, 1);
      x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(179, MID - 1, 2, 2);
      // 다이아몬드
      x.fillStyle = '#f0e4c0';
      for (let k = 1; k < 4; k++) { const xx = Math.round(L + (R - L) * k / 4); x.fillRect(xx - 1, AR.y + 3, 2, 2); x.fillRect(xx - 1, AR.y + AR.h - 5, 2, 2); }
      for (let k = 1; k < 8; k++) { if (k === 4) continue; const yy = Math.round(T + (B - T) * k / 8); x.fillRect(AR.x + 3, yy - 1, 2, 2); x.fillRect(AR.x + AR.w - 5, yy - 1, 2, 2); }
      // 포켓
      for (const P of POCKETS) {
        const [px, py, rr] = HOLE(P);
        x.fillStyle = '#2a1a10'; x.beginPath(); x.arc(px, py, rr + 3, 0, TAU); x.fill();
        x.fillStyle = '#060608'; x.beginPath(); x.arc(px, py, rr, 0, TAU); x.fill();
        x.fillStyle = 'rgba(255,255,255,0.08)'; x.beginPath(); x.arc(px - 2, py - 2, rr - 4, Math.PI, Math.PI * 1.5); x.fill();
      }
    },
    drawUnder(ctx, b, thumb) {
      const D = b.bil; if (!D) return;
      ctx.save(); ctx.imageSmoothingEnabled = false;
      for (const o of D.balls) {
        if (o.st === 'in' || o.st === 'wait') continue;
        const k = o.st === 'sink' ? Math.max(0, 1 - o.sink.t / 0.3) : 1, X = o.x, Y = o.y;
        if (k <= 0.02) continue;
        if (b._v3dStand && o.st === 'on') { const spr = ballSpr(o.n); b._v3dStand.push({ x: X, y: Y, w: SPR + 8, h: SPR + 20, draw: c => { c.imageSmoothingEnabled = false; c.drawImage(spr, Math.round(X - SPR / 2), Math.round(Y - SPR / 2 - 3), SPR, SPR); if (o.n === 0) BIL.drawCueRing(c, X, Y - 3, 1, D.last); } }); continue; }
        ctx.globalAlpha = 0.32 * k; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(X + 3, Y + 5, (SPR / 2) * k, (SPR * 0.28) * k, 0, 0, TAU); ctx.fill();
        ctx.globalAlpha = 1;
        const s = SPR * k; ctx.drawImage(ballSpr(o.n), Math.round(X - s / 2), Math.round(Y - s / 2), Math.round(s), Math.round(s));
        if (o.n === 0) BIL.drawCueRing(ctx, X, Y, k, D.last);
      }
      // 포켓에 빠지는 캐릭터 (작아지며 빨려 들어감)
      for (const f of D.sinks) {
        const k = Math.min(1, f.t / 0.5), sc = 1 - k * 0.9, spr = Sprites.get(f.def); if (!spr) continue;
        ctx.save(); ctx.globalAlpha = 1 - k * 0.6; ctx.translate(Math.round(f.x0 + (f.x - f.x0) * k), Math.round(f.y0 + (f.y - f.y0) * k)); ctx.rotate(k * 4); ctx.scale(spriteSX(f.def, false, f.face) * sc, sc); Sprites.draw(ctx, spr, 0); ctx.restore();
      }
      ctx.restore();
    },
    drawOver(ctx, b) {
      const D = b.bil; if (!D || b._v3d) return;
      BIL.drawAim(ctx, b, D, D.cue);
    },
    drawTop(ctx, b) {
      const D = b.bil; if (!D) return;
      if (b._v3d) { const self = this; b._v3d.hud(c => self.drawTop(c, b)); return; }
      ctx.save(); ctx.textBaseline = 'middle';
      // 그룹·남은 공 (위 가운데)
      ctx.imageSmoothingEnabled = false;
      const w0 = 196, x0 = 180 - w0 / 2, y0 = AR.y + 1;
      ctx.fillStyle = 'rgba(14,16,24,0.8)'; ctx.fillRect(x0, y0, w0, 31);
      for (let t = 0; t < 2; t++) {
        const yy = y0 + 8 + t * 15, g = D.grp[t], L = BIL.left(D, t);
        ctx.fillStyle = TEAM_COL[t]; ctx.fillRect(x0, yy - 6, 3, 13);
        ctx.font = `bold 9px ${FONT}`; ctx.textAlign = 'left'; ctx.fillStyle = TEAM_COL[t]; ctx.fillText(TN(t), x0 + 6, yy + 0.5);
        ctx.fillStyle = '#e8ecf4'; ctx.fillText(g ? GN[g] : '미정', x0 + 24, yy + 0.5);
        if (g) {
          const nums = g === 'solid' ? [1, 2, 3, 4, 5, 6, 7] : [9, 10, 11, 12, 13, 14, 15];
          nums.forEach((n, i) => { const o = D.balls.find(q => q.n === n), on = o && o.st === 'on', bx = x0 + 68 + i * 14, by = yy - 6;
            ctx.globalAlpha = on ? 1 : 0.22; ctx.drawImage(hudSpr(n), bx, by); });
          ctx.globalAlpha = 1;
          ctx.textAlign = 'right'; ctx.fillStyle = L === 0 ? '#ffe27a' : '#c8cede'; ctx.fillText(L === 0 ? '→8번!' : `${L}`, x0 + w0 - 3, yy + 0.5);
        } else { ctx.font = `8px ${FONT}`; ctx.fillStyle = '#a8b0c0'; ctx.fillText('먼저 넣은 공이 내 그룹', x0 + 50, yy + 0.5); }
      }
      // 안내 (전투는 멈추지 않음)
      const A = D.ann;
      if (A) {
        const t = A.t, inn = Math.min(1, t / 0.15), out = t > A.dur - 0.3 ? Math.max(0, (A.dur - t) / 0.3) : 1, a = inn * out, cy = 300, hh = 44 * easeOut(inn);
        ctx.globalAlpha = 0.72 * a; ctx.fillStyle = '#0e1018'; ctx.fillRect(0, cy - hh / 2, W, hh);
        ctx.globalAlpha = a; ctx.fillStyle = A.col; ctx.fillRect(0, cy - hh / 2, W, 2); ctx.fillRect(0, cy + hh / 2 - 2, W, 2);
        const pop = t < 0.22 ? 0.6 + 0.4 * easeOut(t / 0.22) * 1.08 : 1;
        ctx.textAlign = 'center'; ctx.font = `bold ${Math.round(20 * pop)}px ${FONT}`; ctx.lineWidth = 4; ctx.strokeStyle = '#0e1018';
        ctx.strokeText(A.big, 180, cy - 7); ctx.fillStyle = '#ffe27a'; ctx.fillText(A.big, 180, cy - 7);
        ctx.font = `bold 10px ${FONT}`; ctx.fillStyle = A.col; ctx.strokeText(A.sub, 180, cy + 12); ctx.fillText(A.sub, 180, cy + 12);
      }
      ctx.restore();
    },
  };

  STAGE_HOOKS.push(BIL);
  if (window.StageExt4 && window.StageExt4.FX_HOOKS) window.StageExt4.FX_HOOKS.push(BIL);
  window.BILLIARD = { BIL, POCKETS, ballSpr, hudSpr, SPR, aiSteer: (b, u, e, A, W) => BIL.aiSteer(b, u, e, A, W) };
})();

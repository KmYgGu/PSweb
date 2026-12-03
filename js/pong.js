/**
 * 퐁 — 물풍선 공병 (오리지널 캐릭터: 하늘색 우비·노란 고글·물탱크 배낭을 멘 개구리 소년). 바둑판 칸에 맞춰 물폭탄을 놓는 캐릭터
 *  1. 물폭탄 설치 : 서 있는 칸에 물폭탄 → 4초 뒤 상하좌우로만 물줄기(칸 단위, 처음 3칸). 처음엔 2개, 아이템으로 최대 6개
 *                   물줄기에 다른 물폭탄이 있으면 남은 시간과 상관없이 같이 터짐(퐁끼리도). 퐁도 맞음. 물폭탄은 오브젝트 → 캐릭터가 못 지나감
 *                   (놓을 때 그 칸에 서 있던 캐릭터는 벗어날 때까지 통과)
 *  2. 보급 비행기 : 7초마다 왼쪽 또는 오른쪽에서 비행기 → 아이템 투하 (누구나 주움). 바닥의 아이템은 물줄기에 닿으면 사라짐
 *                   물폭탄(퐁: 최대 개수 +1 / 다른 캐릭터: 무작위 스킬 하나 쿨타임 초기화) · 물약(퐁: 물줄기 +1칸 / 다른 캐릭터: 공격력 조금 증가) · 롤러스케이트(이동 속도 조금 증가)
 *  3. 밀어 차기 : (자동) 퐁이 가는 곳에 물폭탄이 있으면 상하좌우 중 가까운 방향으로 무언가에 부딪힐 때까지 참. 밀리는 중에도 터질 수 있음
 *  4. 글러브   : (자동) 밀어 차기를 못 쓸 때 스킬을 쓸 수 있는 상황이면 물폭탄을 가까운 방향으로 5칸 던짐. 날아가는 중엔 안 터지고 땅에 닿아야 터짐.
 *                벽까지 5칸이 안 되면 반대쪽 끝에서 남은 칸만큼 날아옴. 떨어질 칸이 막혀 있으면 한 칸씩 더 감
 *  5. 보글보글 : 물폭탄으로 체력이 0이 된 캐릭터(퐁 자신 포함)는 물방울에 갇힘 — 느리게 이동만 가능, 피해 안 받음.
 *                일정 시간 상대에게 닿지 않으면 체력을 조금 회복하고 탈출(탈출할 때마다 갇히는 시간 증가). 갇힌 채 상대에게 닿으면 상대 승리
 *  난수는 전부 Math.random/rand (전투 중 시드 난수). 그리기 코드는 난수·전투 값을 바꾸지 않음 (b.time 기반)
 *  그림: 지금은 16x16 글자 도트(sprite.rows). PNG 스프라이트가 생기면 sprite 에 src/back(assets/pong/) 을 넣으면 됨
 */
(() => {
  const TAU = Math.PI * 2, ID = 'pong', COL = '#3d9be0', WATER = '#5ec8ff', WATER2 = '#d8f6ff';
  const CS = 40; // 칸 크기 (px) — 물폭탄 크기·물줄기 굵기·사거리(칸 수 × CS)가 모두 이 크기에 비례
  const D = {
    bomb: { fuse: 4, range: 3, maxCap: 6, rangeCap: 7, mult: 2.6 },
    slide: 300,
    glove: { cells: 5, cellT: 0.1, base: 0.2, h: 54 },
    plane: { spd: 150, items: 2, life: 16, maxItems: 6 },
    bubble: { base: 3, add: 1.5, heal: 0.12 },
  };
  const isP = u => !!(u && u.def && u.def.id === ID);
  const held = b => !!(window.BSB_HELD && window.BSB_HELD(b));
  const P0 = b => b.pong || (b.pong = { bombs: [], streams: [], items: [], planes: [], nid: 0 });
  const PG = u => u.pg || (u.pg = { max: 2, range: D.bomb.range, sk: 0 });
  const slotOf = (u, id) => u.skills.findIndex(s => s.id === id);
  const canAct = u => !u.dead && !u.blocked('blocksAct') && !u.blocked('blocksSkill') && !u.status('pgBubble');
  const mod = (a, n) => ((a % n) + n) % n;

  // ---------- 바둑판 (경기장 칸 b.play 안을 CS 칸으로 나눔, 가운데 정렬) ----------
  function grid(b) { if (b._pgG && b._pgG.P === (b.play || AR)) return b._pgG; const P = b.play || AR, cols = Math.max(3, Math.floor(P.w / CS)), rows = Math.max(3, Math.floor(P.h / CS));
    return (b._pgG = { P, cols, rows, ox: P.x + (P.w - cols * CS) / 2, oy: P.y + (P.h - rows * CS) / 2 }); }
  const cx = (G, i) => G.ox + (i + 0.5) * CS, cy = (G, j) => G.oy + (j + 0.5) * CS;
  function cellOf(b, x, y) { const G = grid(b); return { i: Math.max(0, Math.min(G.cols - 1, Math.floor((x - G.ox) / CS))), j: Math.max(0, Math.min(G.rows - 1, Math.floor((y - G.oy) / CS))) }; }
  function cellBlocked(b, i, j) { // 경기장 밖·건물·원형 경기장 밖
    const G = grid(b); if (i < 0 || j < 0 || i >= G.cols || j >= G.rows) return true;
    const x = cx(G, i), y = cy(G, j); if (b.blockAt(x, y - 4, 4)) return true;
    const C = b.stage && b.stage.circle; if (C && Math.hypot(x - C.cx, y - C.cy) > b.circleR() - 10) return true;
    return false;
  }
  const bombAt = (b, i, j, not) => P0(b).bombs.find(B => !B.dead && B !== not && B.mode !== 'fly' && B.i === i && B.j === j);
  const unitOn = (b, x, y) => b.u.some(o => !o.dead && !o.airborne && !o.hidden && Math.hypot(o.x - x, o.y - y) < 13 + o.pad);
  const dir4 = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? [dx >= 0 ? 1 : -1, 0] : [0, dy >= 0 ? 1 : -1];

  // ---------- 물폭탄 ----------
  function placeBomb(b, u) {
    const L = P0(b), G = grid(b), c = cellOf(b, u.x, u.y);
    if (cellBlocked(b, c.i, c.j) || bombAt(b, c.i, c.j)) return null;
    const x = cx(G, c.i), y = cy(G, c.j), pass = new Set(b.u.filter(o => !o.dead && Math.abs(o.x - x) < CS / 2 + 11 + o.pad && Math.abs(o.y - 4 - y) < CS / 2 + 11 + o.pad));
    const B = { id: ++L.nid, owner: u, i: c.i, j: c.j, x, y, t: 0, fuse: D.bomb.fuse, range: PG(u).range, mode: 'rest', pass, dir: null, fly: null, dead: false };
    L.bombs.push(B); b.ring(x, y, 3, 16, 0.2, WATER); b.stats.pgBomb = (b.stats.pgBomb || 0) + 1; return B;
  }
  // 터짐: 상하좌우로 range 칸. 막힌 칸(벽·건물)에서 멈춤, 다른 물폭탄이 있는 칸은 포함하고 그 물폭탄도 즉시 터짐(연쇄) 후 멈춤
  function explode(b, B0) {
    const L = P0(b), G = grid(b), queue = [B0]; B0.dead = true;
    while (queue.length) {
      const B = queue.shift(), arms = [];
      if (B.mode === 'slide') { const c = cellOf(b, B.x, B.y); B.i = c.i; B.j = c.j; }
      const x0 = cx(G, B.i), y0 = cy(G, B.j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let n = 0;
        for (let s = 1; s <= B.range; s++) { const i = B.i + di * s, j = B.j + dj * s; if (cellBlocked(b, i, j)) break; n = s;
          const o = bombAt(b, i, j); if (o) { o.dead = true; queue.push(o); b.stats.pgChain = (b.stats.pgChain || 0) + 1; break; } }
        arms.push({ di, dj, n }); }
      const S = { x: x0, y: y0, arms, t: 0, dur: 0.45, owner: B.owner, hit: new Set() }; L.streams.push(S);
      streamHits(b, S);
      b.shock(x0, y0, 4, 20, WATER2, 0.3, 3); b.stats.pgBoom = (b.stats.pgBoom || 0) + 1;
    }
    playSfx('splash');
  }
  // 물줄기 판정: 가로 팔·세로 팔 사각형 안의 캐릭터(공중 제외), 물줄기마다 한 번. 물줄기가 보이는 동안(0.35초) 들어온 캐릭터도 맞음
  function streamHits(b, S) {
    const A = S.arms, L1 = A[1].n, R1 = A[0].n, D1 = A[2].n, U1 = A[3].n;
    for (const o of b.u.slice()) { if (o.dead || o.airborne || o.hidden || S.hit.has(o)) continue; const hw = CS * 0.5 + o.pad * 0.5;
      const inH = Math.abs(o.y - S.y) < hw && o.x >= S.x - (L1 + 0.5) * CS && o.x <= S.x + (R1 + 0.5) * CS, inV = Math.abs(o.x - S.x) < hw && o.y >= S.y - (U1 + 0.5) * CS && o.y <= S.y + (D1 + 0.5) * CS;
      if (!inH && !inV) continue; S.hit.add(o); waterHit(b, S.owner, o); if (b.over) return; }
    for (const it of P0(b).items) { if (it.done || it.t < it.fall) continue; // 바닥에 떨어진 아이템은 물줄기에 쓸려 사라짐
      const inH = Math.abs(it.y - S.y) < CS * 0.5 && it.x >= S.x - (L1 + 0.5) * CS && it.x <= S.x + (R1 + 0.5) * CS, inV = Math.abs(it.x - S.x) < CS * 0.5 && it.y >= S.y - (U1 + 0.5) * CS && it.y <= S.y + (D1 + 0.5) * CS;
      if (inH || inV) { it.done = true; b.sparks(it.x, it.y - 12, WATER2, 6, 120); b.stats.pgItemLost = (b.stats.pgItemLost || 0) + 1; } }
  }
  function waterHit(b, src, o) {
    if (o.status('pgBubble')) return; const s = src && !src.dead ? src : o;
    b._pgWater = true; try { b.damage(s, o, s.st.atk * D.bomb.mult, { element: 'blunt', delivery: 'ranged', noCrit: true, pgWater: true, selfHit: s === o, color: '#bfeaff' }); } finally { b._pgWater = false; }
    if (!o.dead) { b.sparks(o.x, o.y - 14, WATER2, 6, 140); b.stats.pgHit = (b.stats.pgHit || 0) + 1; if (o === src) b.stats.pgSelf = (b.stats.pgSelf || 0) + 1; }
  }

  // ---------- 밀어 차기 / 글러브 (퐁이 물폭탄에 부딪힐 때 자동) ----------
  function useSlot(b, u, id) { const i = slotOf(u, id); if (i < 0 || u.skillT[i] > 0 || !canAct(u)) return false; u.skillT[i] = u.skills[i].cd; charSfx(u, id); b.hooks.onSkill && b.hooks.onSkill(u, u.skills[i].name, null); return true; }
  function tryKick(b, u, B, d) {
    const i = slotOf(u, 'pgKick'); if (i < 0 || u.skillT[i] > 0 || !canAct(u)) return false;
    const ni = B.i + d[0], nj = B.j + d[1], G = grid(b); if (cellBlocked(b, ni, nj) || bombAt(b, ni, nj, B) || unitOn(b, cx(G, ni), cy(G, nj))) return false; // 한 칸도 못 가면 차지 않음
    useSlot(b, u, 'pgKick'); B.mode = 'slide'; B.dir = d; B.pass.clear(); b.text(u.x, u.y - 60, '뻥!', WATER2, 10); b.dust(B.x, B.y); b.stats.pgKick = (b.stats.pgKick || 0) + 1; return true;
  }
  function tryGlove(b, u, B, d) {
    const i = slotOf(u, 'pgGlove'); if (i < 0 || u.skillT[i] > 0 || !canAct(u)) return false;
    const G = grid(b), C = D.glove; let n = C.cells, ti, tj;
    for (let k = 0; k < 10; k++, n++) { ti = mod(B.i + d[0] * n, G.cols); tj = mod(B.j + d[1] * n, G.rows); if (!cellBlocked(b, ti, tj) && !bombAt(b, ti, tj, B)) break; } // 벽 너머 → 반대쪽 끝에서 이어서, 막힌 칸이면 한 칸 더
    useSlot(b, u, 'pgGlove'); B.mode = 'fly'; B.pass.clear(); B.fly = { i0: B.i, j0: B.j, d, n, t: 0, dur: C.base + C.cellT * n, ti, tj };
    b.text(u.x, u.y - 60, '던지기!', WATER2, 10); b.stats.pgGlove = (b.stats.pgGlove || 0) + 1; return true;
  }
  const flyPos = (b, B) => { const G = grid(b), F = B.fly, k = Math.min(1, F.t / F.dur), s = F.n * k; // 반대쪽으로 넘어가면 그 끝에서 다시 나옴
    return { x: G.ox + mod(F.i0 + 0.5 + F.d[0] * s, G.cols) * CS, y: G.oy + mod(F.j0 + 0.5 + F.d[1] * s, G.rows) * CS, z: Math.sin(Math.PI * k) * D.glove.h + 4 * Math.abs(Math.sin(Math.PI * s)) }; };

  // ---------- 물폭탄 진행 ----------
  function bombStep(b, B, dt) {
    const G = grid(b); B.t += dt;
    if (B.mode === 'fly') { const F = B.fly; F.t += dt; const p = flyPos(b, B); B.x = p.x; B.y = p.y;
      if (F.t >= F.dur) { B.mode = 'rest'; B.fly = null; let ti = F.ti, tj = F.tj;
        for (let k = 0; k < 10 && (cellBlocked(b, ti, tj) || bombAt(b, ti, tj, B)); k++) { ti = mod(ti + F.d[0], G.cols); tj = mod(tj + F.d[1], G.rows); } // 날아가는 동안 막혔으면 한 칸씩 더
        B.i = ti; B.j = tj; B.x = cx(G, ti); B.y = cy(G, tj); b.dust(B.x, B.y); b.ring(B.x, B.y, 3, 14, 0.2, WATER);
        for (const o of b.u) if (!o.dead && Math.abs(o.x - B.x) < CS / 2 + 11 + o.pad && Math.abs(o.y - 4 - B.y) < CS / 2 + 11 + o.pad) B.pass.add(o); } // 떨어진 칸에 서 있던 캐릭터는 벗어날 때까지 통과
      return; } // 날아가는 중에는 터지지 않음
    if (B.mode === 'slide') { const d = B.dir, tx = cx(G, B.i + d[0]), ty = cy(G, B.j + d[1]), dx = tx - B.x, dy = ty - B.y, dist0 = Math.hypot(dx, dy), st = D.slide * dt;
      if (dist0 <= st) { B.i += d[0]; B.j += d[1]; B.x = tx; B.y = ty; const ni = B.i + d[0], nj = B.j + d[1];
        if (cellBlocked(b, ni, nj) || bombAt(b, ni, nj, B) || unitOn(b, cx(G, ni), cy(G, nj))) { B.mode = 'rest'; B.dir = null; b.dust(B.x, B.y); } }
      else { B.x += dx / dist0 * st; B.y += dy / dist0 * st; } }
    if (B.t >= B.fuse || (B.mode === 'rest' && cellBlocked(b, B.i, B.j))) explode(b, B); // 몬스터볼처럼 벽이 좁혀져 물폭탄 칸이 벽 밖이 되면 그 자리에서 바로 터짐
  }
  // 물폭탄 = 오브젝트: 캐릭터를 밀어내고 진행 방향 반사 (퐁이 가는 쪽이면 밀어 차기 → 글러브 순서로 먼저 시도)
  function blockUnits(b) {
    const L = P0(b), H = CS * 0.42;
    for (const u of b.u) { if (u.dead || u.airborne || u.hidden) continue;
      for (const B of L.bombs) { if (B.dead || B.mode === 'fly') continue;
        const R = 9 + u.pad, ux = u.x, uy = u.y - 4, qx = Math.max(B.x - H, Math.min(ux, B.x + H)), qy = Math.max(B.y - H, Math.min(uy, B.y + H));
        let dx = ux - qx, dy = uy - qy, d = Math.hypot(dx, dy);
        if (B.pass.has(u)) { if (d >= R) B.pass.delete(u); continue; }
        if (d >= R) continue;
        if (isP(u) && B.mode === 'rest') { const dd = dir4(B.x - u.x, B.y - u.y), mv = Math.cos(u.dir) * dd[0] + Math.sin(u.dir) * dd[1];
          if (mv > 0.2 && !(b.aiMode && window.AIMODE && AIMODE.pongHold && AIMODE.pongHold(b, u, dd)) && (tryKick(b, u, B, dd) || tryGlove(b, u, B, dd))) continue; } // AI 모드: 상대 쪽으로 찰 때만
        let nx, ny, pen;
        if (d > 0.001) { nx = dx / d; ny = dy / d; pen = R - d; } else { const o = [[ux - (B.x - H), -1, 0], [B.x + H - ux, 1, 0], [uy - (B.y - H), 0, -1], [B.y + H - uy, 0, 1]].sort((a, c) => a[0] - c[0]); [pen, nx, ny] = [o[0][0] + R, o[0][1], o[0][2]]; }
        u.x += nx * pen; u.y += ny * pen; const p = b.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y;
        let vx = Math.cos(u.dir), vy = Math.sin(u.dir); const dot = vx * nx + vy * ny;
        if (dot < 0) { vx -= 2 * dot * nx; vy -= 2 * dot * ny; u.dir = fixAngle(Math.atan2(vy, vx) + rand(-0.2, 0.2)); u.bnc = (u.bnc || 0) + 1; if (u.v) { const sp = Math.hypot(u.v[0], u.v[1]); u.v = [Math.cos(u.dir) * sp, Math.sin(u.dir) * sp]; } }
        if (u.push) u.push = null; } }
  }



  // ---------- 보급 비행기 · 아이템 ----------
  const ITEMS = ['bomb', 'potion', 'skate'], ITEM_NAME = { bomb: '물폭탄', potion: '물약', skate: '롤러스케이트' };
  function spawnPlane(b) {
    const G = grid(b), side = Math.random() < 0.5 ? 1 : -1, j = 1 + Math.floor(Math.random() * (G.rows - 2)), drops = [];
    const free = []; for (let i = 0; i < G.cols; i++) if (!cellBlocked(b, i, j) && !bombAt(b, i, j)) free.push(i);
    for (let k = 0; k < D.plane.items && free.length; k++) { const n = Math.floor(Math.random() * free.length); drops.push({ i: free.splice(n, 1)[0], kind: ITEMS[Math.floor(Math.random() * 3)] }); }
    P0(b).planes.push({ dir: side, x: side > 0 ? G.P.x - 40 : G.P.x + G.P.w + 40, y: cy(G, j) - 70, j, drops, t: 0 });
    b.hooks.onSystem && b.hooks.onSystem('보급 비행기 등장!'); b.stats.pgPlane = (b.stats.pgPlane || 0) + 1;
  }
  function planeStep(b, Pl, dt) {
    const G = grid(b); Pl.t += dt; Pl.x += Pl.dir * D.plane.spd * dt;
    for (const d of Pl.drops) if (!d.done && (Pl.dir > 0 ? Pl.x >= cx(G, d.i) : Pl.x <= cx(G, d.i))) { d.done = true; if (P0(b).items.length >= D.plane.maxItems) continue;
      P0(b).items.push({ kind: d.kind, x: cx(G, d.i), y: cy(G, Pl.j), t: 0, fall: 0.5, life: D.plane.life }); }
    if (Pl.x < G.P.x - 60 || Pl.x > G.P.x + G.P.w + 60) Pl.done = true;
  }
  function pickItem(b, it, u) {
    it.done = true; const P = isP(u); let msg = ITEM_NAME[it.kind];
    if (it.kind === 'bomb') { if (P) { PG(u).max = Math.min(D.bomb.maxCap, PG(u).max + 1); msg = '물폭탄 +1'; }
      else { const L = u.skills.map((s, i) => i).filter(i => !u.skills[i].hidden && u.skillT[i] > 0.05 && u.skillT[i] < 900); const pool = L.length ? L : u.skills.map((s, i) => i);
        if (pool.length) { const i = pool[Math.floor(Math.random() * pool.length)]; u.skillT[i] = 0; msg = (u.skills[i].name || '스킬') + ' 초기화'; } } }
    else if (it.kind === 'potion') { if (P) { PG(u).range = Math.min(D.bomb.rangeCap, PG(u).range + 1); msg = '물줄기 +1칸'; } else { u.st.atk = Math.round(u.st.atk * 1.06 * 10) / 10; msg = '공격력 ↑'; } }
    else { const n = (u.pgSkate = (u.pgSkate || 0) + 1); if (n <= 5) u.st.spd = Math.round(u.st.spd + 18); msg = '속도 ↑'; }
    b.text(u.x, u.y - 66, msg, WATER2, 10); b.ring(it.x, it.y, 3, 18, 0.25, WATER2); playSfx('buff'); b.stats.pgItem = (b.stats.pgItem || 0) + 1;
  }

  // ---------- 보글보글 (물방울에 갇힘) ----------
  STATUS_DEFS.pgBubble = { name: '물방울', color: '#8ad8ff', tint: '#bfeaff', tintA: 0.3, blocksAct: true, spdMul: 0.35, noResistScale: true, stack: 'ignore',
    onApply(u) { u.action = null; },
    onExpire(u, b) { if (u.dead || b.over) return; u.pgEsc = (u.pgEsc || 0) + 1; b.heal(u, u.maxHp * D.bubble.heal); b.text(u.x, u.y - 70, '탈출!', WATER2, 12); b.burst(u.x, u.y - 18, WATER2, 14); b.stats.pgEscape = (b.stats.pgEscape || 0) + 1; } };
  const oKill = Battle.prototype.kill;
  Battle.prototype.kill = function (tgt, src) {
    if (this._pgWater && !tgt.dead && !tgt.pgPop && !(this.freeze)) { // 물폭탄으로 쓰러짐 → 물방울에 가둠
      tgt.hp = 1; tgt.action = null; tgt.push = null;
      this.applyStatus(tgt, 'pgBubble', D.bubble.base + D.bubble.add * (tgt.pgEsc || 0), src, { noResistScale: true });
      this.text(tgt.x, tgt.y - 76, '보글보글!', WATER2, 12); this.stats.pgTrap = (this.stats.pgTrap || 0) + 1; return;
    }
    return oKill.call(this, tgt, src);
  };
  const oDmg = Battle.prototype.damage;
  Battle.prototype.damage = function (src, tgt, amt, o = {}) { if (tgt && tgt.status && tgt.status('pgBubble') && !tgt.pgPop) return 0; return oDmg.call(this, src, tgt, amt, o); }; // 갇힌 동안 피해 없음
  function bubbleStep(b, u) { // 갇힌 채 상대에게 닿으면 터짐 → 상대 승리
    for (const o of b.u) { if (o.dead || o.team === u.team || o.airborne || o.hidden || o.status('pgBubble') || Math.hypot(o.x - u.x, o.y - u.y) > 15 * (u.size + o.size) + 4) continue;
      u.pgPop = true; b.text(u.x, u.y - 70, '펑!', '#ffffff', 13); b.burst(u.x, u.y - 18, WATER2, 24); b.stats.pgPop = (b.stats.pgPop || 0) + 1; b.kill(u, o); return; }
  }

  // ---------- 스킬 ----------
  SKILLS.pgBomb = { desc: '서 있는 칸에 물폭탄을 놓습니다. 4초 뒤 상하좌우로만 물줄기(처음 3칸)가 뻗어 닿은 캐릭터(퐁 포함)에게 ATK×1.5 피해. 처음엔 2개, 아이템으로 최대 6개까지 놓을 수 있습니다. 물줄기에 다른 물폭탄이 있으면 남은 시간과 상관없이 같이 터집니다. 물폭탄은 오브젝트라 캐릭터가 지나갈 수 없습니다.',
    canUse(u, e, d, b) { if (!e || e.dead) return false; const L = P0(b), n = L.bombs.filter(B => !B.dead && B.owner === u).length; if (n >= PG(u).max) return false;
      const c = cellOf(b, u.x, u.y); if (cellBlocked(b, c.i, c.j) || bombAt(b, c.i, c.j)) return false;
      const ce = cellOf(b, e.x, e.y), line = (ce.i === c.i && Math.abs(ce.j - c.j) <= PG(u).range + 1) || (ce.j === c.j && Math.abs(ce.i - c.i) <= PG(u).range + 1);
      return line || d < 120 || Math.random() < 0.004; },
    use(u, e, b) { if (placeBomb(b, u)) b.text(u.x, u.y - 60, '퐁!', WATER2, 9); } };
  SKILLS.pgPlane = { desc: '7초마다 왼쪽 또는 오른쪽에서 보급 비행기가 날아와 아이템 2개를 떨어뜨립니다(누구나 주움, 물줄기에 닿으면 사라짐). 물폭탄: 퐁은 최대 개수 +1, 다른 캐릭터는 무작위 스킬 하나 쿨타임 초기화. 물약: 퐁은 물줄기 +1칸, 다른 캐릭터는 공격력 ×1.06. 롤러스케이트: 이동 속도 +18.',
    canUse: (u, e, d, b) => b.time > 4 && P0(b).items.length < D.plane.maxItems, use(u, e, b) { spawnPlane(b); } };
  SKILLS.pgKick = { desc: '(자동) 퐁이 가는 곳에 물폭탄이 있으면, 상하좌우 중 가까운 방향으로 무언가(벽·건물·물폭탄·캐릭터)에 부딪힐 때까지 쭉 찹니다. 밀리는 중에도 터질 수 있습니다.', canUse: () => false, use() {} };
  SKILLS.pgGlove = { desc: '(자동) 밀어 차기를 못 쓸 때 스킬을 쓸 수 있는 상황에서 물폭탄에 닿으면, 상하좌우 중 가까운 방향으로 5칸 던집니다. 날아가는 중엔 터지지 않고 땅에 닿아야 터집니다. 벽까지 5칸이 안 되면 반대쪽 끝에서 남은 칸만큼 날아옵니다.', canUse: () => false, use() {} };
  SKILLS.pgBubble = { desc: '(패시브) 물폭탄으로 체력이 0이 된 캐릭터(퐁 자신 포함)는 물방울에 갇혀 느리게 이동만 할 수 있고 피해를 받지 않습니다. 3초(탈출할 때마다 +1.5초) 동안 상대에게 닿지 않으면 최대 체력 12%를 회복하고 탈출, 갇힌 채 상대에게 닿으면 상대의 승리입니다.', canUse: () => false, use() {} };

  // ---------- 그리기 ----------
  function drawBomb(ctx, x, y, B, T) { // 둥근 파란 물풍선 + 매듭 + 하이라이트. 터지기 직전엔 빠르게 부풀었다 줄었다
    const left = B ? B.fuse - B.t : 9, k = left < 1 ? 1 + 0.12 * Math.abs(Math.sin(T * 22)) : 1 + 0.05 * Math.sin(T * 6), r = 9 * k * CS / 28;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y - r - 1));
    ctx.fillStyle = '#123a66'; ctx.beginPath(); ctx.arc(0, 0, r + 1.2, 0, TAU); ctx.fill();
    ctx.fillStyle = left < 1 && Math.floor(T * 12) % 2 ? '#6fd0ff' : '#2f8de0'; ctx.beginPath(); ctx.arc(0, 0, r, 0, TAU); ctx.fill();
    ctx.fillStyle = '#5ab8f4'; ctx.beginPath(); ctx.arc(-2, -2, r * 0.62, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillRect(-r * 0.55, -r * 0.6, 3, 3); ctx.fillRect(-r * 0.55 + 3, -r * 0.6 - 1, 1, 1);
    ctx.fillStyle = '#1e6ab8'; ctx.fillRect(-2, -r - 3, 4, 3); ctx.fillStyle = '#f2c84a'; ctx.fillRect(-1, -r - 5, 2, 2); // 매듭 + 노란 끈
    ctx.restore();
  }
  // 십자 물줄기 (도트): 섬광·거품 고리·솟는 물기둥 → 0.07초 만에 쭉 뻗는 4겹 물줄기(출렁임·바깥으로 흐르는 흰 줄·옆 물보라)
  //  → 끝은 거품 머리 + 부채꼴 물보라 → 사라질 땐 터진 곳부터 끝부분 쪽으로 걷혀 나감. 게임 RNG 안 씀(좌표·시간 해시)
  const SPAL = { deep: '#1d5fae', edge: '#2f8de0', body: '#5ec8ff', lite: '#a6e6ff', foam: '#e6f9ff', white: '#ffffff', shadow: 'rgba(10,40,80,0.22)' };
  const sh1 = n => { n = (n ^ 61) ^ (n >>> 16); n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };
  const c01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  function drawStream(ctx, S, T) {
    const t = S.t, p = t / S.dur, LIFT = 6, ST = 2; // ST: 픽셀 블록 크기
    const grow = 1 - Math.pow(1 - c01(t / 0.07), 3);
    const thick = t < 0.05 ? 0.55 + 0.45 * t / 0.05 : p < 0.55 ? 1 - 0.12 * (p - 0.11) / 0.44 : Math.max(0, 0.88 - 0.45 * (p - 0.55) / 0.45);
    const tail = p < 0.55 ? 0 : Math.min(1, Math.pow((p - 0.55) / 0.42, 1.3)); // 중심 → 끝으로 걷힘
    const HW = CS * 0.42 * thick, sx = Math.round(S.x), sy = Math.round(S.y), cy = sy - LIFT;
    const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), w, h); };
    ctx.save();
    for (const A of S.arms) { if (!A.n) continue; const L = A.n * CS * grow, s0 = L * tail; ctx.fillStyle = SPAL.shadow; // 바닥 그림자
      if (A.di) ctx.fillRect(Math.round(sx + A.di * (A.di > 0 ? s0 : L)), sy - HW * 0.5, Math.round(L - s0), Math.round(HW));
      else ctx.fillRect(sx - HW * 0.6, Math.round(sy + A.dj * (A.dj > 0 ? s0 : L)), Math.round(HW * 1.2), Math.round(L - s0)); }
    for (let ai = 0; ai < S.arms.length; ai++) { const A = S.arms[ai]; if (!A.n) continue;
      const L = A.n * CS * grow, s0 = L * tail, horiz = !!A.di, dir = A.di || A.dj;
      const R = (u, v, lu, lv, c) => { const X = horiz ? sx + dir * u - (dir < 0 ? lu : 0) : sx + v, Y = horiz ? cy + v : cy + dir * u - (dir < 0 ? lu : 0);
        px(X, Y, horiz ? lu : lv, horiz ? lv : lu, c); };
      for (let u = Math.floor(s0 / ST) * ST; u < L; u += ST) { const k = u / ST | 0;
        const taper = (1 + 0.25 * c01(1 - (L - u) / 12)) * (tail > 0 ? 0.35 + 0.65 * c01((u - s0) / 14) : 1);
        const wave = Math.sin(u * 0.32 - t * 46) * 1.6 + Math.sin(u * 0.11 - t * 23 + ai) * 1.2;
        const hw = Math.max(1, HW * taper + wave * thick), jit = (sh1(k * 17 + (t * 30 | 0) * 911 + ai) - 0.5) * 2 * thick;
        R(u, -hw - 1 + jit, ST, (hw + 1) * 2 - jit, SPAL.deep); R(u, -hw, ST, hw * 2, SPAL.edge); R(u, -hw * 0.78, ST, hw * 1.45, SPAL.body);
        R(u, -hw * 0.5 - wave * 0.4, ST, hw * 0.75, SPAL.lite); if (thick > 0.3) R(u, -hw * 0.22 - wave * 0.4, ST, Math.max(2, hw * 0.3), SPAL.foam); }
      for (let q = 0; q < 7; q++) { const lane = (sh1(q * 53 + ai) - 0.5) * 1.1, len = 6 + 8 * sh1(q + ai * 5); // 흐르는 흰 줄
        const u = ((sh1(q * 97 + ai * 13) * 200 + t * 520) % (L + 30)) - 10; if (u < s0 || u + len > L - 4) continue; R(u, lane * HW - 1, len, 2, SPAL.white); }
      if (thick > 0.15) for (let q = 0; q < 10; q++) { const sd = q * 71 + ai * 977, u = sh1(sd) * L; if (u < s0) continue; // 옆 물보라
        const life = (t * 6 + sh1(sd + 1)) % 1, v = (sh1(sd + 2) < 0.5 ? -1 : 1) * (HW + 2 + life * 9); R(u + life * 10, v - 1, 2, 2, life < 0.5 ? SPAL.foam : SPAL.lite); }
      if (s0 < L - 2 && thick > 0.05) { const ex = horiz ? sx + dir * L : sx, ey = horiz ? cy : cy + dir * L; // 끝: 거품 머리 + 부채꼴 물보라
        const r = HW * (1.3 + 0.1 * Math.sin(t * 50 + ai)), fr = (t * 30 | 0) * 53 + ai * 7;
        for (const [rr, c, j] of [[r, SPAL.body, 5], [r * 0.75, SPAL.lite, 4], [r * 0.42, SPAL.white, 2]])
          for (let a = -rr; a <= rr; a += ST) { const b2 = Math.sqrt(Math.max(0, rr * rr - a * a)) * 0.45 + sh1(fr + (a | 0) * 3 + j) * j, o = dir * b2 * 0.5;
            if (horiz) px(ex - b2 + o, ey + a, b2 * 2, ST, c); else px(ex + a, ey - b2 + o, ST, b2 * 2, c); }
        for (let q = 0; q < 14; q++) { const sd = q * 389 + ai * 41, life = (t * 4.5 + sh1(sd)) % 1, spread = (sh1(sd + 3) - 0.5) * 2.4;
          const fw = 2 + life * 20 * (0.6 + sh1(sd + 4)), fs = spread * (HW * 0.6 + life * 14);
          px(horiz ? ex + dir * fw : ex + fs, horiz ? ey + fs : ey + dir * fw, 2, 2, life < 0.4 ? SPAL.white : life < 0.75 ? SPAL.lite : SPAL.body); } }
    }
    if (t < 0.09) { const r = CS * 0.35 + CS * 0.5 * t / 0.09, c = t < 0.03 ? SPAL.white : SPAL.foam; // 중심 섬광
      for (let yy = -r * 0.8; yy <= r * 0.8; yy += ST) { const ww = Math.sqrt(Math.max(0, r * r - (yy / 0.8) * (yy / 0.8))); px(sx - ww, cy + yy, ww * 2, ST, c); } }
    if (t < 0.3) { const rr = CS * (0.3 + 1.1 * Math.pow(c01(t / 0.3), 0.6)); // 거품 고리
      for (let q = 0; q < 28; q++) { if ((q + (t * 40 | 0)) % 3 === 0) continue; const an = q / 28 * TAU;
        px(sx + Math.cos(an) * rr - 1, cy + Math.sin(an) * rr * 0.55 - 1, 2, 2, t < 0.15 ? SPAL.white : SPAL.lite); } }
    if (thick > 0.05 && tail < 0.05) { const r = HW * 1.25 * (1 + 0.08 * Math.sin(t * 60)); // 중심 물덩이 + 솟는 물기둥
      for (const [rr, c] of [[r + 2, SPAL.deep], [r, SPAL.body], [r * 0.7, SPAL.foam], [r * 0.38, SPAL.white]])
        for (let yy = -rr; yy <= rr; yy += ST) { const ww = Math.sqrt(Math.max(0, rr * rr - yy * yy)); px(sx - ww, cy + yy, ww * 2, ST, c); }
      const up = CS * 0.9 * Math.sin(Math.PI * c01(t / 0.3));
      for (let yy = 0; yy < up; yy += ST) { const w2 = HW * 0.55 * (1 - yy / (up + 1)) + 1; px(sx - w2, cy - r * 0.4 - yy, w2 * 2, ST, yy % 6 < 2 ? SPAL.foam : SPAL.lite); } }
    ctx.restore();
  }
  function drawItem(ctx, it, T) { // 비눗방울 안의 아이템 아이콘 (떨어지는 중이면 위에서)
    const fall = Math.max(0, 1 - it.t / it.fall), z = fall * fall * 70, bob = Math.sin(T * 4 + it.x) * 1.5, blink = it.life - it.t < 2 && Math.floor(T * 8) % 2;
    if (blink) return; const x = Math.round(it.x), y = Math.round(it.y - 12 - z + bob);
    ctx.save(); ctx.globalAlpha = 0.3; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(it.x, it.y, 7, 2.5, 0, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = 'rgba(200,240,255,0.35)'; ctx.beginPath(); ctx.arc(x, y, 9, 0, TAU); ctx.fill(); ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 1; ctx.stroke();
    if (it.kind === 'bomb') { ctx.fillStyle = '#2f8de0'; ctx.beginPath(); ctx.arc(x, y + 1, 4.5, 0, TAU); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillRect(x - 3, y - 2, 2, 2); ctx.fillStyle = '#f2c84a'; ctx.fillRect(x - 1, y - 5, 2, 2); }
    else if (it.kind === 'potion') { ctx.fillStyle = '#d8e8f0'; ctx.fillRect(x - 1, y - 6, 3, 3); ctx.fillStyle = '#7a5aff'; ctx.fillRect(x - 3, y - 3, 7, 7); ctx.fillStyle = '#b8a8ff'; ctx.fillRect(x - 2, y - 2, 2, 3); }
    else { ctx.fillStyle = '#e04a4a'; ctx.fillRect(x - 4, y - 4, 4, 6); ctx.fillRect(x - 4, y, 8, 3); ctx.fillStyle = '#fff'; ctx.fillRect(x - 4, y - 1, 8, 1); ctx.fillStyle = '#333'; ctx.fillRect(x - 3, y + 3, 2, 2); ctx.fillRect(x + 2, y + 3, 2, 2); }
    ctx.fillStyle = '#ffffff'; ctx.fillRect(x - 6, y - 6, 2, 2); ctx.restore();
  }
  function drawPlane(ctx, Pl, T) { // 작은 노란 프로펠러 수송기 (진행 방향을 봄)
    ctx.save(); ctx.translate(Math.round(Pl.x), Math.round(Pl.y + Math.sin(T * 3) * 2)); ctx.scale(Pl.dir, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.ellipse(0, 70, 20, 5, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#3a3a48'; ctx.fillRect(-19, -5, 34, 11); ctx.fillStyle = '#f2c84a'; ctx.fillRect(-18, -4, 32, 9); ctx.fillStyle = '#ffe48a'; ctx.fillRect(-18, -4, 32, 2);
    ctx.fillStyle = '#e0a020'; ctx.fillRect(-6, -1, 12, 14); ctx.fillRect(-20, -11, 6, 8); // 날개·꼬리
    ctx.fillStyle = '#7fd0ff'; ctx.fillRect(6, -3, 5, 3); ctx.fillStyle = '#3d9be0'; ctx.fillRect(-14, 0, 4, 2);
    ctx.fillStyle = '#555'; ctx.fillRect(14, -1, 3, 3); ctx.fillStyle = 'rgba(220,220,230,0.8)'; const pr = Math.abs(Math.sin(T * 40)) * 8; ctx.fillRect(17, 0 - pr, 1, pr * 2 + 1); // 프로펠러
    ctx.restore();
  }
  function drawBubble(ctx, u, T) { const s = u.status('pgBubble'); if (!s) return; const r = 22 + u.pad + Math.sin(T * 5) * 1.5, y = u.y - 18;
    ctx.save(); ctx.globalAlpha = 0.28; ctx.fillStyle = '#9fe4ff'; ctx.beginPath(); ctx.arc(u.x, y, r, 0, TAU); ctx.fill(); ctx.globalAlpha = 0.85; ctx.strokeStyle = '#e8fbff'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.globalAlpha = 0.9; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(u.x - r * 0.45, y - r * 0.45, 3.5, 0, TAU); ctx.fill(); ctx.fillRect(u.x - r * 0.2, y - r * 0.7, 2, 2);
    const k = Math.max(0, Math.min(1, s.t / s.dur)); ctx.globalAlpha = 0.9; ctx.strokeStyle = '#5ec8ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(u.x, y, r + 3, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke(); ctx.restore(); } // 바깥 고리 = 탈출까지 남은 시간

  // ---------- 스테이지 훅 (모든 스테이지) ----------
  STAGE_HOOKS.push({
    match: () => false,
    step(b, dt) {
      if (!b.pong || b.over || held(b)) return;
      const L = b.pong;
      for (const B of L.bombs.slice()) if (!B.dead) bombStep(b, B, dt);
      blockUnits(b);
      for (const u of b.u) if (!u.dead && u.status('pgBubble')) bubbleStep(b, u);
      for (const S of L.streams) { S.t += dt; if (S.t < 0.35 && !b.over) streamHits(b, S); }
      for (const Pl of L.planes) planeStep(b, Pl, dt);
      for (const it of L.items) { it.t += dt; if (it.t > it.life) it.done = true; if (it.done || it.t < it.fall) continue;
        for (const u of b.u) if (!u.dead && !u.airborne && !u.hidden && !u.summon && !u.status('pgBubble') && Math.hypot(u.x - it.x, u.y - it.y) < 14 + u.pad) { pickItem(b, it, u); break; } }
      L.bombs = L.bombs.filter(B => !B.dead); L.streams = L.streams.filter(S => S.t < S.dur); L.planes = L.planes.filter(Pl => !Pl.done); L.items = L.items.filter(it => !it.done);
    },
    // 바닥 물체: 캐릭터와 함께 y 순서로 그림 (sortItems 는 몬스터볼 캡슐 바닥 등 스테이지 바닥 그림 뒤에 그려짐 — drawUnder 로 그리면 캡슐에 가려짐)
    //  물줄기는 맨 먼저(y 아주 작게) → 캐릭터 아래, 아이템·놓인 물폭탄은 제 y 위치. 직접 플레이(3D)는 drawOver 에서 따로 세움
    sortItems(b) { const L = b.pong; if (!L || b._v3d) return []; const T = b.time, out = [];
      for (const S of L.streams) out.push({ y: -1e6, draw: c => drawStream(c, S, T) });
      for (const it of L.items) if (it.t >= it.fall) out.push({ y: it.y, draw: c => drawItem(c, it, T) });
      for (const B of L.bombs) if (B.mode !== 'fly') out.push({ y: B.y, draw: c => { c.save(); c.globalAlpha = 0.3; c.fillStyle = '#000'; c.beginPath(); c.ellipse(B.x, B.y, 9 * CS / 28, 3 * CS / 28, 0, 0, TAU); c.fill(); c.restore(); drawBomb(c, B.x, B.y, B, T); } });
      return out; },
    drawOver(ctx, b) { const L = b.pong, T = b.time, V = b._v3d;
      if (L) {
        if (V) { for (const S of L.streams) V.floor(c => drawStream(c, S, T)); for (const it of L.items) V.stand({ x: it.x, y: it.y, w: 30, h: 90, draw: c => drawItem(c, it, T) });
          for (const B of L.bombs) if (B.mode !== 'fly') { V.shadow(B.x, B.y, 8, 0.3); V.stand({ x: B.x, y: B.y, w: 30, h: 30, draw: c => drawBomb(c, B.x, B.y, B, T) }); } }
        else for (const it of L.items) if (it.t < it.fall) drawItem(ctx, it, T);
        for (const B of L.bombs) if (B.mode === 'fly') { const p = flyPos(b, B); if (V) { V.shadow(p.x, p.y, 7, 0.25); V.stand({ x: p.x, y: p.y, z: p.z, w: 30, h: 30, draw: c => drawBomb(c, p.x, p.y, B, T) }); }
          else { ctx.save(); ctx.globalAlpha = 0.25; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 7, 2.5, 0, 0, TAU); ctx.fill(); ctx.restore(); drawBomb(ctx, p.x, p.y - p.z, B, T); } }
        for (const Pl of L.planes) { if (V) V.stand({ x: Pl.x, y: Pl.y + 70, z: 70, w: 60, h: 40, draw: c => drawPlane(c, { ...Pl, y: Pl.y + 70 }, T) }); else drawPlane(ctx, Pl, T); }
      }
      for (const u of b.u) if (!u.dead && u.status('pgBubble')) { if (V) V.stand({ x: u.x, y: u.y, w: 70, h: 80, draw: c => drawBubble(c, u, T) }); else drawBubble(ctx, u, T); }
    },
  });

  CHARACTERS.push({
    id: ID, name: '퐁', fullName: '물풍선 공병 퐁', gender: 'male', color: COL,
    stats: { hp: 1000, atk: 42, spd: 240, range: 45, atkRate: 0.85, def: 14, crit: 0.05, critMult: 1.6 },
    attack: { element: 'blunt', delivery: 'melee' },
    resist: { fire: 0.8, elec: 1.2 },
    skills: [
      { id: 'pgBomb', name: '물폭탄 설치', cd: 0.6 },
      { id: 'pgPlane', name: '보급 비행기 등장', cd: 7 },
      { id: 'pgKick', name: '밀어 차기', cd: 2.5 },
      { id: 'pgGlove', name: '글러브', cd: 4 },
      { id: 'pgBubble', name: '보글보글', cd: 0 },
    ],
    passiveDesc: '바둑판 칸에 맞춰 물폭탄을 놓고 상하좌우로 뻗는 물줄기로 싸웁니다. 물폭탄은 퐁 자신도 맞으니 조심!',
    // 임시 16x16 글자 도트: 하늘색 우비 후드 + 노란 고글 + 초록 개구리 얼굴 + 파란 우비 + 물탱크 배낭(회색 띠) + 노란 장화
    sprite: { pal: { H: '#5ab4e8', G: '#e0a020', C: '#c8f4ff', S: '#8ed06a', E: '#2a4a2a', B: '#2f7fc4', W: '#ffffff', A: '#b8c4d0', L: '#f2c84a', D: '#c09020' },
      rows: { 0: '................', 1: '....HHHHHHHH....', 2: '...HHHHHHHHHH...', 3: '...HGGHHHHGGH...', 4: '...GCCGHHGCCG...', 5: '...HGGSSSSGGH...', 6: '...HSSSSSSSSH...', 7: '....SSEEEESS....',
        8: '...ABBBBBBBBA...', 9: '..AABBBWWBBBAA..', 10: '..SABBBBBBBBAS..', 11: '...ABBBBBBBBA...', 12: '....BBB..BBB....', 13: '....LLL..LLL....', 14: '....DDD..DDD....', 15: '................' } },
    lines: {
      skill: {}, // 스킬 대사 없음 (짧은 글자만)
      event: { battleStart: ['물풍선 준비 완료!', '젖을 각오는 됐지?'], lowHp: ['으앗, 축축해…'], stunned: ['개굴…!'], win: ['물바다 대성공!', '개굴개굴~!'], lose: ['내 물풍선이…'] },
    },
  });
})();

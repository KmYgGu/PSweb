/**
 * AI 모드 (스테이지 선택 'AI 모드' 토글, main.js → hooks.aiMode → Battle.aiMode)
 *  이동만 바꿈: 공격·스킬 사용 판단은 기존 자동 그대로, 스킬의 강제 이동(돌진·순간이동 등 u.action)도 그대로.
 *  판단: W.period 초마다(전투 시간 기준) 후보 9개(제자리 + 8방향)를 W.hz 초 앞까지 가볍게 예측해 점수가 가장 높은 쪽으로 이동.
 *   점수 단위는 대략 '체력 %'. 맞을 것 같으면 −(예상 피해 %), 내가 때릴 수 있으면 +(상대 체력 대비 %).
 *   예측 대상(공통 구조): 상대 팀 투사체(b.proj: 위치·속도·반경, 유도/필중 = 제외), 상대가 건 예고 판정(b.tele: 원·선·부채꼴),
 *   상대 돌진(action dash/charge 의 목표점), 예고 없는 근접 스킬(시전 직후). 평타·몸통 박치기는 점수에서 뺌(W.dealK·basic·bump = 0).
 *  결정적: 난수 안 씀, 동점은 후보 순서(제자리 → 오른쪽부터 시계 방향)로 깸 → 리플레이 그대로 재현.
 *  꺼짐 / 탈출맵 / 연습 / 특수 규칙 스테이지(SKIP) / 직접 플레이의 내 팀(aiSkipTeam) / 소환수 / 직접 조작 유닛은 기존 이동 그대로.
 */
(() => {
  // ---------- 가중치 표 (여기만 고치면 됨) ----------
  const W = {
    period: 0.125, // 판단 주기(초) = 1초에 8번
    hz: 0.4,       // 앞을 보는 시간(초)
    steps: 4,      // 예측 단계 수 (hz / steps 초 간격)
    hitK: 1.0,     // 맞음: 예상 피해(내 최대 체력 %) × hitK 만큼 감점
    hitMin: 3,     // 맞음: 최소 감점 (피해가 아주 작아도)
    tele: 8,       // 상대 예고 판정 안에 있게 됨: 감점 (어느 스킬인지 모를 때만. 알면 그 스킬의 피해 % + 행동불능 감점)
    telePad: 8,    // 아는 스킬의 예고 판정: 실제 판정이 예고보다 이만큼 넓다고 봄(px)
    ccK: 6,        // 행동불능(기절·빙결 등) 1초당 감점 (피해와 별도)
    wallHit: 4,    // 넉백·벽꿍 스킬에 맞을 때 뒤가 벽이면: 추가 감점
    castWin: 0.6,  // 예고 없는 근접 스킬: 시전 후 이 시간(초) 동안 시전자 주변을 위험 지역으로 봄
    prep: 6,       // [1순위] 쓸 준비가 된 내 스킬이 맞기 좋은 자리: 최대 가점 (스킬 위력에 따라 0.5~2배)
    prepT: 1.0,    // [1순위] 쿨타임이 이 시간(초) 이하로 남으면 준비 이동 시작
    prepC: 0.5,    // [1순위] 스킬 거리 안에서 '가장 좋은 거리'에서 벗어난 만큼 깎는 비율
    prepWall: 3,   // [1순위] 돌진·넉백 스킬: 상대 뒤에 벽이 오는 각도: 가점
    tier: 1.0,     // [1순위] 1순위 점수가 최고점과 이만큼 이내인 후보들 중에서 나머지(2순위 회피 등) 점수로 고름
    dash: 10,      // 돌진하는 상대와 부딪힘(기술): 최소 감점
    dodge: 4,      // 제자리면 맞는데 이 이동은 피함: 추가 점수
    dealK: 0,      // 내 평타·몸 충돌이 들어감: 상대 최대 체력 % × dealK 가점 (t341u: 0 = 점수에서 뺌)
    early: 0.4,    // 늦게 들어가면 깎는 비율 (마지막 단계 = 1 − early). dealK 가 0이면 쓰이지 않음
    basic: 0,      // 상대 평타 감점 배수 (t341u: 0 = 점수에서 뺌, 다시 켜려면 1)
    bump: 0,       // 상대 몸통 박치기 감점 배수 (t341u: 0 = 점수에서 뺌, 다시 켜려면 1)
    skill: 3,      // 쓸 수 있는 스킬(거리 조건을 못 읽은 스킬만)이 있고 상대가 스킬 거리 안: 가점
    approach: 0,   // 근접 캐릭터: 상대에게 다가간 만큼 (최고 속도로 hz 초 = 1). 경로 거리 기준. t343u: 0 = 점수에서 뺌, 다시 켜려면 4
    band: 4,       // 원거리 캐릭터: 사격 자리(사선이 트이고 알맞은 거리)에 가까울수록 가점. 사선이 막히면 트이는 쪽으로 경로 거리 접근
    move: 0.15,    // 움직이는 후보 기본 가점 (위협·이득이 다 같을 때 가만히 있지 않게)
    keep: 0.15,    // 직전에 가던 방향 유지 가점 (동점일 때 한쪽으로 꾸준히 감)
    cell: 20,      // 길찾기 격자 한 칸(px)
    gridT: 0.5,    // 장애물 격자 갱신 주기(초) — 움직이는 벽·변하는 맵 대응
    wall: 4,       // 벽·건물에 막혀 거의 못 움직임: 감점
    corner: 3,     // 끝 위치가 구석(두 벽 모두 가까움): 감점
    edge: 0.5,     // 끝 위치가 벽 가까이: 감점
    margin: 34,    // 구석·벽 가까움 기준 거리(px)
    turn: 0,       // 직전 방향과 다름: 감점 (제자리로 바꾸는 건 0)
    reverse: 0,    // 직전 방향과 반대 쪽(100°↑): 추가 감점
    osc: 0,        // 최근 1초 동안 반대로 꺾은 횟수 × osc: 추가 감점 (왔다 갔다 방지)
  };
  // 특수 규칙 스테이지: 이동이 경기 규칙 자체라 AI 모드를 적용하지 않음
  const SKIP = new Set(['soccer', 'basket', 'baseball', 'dodge', 'race', 'bey', 'snake']);
  const MELEE = 80, TAU = Math.PI * 2;
  const DIRS = [null]; for (let i = 0; i < 8; i++) DIRS.push(i * TAU / 8); // 0 = 제자리, 1~8 = 오른쪽부터 시계 방향(화면 y 아래)

  function active(b, u) {
    if (!b.aiMode || b.escape || b.noCombat || b.over || b.freeze) return false;
    if (u.summon || u.manual || u.team === b.aiSkipTeam || u.dgProxy) return false;
    if (SKIP.has(b.stageId) || (b.dg && b.dg.on)) return false;
    return true;
  }
  const pct = (dmg, tgt) => Math.max(0, dmg) / Math.max(1, tgt.maxHp) * 100;
  const segDist = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)); return Math.hypot(px - ax - dx * t, py - ay - dy * t); };
  const angDiff = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)));

  // 상대 위치 예측: 돌진 중이면 목표점으로, 아니면 지금 방향·속도로 직선 (경기장 안으로)
  function foePath(b, e, N, dt) {
    const out = [], A = e.action, dashing = A && (A.type === 'dash' || A.type === 'charge') && A.tx != null && A.dur > 0;
    for (let k = 1; k <= N; k++) { const t = k * dt; let x = e.x, y = e.y;
      if (dashing) { const q = Math.min(1, (A.t + t) / A.dur); x = A.sx + (A.tx - A.sx) * q; y = A.sy + (A.ty - A.sy) * q; }
      else if (e.moving && !A && !e.blocked('blocksMove')) { x += Math.cos(e.dir) * e.speed * t; y += Math.sin(e.dir) * e.speed * t; const p = b.clampPos(x, y, e.pad, e); x = p.x; y = p.y; }
      out.push({ x, y, dash: dashing }); }
    return out;
  }
  function inTele(T, x, y, pad) {
    if (T.type === 'circle') return Math.hypot(x - T.x, y - T.y) < T.r + pad;
    if (T.type === 'line') return segDist(x, y, T.x1, T.y1, T.x2, T.y2) < (T.w || 10) / 2 + pad;
    if (T.type === 'fan') { const d = Math.hypot(x - T.x, y - T.y); return d < T.len + pad && angDiff(Math.atan2(y - T.y, x - T.x), T.a) <= T.spread / 2 + 0.05; }
    return false;
  }



  // ---------- 스킬 지식 표: 캐릭터 코드에서 자동 추출 + 수동 보정 ----------
  //  lo/hi: 사용 거리(canUse 의 d > N / d < N), dmg: 공격력 배수(slot.mult 또는 use 안 'atk * N' 최댓값), hits, cc: 행동불능 초,
  //  selfR: 자기 중심 원 범위, fan: {len, spread}, line: 선 예고, dash: 돌진, wall: 넉백·벽꿍, sure: 필중(회피 계산 제외), zone: 예고 없는 근접기
  const MAN = { // 수동 보정 (코드를 읽고 확인한 값)
    dashSlash: { sure: true },                 // b.chase: 상대를 따라감
    shadowStrike: { sure: true, zone: false }, // 상대 등 뒤로 순간이동
    holyLight: { sure: true, dmg: 1.0 },       // 상대 위치에 번개
    fireball: { r: 58 },                       // 예고 r 58, 판정 r+8
    groundSlam: { selfR: 92 },                 // 예고 85, 판정 92
    lanceCharge: { dash: true },
    arrowVolley: { fan: { len: 210, spread: 0.6 }, dmg: 0.85, hits: 5 },
    garroteBurst: { sure: true },
  };
  const CC_ST = new Set(); try { for (const k in STATUS_DEFS) { const d = STATUS_DEFS[k]; if (d && (d.blocksAct || d.blocksMove)) CC_ST.add(k); } } catch (_) {}
  const KBC = new WeakMap(), SK = () => (typeof SKILLS !== 'undefined' ? SKILLS : {});
  function kb(slot) {
    let K = KBC.get(slot); if (K) return K;
    const sk = SK()[slot.id] || {}, cu = String(slot.canUse || sk.canUse || ''), src = String(sk.use || '');
    const lo = [...cu.matchAll(/\bd\s*>=?\s*(\d+)/g)].map(m => +m[1]), hi = [...cu.matchAll(/\bd\s*<=?\s*(\d+)/g)].map(m => +m[1]);
    const dm = [...src.matchAll(/atk\s*\*\s*\(?\s*(?:[A-Za-z.]+\s*\|\|\s*)?([\d.]+)/g)].map(m => +m[1]);
    let cc = (slot.stun || 0) + (slot.wallStun || 0) * 0.5;
    for (const a of slot.applies || []) if (CC_ST.has(a.status)) cc += (a.duration || 1) * (a.chance == null ? 1 : a.chance);
    const sm = src.match(/telegraphCircle\(\s*u\.x\s*,\s*u\.y\s*,\s*(\d+)/), fm = src.match(/telegraphFan\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*,\s*(\d+)/);
    const anyTele = /telegraph(Circle|Line|Fan)/.test(src);
    K = { id: slot.id, lo: lo.length ? Math.max(...lo) : 0, hi: hi.length ? Math.min(...hi) : null, dmg: slot.mult || (dm.length ? Math.max(...dm) : 0), hits: slot.hits || 1, cc,
      selfR: sm ? +sm[1] + 7 : (slot.r || slot.R || slot.kr) && !anyTele && /u\.x/.test(src) ? (slot.r || slot.R || slot.kr) : 0,
      fan: fm ? { spread: +fm[1], len: +fm[2] } : null, line: /telegraphLine/.test(src), dash: /b\.(dash|chase)\(/.test(src),
      wall: !!(slot.wallMult || slot.wallStun || slot.push || slot.kr || /knock|push\(/.test(src)), sure: /b\.chase\(/.test(src) && !anyTele, tele: anyTele };
    Object.assign(K, MAN[slot.id] || {});
    K.zone = K.zone ?? (!K.tele && !K.sure && K.hi != null && K.hi <= 130 && K.dmg > 0 && !/shoot\(/.test(src));
    K.known = K.hi != null || K.tele || K.dmg > 0; KBC.set(slot, K); return K;
  }
  // 아는 스킬에 맞을 때 감점 = 피해(내 최대 체력 %) + 행동불능 초 × ccK
  const kHurt = (K, f, u) => Math.max(W.hitMin, pct(K.dmg * f.st.atk * K.hits, u) * W.hitK) + K.cc * W.ccK;
  // (x,y) 뒤(시전자 반대쪽)가 가까이 벽인가
  const wallBehind = (b, u, x, y, ox, oy, L) => { const d = Math.hypot(x - ox, y - oy) || 1, bx = x + (x - ox) / d * L, by = y + (y - oy) / d * L, q = b.clampPos(bx, by, u.pad, u); return Math.hypot(q.x - bx, q.y - by) > 4 || !!b.blockAt(bx, by - 4, 6); };

  // ---------- 길찾기: 장애물 격자(blockAt 표본) + 상대 위치에서 퍼지는 경로 거리 ----------
  function getGrid(b, u) {
    const P = b.play || AR, C = W.cell, pad = Math.round(u.pad / 4) * 4; const M = b._aiG || (b._aiG = {}); let G = M[pad];
    if (!G || G.w !== Math.ceil(P.w / C) || b.time >= G.t) {
      const w = Math.ceil(P.w / C), h = Math.ceil(P.h / C), blk = G && G.w === w ? G.blk : new Uint8Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const x = P.x + (i + 0.5) * C, y = P.y + (j + 0.5) * C, q = b.clampPos(x, y, pad, u);
        blk[j * w + i] = (Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || b.blockAt(x, y - 4, 8 + pad)) ? 1 : 0; }
      G = M[pad] = { pad, w, h, blk, t: b.time + W.gridT, P, dist: new Int32Array(w * h) };
    }
    return G;
  }
  // 경로 거리 장: 비용 10(직선)·14(대각선), 버킷 큐. 대각선은 양옆이 열려 있을 때만.
  function distField(G, tx, ty) {
    const { w, h, blk, dist, P } = G, C = W.cell, INF = 1e9; dist.fill(INF);
    const ci = Math.max(0, Math.min(w - 1, Math.floor((tx - P.x) / C))), cj = Math.max(0, Math.min(h - 1, Math.floor((ty - P.y) / C)));
    const buckets = [[cj * w + ci]]; dist[cj * w + ci] = 0; let lim = 0;
    for (let d = 0; d <= lim; d++) { const q = buckets[d]; if (!q) continue;
      for (let n = 0; n < q.length; n++) { const id = q[n]; if (dist[id] !== d) continue; const i = id % w, j = (id / w) | 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= w || c >= h) continue;
          const nid = c * w + a; if (blk[nid]) continue; if (di && dj && (blk[j * w + a] || blk[c * w + i])) continue;
          const nd = d + (di && dj ? 14 : 10); if (nd < dist[nid]) { dist[nid] = nd; (buckets[nd] || (buckets[nd] = [])).push(nid); if (nd > lim) lim = nd; } } } }
    G.dist = dist; return G;
  }
  const losClear = (b, u, x0, y0, x1, y1) => { const d = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(d / 14); for (let i = 1; i < n; i++) { const t = i / n; if (b.blockAt(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - 4, 6 + u.pad)) return false; } return true; };
  // (x,y)에서 상대까지의 '걸어서' 거리: 사선이 트이면 직선, 막히면 경로 거리(둘 중 큰 값)
  function walkDist(G, x, y, fx, fy, los) {
    const e = Math.hypot(x - fx, y - fy); if (los) return e;
    const C = W.cell, i = Math.max(0, Math.min(G.w - 1, Math.floor((x - G.P.x) / C))), j = Math.max(0, Math.min(G.h - 1, Math.floor((y - G.P.y) / C))), d = G.dist[j * G.w + i];
    return d >= 1e9 ? e + 200 : Math.max(e, d * C / 10);
  }

  // 후보 하나의 점수. 반환 { s: 점수, hurt: 맞는 감점 합 }
  function score(b, u, e, foes, paths, th, ctx) {
    const N = W.steps, dt = W.hz / N, sp = u.speed, z = b.airZ ? b.airZ(u) : 0;
    let x = u.x, y = u.y, hurt = 0, skHurt = 0, gain = 0, dealG = 0, blocked = 0, moved = 0;
    const hitP = new Set(), hitT = new Set(), hitF = new Set(); let dealt = false, bumped = false;
    for (let k = 1; k <= N; k++) {
      const t = k * dt;
      if (th != null) { let nx = x + Math.cos(th) * sp * dt, ny = y + Math.sin(th) * sp * dt; const p = b.clampPos(nx, ny, u.pad, u); nx = p.x; ny = p.y;
        if (b.blockAt(nx, ny - 4, 8 + u.pad)) { blocked++; } else { moved += Math.hypot(nx - x, ny - y); x = nx; y = ny; } }
      // 1) 투사체 (상대 팀, 유도·필중 제외)
      for (const p of b.proj) { if (p.life <= 0 || p.done || p.homing || !p.src || p.src.team === u.team || hitP.has(p) || (p.hitSet && p.hitSet.has(u))) continue;
        if (p.life < t - dt) continue; const vx = p.vx || 0, vy = p.vy || 0; if (!vx && !vy && !p.r) continue;
        const px = p.x + vx * t, py = p.y + vy * t, R = (p.r || (p.pierce ? 18 : 12)) + (p.r ? u.pad * 0.6 : 0) + 3;
        if (Math.hypot(x - px, y - 18 - z - py) < R) { hitP.add(p); const h = Math.max(W.hitMin, pct(p.dmg || 0, u) * W.hitK); hurt += h; skHurt += h; } }
      // 2) 상대 예고 판정 (끝나는 순간 그 안에 있으면)
      for (const T of b.tele) { if (T.team === u.team || hitT.has(T)) continue; const K = T.sk && T.src ? kb(T.sk) : null; if (K && K.sure) continue;
        const left = T.dur - T.t, tail = K && K.dash && T.type === 'line' ? 0.3 : 0; if (left + tail < t - dt || left > t) continue; // 돌진 예고: 예고가 끝난 뒤 돌진하는 동안도 위험
        if (inTele(T, x, y, u.pad + (K ? W.telePad : 0))) { hitT.add(T); const h = K ? kHurt(K, T.src, u) + (K.wall && wallBehind(b, u, x, y, T.src.x, T.src.y, 60) ? W.wallHit : 0) : W.tele; hurt += h; skHurt += h; } }
      // 2-2) 예고 없는 근접 스킬: 시전 직후 시전자 주변 (여러 번 때리면 안에 머문 단계 수만큼)
      for (let i = 0; i < foes.length; i++) { const f = foes[i], C = f.aiCast; if (!C || b.time - C.t > W.castWin) continue; const K = kb(C.slot); if (!K.zone) continue;
        const fp = paths[i][k - 1], R = (K.selfR || K.hi) + u.pad + 6; if (Math.hypot(x - fp.x, y - fp.y) < R && (K.hits > 1 || !hitF.has('z' + i))) { hitF.add('z' + i); const h = kHurt(K, f, u) / (K.hits > 1 ? N : 1) + (K.wall && wallBehind(b, u, x, y, fp.x, fp.y, 60) ? W.wallHit / N : 0); hurt += h; skHurt += h; } }
      // 3) 상대 근접 평타·돌진·몸 충돌
      for (let i = 0; i < foes.length; i++) { const f = foes[i], fp = paths[i][k - 1], d = Math.hypot(x - fp.x, y - fp.y), body = 15 * (u.size + f.size) + 2;
        if (f.airborne || f.hidden) continue;
        if (fp.dash && d < body + 6 && !hitF.has(f)) { hitF.add(f); const h = Math.max(W.dash, pct(f.st.atk * 1.5, u) * W.hitK); hurt += h; skHurt += h; continue; }
        if (!hitF.has(f) && f.st.range < MELEE && !f.blocked('blocksAct') && !f.action && f.atkT <= t && d <= f.reach) { hitF.add(f); hurt += pct(f.st.atk, u) * W.hitK * W.basic; }
        else if (!hitF.has(f) && !b.modeB && d < body && (f.bumpT || 0) <= t) { hitF.add(f); hurt += pct(f.st.atk * 0.85, u) * W.hitK * W.bump; } }
      // 4) 내 공격 (주 상대 기준, 처음 들어가는 단계일수록 높게)
      const ep = paths[ctx.ei][k - 1], de = Math.hypot(x - ep.x, y - ep.y), early = 1 - W.early * (k - 1) / Math.max(1, N - 1);
      if (!dealt && !e.airborne && u.st.range < MELEE && u.atkT <= t && de <= u.reach) { dealt = true; dealG += pct(u.st.atk, e) * W.dealK * early; }
      if (!bumped && !b.modeB && !e.airborne && de < 15 * (u.size + e.size) + 2 && (u.bumpT || 0) <= t) { bumped = true; dealG += pct(u.st.atk * 0.85, e) * W.dealK * early; }
    }
    const ep = paths[ctx.ei][N - 1], dEnd = Math.hypot(x - ep.x, y - ep.y), los = losClear(b, u, x, y, ep.x, ep.y);
    if (los) gain += dealG; // 벽 너머로는 못 때림
    const wd = walkDist(ctx.G, x, y, ep.x, ep.y, los);
    if (ctx.skillReady && los && dEnd <= ctx.skillR) gain += W.skill;
    // [1순위] 곧 쓸 내 스킬이 맞기 좋은 자리
    let p1 = ctx.prep.length ? -Infinity : 0;
    for (const P of ctx.prep) { const K = P.K, d = los ? dEnd : wd; let f;
      if (!los && (K.line || K.dash || K.fan || u.st.range >= MELEE)) f = -Math.min(1, Math.max(20, wd - K.hi) / 120); // 사선 막힘
      else if (d >= K.lo && d <= K.hi) { const mid = K.selfR ? Math.min(K.hi, K.selfR * 0.5) : K.fan ? Math.max(K.lo, Math.min(K.hi, K.fan.len * 0.5)) : (K.lo + K.hi) / 2;
        f = 1 - W.prepC * Math.min(1, Math.abs(d - mid) / Math.max(20, (K.hi - K.lo) / 2)); if (K.wall && (K.dash || K.line) && wallBehind(b, e, ep.x, ep.y, x, y, 70)) f += W.prepWall / W.prep; }
      else f = -Math.min(1, (d < K.lo ? K.lo - d : d - K.hi) / 120);
      p1 = Math.max(p1, W.prep * P.w * f); }
    if (u.st.range < MELEE) { if (ctx.wd0 > u.reach) gain += W.approach * Math.max(-1, Math.min(1, (ctx.wd0 - wd) / Math.max(1, sp * W.hz))); }
    else if (!los) gain += W.band * Math.max(-1, Math.min(1, (ctx.wd0 - wd) / Math.max(1, sp * W.hz))); // 사선이 막힘: 트일 때까지 경로로 접근
    else gain += W.band * Math.max(0, 1 - Math.abs(dEnd - ctx.ideal) / 120); // 사선 트임: 알맞은 사격 거리에 가까울수록
    // 위치
    let pos = 0;
    if (th != null && (blocked >= 2 || moved < sp * W.hz * 0.4)) pos -= W.wall;
    const P = b.play || AR, nL = x - P.x < W.margin + u.pad + 14, nR = P.x + P.w - x < W.margin + u.pad + 14, nT = y - P.y < W.margin + u.pad + 26, nB = P.y + P.h - y < W.margin + u.pad + 8;
    const nh = (nL || nR ? 1 : 0) + (nT || nB ? 1 : 0); if (nh === 2) pos -= W.corner; else if (nh === 1) pos -= W.edge;
    return { s: gain - hurt + pos, hurt, skHurt, p1 };
  }

  // 판단 + 이동 방향 적용. 반환 true = 이번 스텝은 제자리
  function steer(b, u, e) {
    const A = u.ai || (u.ai = { next: 0, k: 0, last: 0, rev: [] });
    if (b.time + 1e-9 >= A.next) { A.next = b.time + W.period; decide(b, u, e, A); }
    if (A.k === 0) return true;
    u.dir = DIRS[A.k]; // 빙판 관성·벽 튕김은 기존 이동 코드가 처리
    return false;
  }
  function decide(b, u, e, A) {
    const foes = b.foes(u).filter(f => !f.hidden), N = W.steps, dt = W.hz / N;
    if (!foes.length || !e || e.dead) { A.k = 0; return; }
    let ei = foes.indexOf(e); if (ei < 0) { foes.push(e); ei = foes.length - 1; }
    const paths = foes.map(f => foePath(b, f, N, dt));
    const prep = [];
    for (let i = 0; i < u.skills.length; i++) { const sl = u.skills[i]; if (sl.hidden || u.skillT[i] > W.prepT) continue; const K = kb(sl); if (K.hi == null || K.dmg <= 0 || K.sure) continue;
      prep.push({ K, w: Math.max(0.5, Math.min(2, (pct(K.dmg * u.st.atk * K.hits, e) + K.cc * 5) / 20)) }); }
    const skillReady = u.skills.some((s, i) => u.skillT[i] <= 0 && !s.hidden && kb(s).hi == null);
    const G = distField(getGrid(b, u), e.x, e.y), los0 = losClear(b, u, u.x, u.y, e.x, e.y);
    const ctx = { ei, G, wd0: walkDist(G, u.x, u.y, e.x, e.y, los0), ideal: Math.max(e.reach + 40, Math.min(u.st.range * 0.75, u.st.range - 20)), prep, skillReady, skillR: u.st.range < MELEE ? u.reach + 60 : u.st.range + 30 };
    while (A.rev.length && A.rev[0] < b.time - 1) A.rev.shift();
    const res = DIRS.map(th => score(b, u, e, foes, paths, th, ctx)), stayHurt = res[0].skHurt;
    // 이미 시전된 기술 범위(예고·투사체·돌진·예고 없는 근접기)에 들어가는 후보는 1순위 전에 제외. 안전한 후보가 없으면 피해가 가장 적은 후보만 남김.
    let skMin = Infinity; for (const r of res) if (r.skHurt < skMin) skMin = r.skHurt;
    const cut = skMin <= 1e-9 ? 0 : skMin;
    let p1max = -Infinity; for (let k = 0; k < DIRS.length; k++) if (res[k].skHurt <= cut + 1e-9 && res[k].p1 > p1max) p1max = res[k].p1;
    let best = 0, bs = -Infinity, free = 0, fs = -Infinity; // free = 안전 필터만 적용했을 때 고를 후보
    for (let k = 0; k < DIRS.length; k++) {
      let s = res[k].s;
      if (k > 0) {
        s += W.move; if (k === A.last) s += W.keep;
        if (stayHurt > 0 && res[k].skHurt === 0) s += W.dodge;
        if (A.last > 0 && k !== A.last) { s -= W.turn; if (angDiff(DIRS[k], DIRS[A.last]) > 1.75) s -= W.reverse + W.osc * A.rev.length; }
      }
      if (res[k].skHurt > cut + 1e-9) continue;
      if (s > fs + 1e-9) { fs = s; free = k; }
      if (res[k].p1 < p1max - W.tier) continue; // 1순위(내 스킬 준비)에서 밀리는 후보는 제외
      if (s > bs + 1e-9) { bs = s; best = k; }
    }
    if (best !== free) b.stats.aiPrep = (b.stats.aiPrep || 0) + 1;
    for (let k = 0; k < DIRS.length; k++) if (res[k].skHurt + 1e-9 < res[best].skHurt) { b.stats.aiPrepIn = (b.stats.aiPrepIn || 0) + 1; break; } // 1순위 때문에 더 위험한 기술 범위에 들어감
    if (best > 0 && A.last > 0 && angDiff(DIRS[best], DIRS[A.last]) > 1.75) A.rev.push(b.time);
    if (stayHurt > 0 && best > 0 && res[best].skHurt === 0) b.stats.aiDodge = (b.stats.aiDodge || 0) + 1;
    A.k = best; if (best > 0) A.last = best; A.score = bs;
  }
  window.AIMODE = { W, SKIP, active, steer, kb }; // kb: 스킬 지식 표 (확인용)
})();

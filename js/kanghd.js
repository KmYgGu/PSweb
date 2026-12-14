/**
 * 강행동 — 빨간 후드 소년. 친구 영호(초록 티셔츠)와 함께 이런저런 사고를 쳐서 공격하는 캐릭터 (평타: 몸통 박치기)
 *  1. 달리기 시합          : 무작위 위치에서 영호가 나타나 행동에게 걸어옴. 도착 전에 상대에게 맞으면 영호가 날아가 시합 취소.
 *                           도착하면 행동이 보는 방향(좌/우)으로 나란히 벽까지 달림(부스터). 달리는 동안 둘 다 피해는 받지만 밀려나지 않음.
 *                           행동이 먼저 벽에 닿으면 상대 최대 체력의 9% 감소, 영호가 먼저면 행동 최대 체력의 5% 감소 (승자는 무작위, 행동 65%)
 *  2. 생일 케이크 촛불 붙이기: 선 자리에 케이크를 놓고 성냥에 불을 붙이지만 성냥이 부러져 불붙은 조각이 이리저리 날아다님. 지나간 자리에 불길(상대가 닿으면 0.4초마다 ATK×0.3, 2.2초).
 *                           성냥은 4.5초에 걸쳐 작아지다 꺼짐. 그 전에 케이크에 닿으면 케이크를 먹고 회복(최대 체력 4~14%, 빨리 닿을수록 많이)
 *  3. 물이에요! 물!        : 벽 무작위 한 곳에서 물이 새어 바닥에 물이 고여 퍼짐(최대 반지름 125). 물 안의 상대는 이동 속도 ×0.6, 행동은 수영을 잘해서 ×1.3.
 *                           상대가 새는 벽 자리에 부딪히면 고쳐지고 고인 물이 서서히 줄어듦
 *  4. 저는 그거라면 좋아요! : 상대 스킬(패시브 제외) 중 하나를 무작위로 말함. 그 스킬이 쿨타임 중이 아니면 상대가 0.35초 움찔하고 그 스킬이 쓰지 않은 채 쿨타임에 들어감
 *  5. 날아간다! (패시브)    : 상대에게 공격을 받으면(지속 피해 제외) 1.2초 동안 공중이 되어 당구공처럼 매우 빠르게(720px/s) 벽에 튕기며 날아다님. 내부 쿨타임 7초
 *  대사는 대사 기록(onVoice)에만 남김 — 말풍선 없음. 난수는 Math.random/rand (전투 시드), 그리기는 b.time 기반
 *  그림(임시 자리표시자): assets/kanghd/kh_front·kh_back·kh_portrait.png (강행동), yh_front·yh_back·yh_portrait.png (영호) — 승인된 스프라이트가 오면 같은 이름으로 바꿔 넣으면 됨
 */
(() => {
  const TAU = Math.PI * 2, ID = 'kanghd', COL = '#d83a3a', GCOL = '#3aa84a', IMG = 'assets/kanghd/';
  const isK = u => !!(u && u.def && u.def.id === ID);
  const isYH = u => !!(u && u.summon && u.summon.khYH);
  const held = b => !!(window.BSB_HELD && window.BSB_HELD(b));
  const D = {
    race: { walk: 290, meet: 30, prep: 0.55, spd: 430, yhK: 0.95, yhVar: 0.2, winK: 0.65, foePct: 0.09, selfPct: 0.05, maxT: 5, side: 22 },
    cake: { life: 4.5, spd: 250, turn: 7, reach: 17, healMax: 0.14, healMin: 0.04, trail: 2.2, tick: 0.4, mult: 0.3, r: 10, eat: 0.8 },
    water: { maxR: 125, look: 1.0, grow: 26, shrink: 22, slow: 0.6, swim: 1.3, fixR: 34, wallD: 7 },
    like: { flinch: 0.35 },
    fly: { dur: 1.2, spd: 720, icd: 7 },
  };
  const L0 = b => b.kanghd || (b.kanghd = { yh: [], fly: [], cakes: [], fire: [], water: [], fx: [] });
  const say = (b, u, txt) => { if (b.hooks.onVoice && u) b.hooks.onVoice(u, txt, null); };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const mainFoe = (b, u) => { const L = b.u.filter(o => o.team !== u.team && !o.summon && !o.dead); if (!L.length) return null; let m = L[0]; for (const o of L) if (dist(u, o) < dist(u, m)) m = o; return m; };
  const inc = (b, k) => { b.stats[k] = (b.stats[k] || 0) + 1; };
  const nm = o => (o && o.def && (o.def.name || o.def.fullName)) || '상대';
  // 이동 가능 영역 (game.js clampPos 와 같은 경계)
  const bounds = (b, u) => { const P = b.play || AR, pd = (u && u.pad) || 0; return { L: P.x + 14 + pd, R: P.x + P.w - 14 - pd, T: P.y + 26 + pd, B: P.y + P.h - 8 - pd * 0.5 }; };
  function spot(b, pad, avoid, minD) {
    for (let i = 0; i < 50; i++) { const x = rand(AR.x + 24, AR.x + AR.w - 24), y = rand(AR.y + 30, AR.y + AR.h - 20), q = b.clampPos(x, y, pad);
      if (Math.abs(q.x - x) > 1 || Math.abs(q.y - y) > 1 || b.blockAt(x, y, pad + 4)) continue;
      if (avoid && Math.hypot(avoid.x - x, avoid.y - y) < (minD || 0)) continue; return { x, y }; }
    const q = b.clampPos(AR.x + AR.w / 2, AR.y + AR.h / 2, pad); return { x: q.x, y: q.y };
  }
  const yhOf = (b, u) => b.u.find(w => isYH(w) && w.summon.owner === u && !w.summon.gone);
  const pctDmg = (b, src, tgt, pct, color) => { if (!tgt || tgt.dead) return; b.damage(src, tgt, tgt.maxHp * pct, { fixed: true, noCrit: true, color }); };

  // ---------- 그림 (임시 자리표시자: 파일만 바꾸면 교체됨) ----------
  const YH_DEF = { id: ID + '@yh', name: '영호', gender: 'male', color: GCOL, noDraw: true, stats: { hp: 1, atk: 0, spd: 0, range: 0, atkRate: 0, def: 0 }, attack: { element: 'blunt', delivery: 'melee' }, skills: [] };
  const YHD = { id: ID + '@yhSpr', name: '영호', color: GCOL, sprite: { src: IMG + 'yh_front.png', back: IMG + 'yh_back.png', scale: 1.15, foot: 1 } };
  // t414u: 물샘 물줄기 띠 (5프레임 64x48, 물 시작점 (ax, ay)). 브라우저에서만 읽고, 못 읽으면 예전 그림
  const LEAK = { fw: 64, fh: 48, n: 5, ax: 2, ay: 9, fps: 8, sy: 32, rx: 40, ry: 39 };
  let LEAK_IMG = null;
  function leakImg() { if (LEAK_IMG) return LEAK_IMG; if (typeof Image === 'undefined' || typeof document === 'undefined') return null;
    const img = new Image(); LEAK_IMG = { img, ok: false }; img.onload = () => { LEAK_IMG.ok = true; }; img.onerror = () => { LEAK_IMG.ok = false; }; img.src = IMG + 'kh_leak.png'; return LEAK_IMG; }
  const sprOk = def => { try { const s = Sprites.get(def); return s && s.img ? s : null; } catch (e) { return null; } };
  function drawSpr(c, def, x, y, face, o = {}) { const s = sprOk(def); c.save(); c.globalAlpha = o.a ?? 1; c.imageSmoothingEnabled = false;
    c.translate(Math.round(x), Math.round(y)); if (o.rot) { c.translate(0, -22); c.rotate(o.rot); c.translate(0, 22); } if (face < 0) c.scale(-1, 1);
    if (s) { const S = o.back && s.back ? s.back : s; c.drawImage(S.img, 0, 0, S.fw, S.fh, -S.dw / 2, -S.dh + S.foot, S.dw, S.dh); }
    else { c.fillStyle = def.color; c.fillRect(-10, -36, 20, 36); } c.restore(); }

  // ---------- 1. 달리기 시합 ----------
  SKILLS.khRace = { desc: '무작위 위치에서 친구 영호가 나타나 행동에게 걸어와 달리기 시합을 제안합니다. 영호가 도착하기 전에 상대에게 공격을 받으면 영호가 날아가 시합이 취소됩니다. 도착하면 행동이 보고 있는 방향 그대로 벽까지 영호와 나란히 달립니다(부스터). 달리는 동안 행동과 영호는 피해는 받지만 밀려나지 않습니다. 행동이 먼저 벽에 닿으면 상대의 최대 체력이 9% 줄고, 영호가 먼저 닿으면 행동의 최대 체력이 5% 줄어듭니다. 누가 이기는지는 무작위지만 행동이 조금 더 유리합니다(약 65%).',
    canUse: (u, e, d, b) => e && !e.dead && !yhOf(b, u) && !u.khFly,
    use(u, e0, b, s) { const C = { ...D.race, ...s }, L = L0(b); inc(b, 'khRace');
      const p = spot(b, 6, u, 110);
      const w = GHOUL.summon(b, u, 'khYH', p.x, p.y, { def: YH_DEF, dur: 99, quiet: true, extra: { khYH: true, ph: 'come', C, walk: 0, rt: 0 } });
      if (!w) return; w.atkT = 1e9; w.facing = u.x >= w.x ? 1 : -1; L.yh.push(w);
      say(b, w, '강행동! 오늘 이 형님이 스피드가 뭔지 제대로 보여주마!'); } };
  function yhFly(b, w, src) { const S = w.summon; if (S.gone) return; S.gone = true; const u = S.owner;
    const dir = src ? (w.x >= src.x ? 1 : -1) : -w.facing;
    L0(b).fly.push({ x: w.x, y: w.y, vx: dir * 170 + rand(-20, 20), t: 0, spin: dir * rand(9, 14), face: w.facing });
    b.shock(w.x, w.y - 16, 4, 22, '#ffffff', 0.25, 3); inc(b, 'khYHFly');
    say(b, w, pick(['아야!', '아..아무것도 안보여']));
    if (u && !u.dead) { say(b, u, pick(['영호 C급!', '영호야! 안녕~!'])); if (u.action && u.action.type === 'khRace') u.action = null; }
    GHOUL.removeSummon(b, w); }
  function raceStart(b, w) { const S = w.summon, u = S.owner, C = S.C; S.ph = 'run'; S.rt = 0; S.kx = u.x; S.yx = u.x; S.said = false; inc(b, 'khRaceRun'); // t412u: 만나면 준비 시간 없이 바로 달림
    const dx = u.facing >= 0 ? 1 : -1, Bn = bounds(b, u);
    // 영호는 행동 옆(위/아래 중 벽에서 먼 쪽)
    const up = u.y - Bn.T > Bn.B - u.y ? -1 : 1;
    S.dx = dx; S.off = up * C.side; S.yhWin = Math.random() >= C.winK;
    S.khWin = !S.yhWin;
    const wall = dx > 0 ? Bn.R : Bn.L, len = Math.max(30, Math.abs(wall - u.x));
    S.wall = wall; S.base = C.spd; S.yhSpd = C.spd * (C.yhK + rand(-C.yhVar, C.yhVar));
    S.len = len;
    u.action = { type: 'khRace', step(dt) { raceStep(b, u, w, dt); } };
    say(b, u, '흥! 길고 짧은 건 대봐야 안다고!'); }
  function raceStep(b, u, w, dt) { const S = w.summon, C = S.C; S.rt += dt; u.moving = false; u.push = null; w.push = null;
    if (u.dead || !b.u.includes(w)) { if (b.u.includes(w)) GHOUL.removeSummon(b, w); u.action = null; return; }
    if (!S.said) { S.said = true; say(b, w, '지는 사람이 떡볶이 쏘는거다!'); }
    w.y += (u.y + S.off - w.y) * Math.min(1, dt * 10);
    if (S.ph !== 'run') { u.action = null; return; }
    // 승패는 미리 정해 둠: 진 쪽은 결승선 앞에서 살짝 느려짐
    const prog = Math.abs(S.kx - (u.x - S.dx * 0)) , kProg = Math.min(1, Math.abs(S.kx - S.wall) > 0 ? 1 - Math.abs(S.wall - S.kx) / S.len : 1);
    const kSpd = S.base * (S.khWin ? 1 : (kProg > 0.55 ? 0.72 : 1)), ySpd = S.yhSpd * (S.yhWin ? 1 : (kProg > 0.55 ? 0.72 : 1));
    const mv = (x, v) => { const nx = x + S.dx * v * dt; return S.dx > 0 ? Math.min(S.wall, nx) : Math.max(S.wall, nx); };
    S.kx = mv(S.kx, kSpd); S.yx = mv(S.yx, ySpd);
    u.x = S.kx; w.x = S.yx; w.y += (u.y + S.off - w.y) * Math.min(1, dt * 10); u.facing = w.facing = S.dx; u.moving = true; u.walk += dt * 24; S.walk = (S.walk || 0) + dt;
    L0(b).fx.push({ k: 'boost', x: u.x, y: u.y, dx: S.dx, t0: b.time, dur: 0.25 }); L0(b).fx.push({ k: 'boost', x: w.x, y: w.y, dx: S.dx, t0: b.time, dur: 0.25 });
    const kDone = S.kx === S.wall, yDone = S.yx === S.wall;
    if (kDone || yDone || S.rt > C.maxT) {
      const khWins = kDone && !yDone ? true : yDone && !kDone ? false : S.khWin;
      S.ph = 'end'; b.shake(1.2); b.dust(u.x, u.y);
      if (khWins) { say(b, u, '좋았어!'); inc(b, 'khRaceWin'); const f = mainFoe(b, u); if (f) pctDmg(b, u, f, C.foePct, '#ffb0a0'); }
      else { say(b, w, 'oh~ nice!'); inc(b, 'khRaceLose'); pctDmg(b, mainFoe(b, u) || w, u, C.selfPct, '#ffb0a0'); }
      u.action = null; GHOUL.removeSummon(b, w); }
  }
  function yhStep(b, w, dt) { const S = w.summon, u = S.owner; w.kx = w.ky = 0; w.statuses = []; w.action = null; S.t0 = (S.t0 || 0) + dt;
    if (!u || u.dead || !b.u.includes(u) || S.t0 > 14) { GHOUL.removeSummon(b, w); return; }
    if (b.kanghd && b.kanghd.look && b.kanghd.look.t > 0 && S.ph === 'come') return; // 물이 새기 시작할 때 영호도 멈춤
    if (S.ph !== 'come') { if (!(u.action && u.action.type === 'khRace')) GHOUL.removeSummon(b, w); return; }
    const dx = u.x - w.x, dy = u.y - w.y, d = Math.hypot(dx, dy);
    if (d <= S.C.meet) { if (u.khFly) { u.khFly = null; u.air = null; if (u.action && u.action.type === 'khFly') u.action = null; } // 날아가는 중이어도 만나면 바로 시작
      raceStart(b, w); return; }
    const st = Math.min(d, S.C.walk * dt); w.x += dx / d * st; w.y += dy / d * st; w.facing = dx >= 0 ? 1 : -1; S.walk = (S.walk || 0) + dt;
    // 몸에 부딪힘도 공격으로 봄
    for (const o of b.foes(u)) { if (o.summon || o.hidden || o.airborne) continue; if (dist(o, w) < 15 * (1 + o.size) + 2) { yhFly(b, w, o); return; } }
  }

  // ---------- 2. 생일 케이크 촛불 붙이기 ----------
  SKILLS.khCake = { desc: '그 자리에 생일 케이크를 놓고 성냥으로 불을 붙이지만, 성냥이 부러져 불붙은 조각이 이리저리 날아다닙니다. 성냥이 지나간 자리에는 불길이 남아 닿은 상대에게 0.4초마다 ATK×0.3 피해를 줍니다(불길 2.2초). 성냥은 4.5초에 걸쳐 점점 작아지다 꺼집니다. 꺼지기 전에 케이크에 닿으면 행동이 케이크를 먹고 체력을 회복합니다(최대 체력의 4~14%, 빨리 닿을수록 많이). 끝내 꺼지면 회복하지 못합니다.',
    canUse: (u, e, d, b) => !u.khFly && !(b.kanghd && b.kanghd.cakes.some(k => k.u === u)),
    use(u, e0, b, s) { const C = { ...D.cake, ...s }, L = L0(b); inc(b, 'khCake');
      const a = rand(0, TAU);
      L.cakes.push({ u, x: u.x, y: u.y + 4, t: 0, C, m: { x: u.x + Math.cos(a) * 14, y: u.y + Math.sin(a) * 10, a: a + Math.PI, tt: 0, tick: 0, last: null }, ph: 'fly' });
      b.sparks(u.x + 8, u.y - 26, '#ffd060', 5, 80); } };
  function cakeStep(b, k, dt) { const C = k.C, u = k.u, L = L0(b); k.t += dt;
    if (u.dead || !b.u.includes(u)) { k.dead = true; return; }
    if (k.ph === 'eat') { if (k.t >= C.eat) k.dead = true; return; }
    const m = k.m; m.t = k.t;
    // 이리저리: 방향을 계속 흔들고, 가끔 확 꺾음. 벽에 닿으면 반사
    m.a += rand(-1, 1) * C.turn * dt + (Math.random() < dt * 1.6 ? rand(-2.2, 2.2) : 0);
    const px = m.x, py = m.y; let nx = px + Math.cos(m.a) * C.spd * dt, ny = py + Math.sin(m.a) * C.spd * dt;
    const Bn = bounds(b, null), vx = Math.cos(m.a), vy = Math.sin(m.a);
    if (nx < Bn.L || nx > Bn.R) { m.a = Math.atan2(vy, -vx) + rand(-0.4, 0.4); nx = Math.max(Bn.L, Math.min(Bn.R, nx)); }
    if (ny < Bn.T || ny > Bn.B) { m.a = Math.atan2(-vy, vx) + rand(-0.4, 0.4); ny = Math.max(Bn.T, Math.min(Bn.B, ny)); }
    if (b.blockAt(nx, ny, 3)) { m.a += Math.PI + rand(-0.5, 0.5); nx = px; ny = py; }
    m.x = nx; m.y = ny;
    L.fire.push({ x: nx, y: ny, t: 0, life: C.trail, u, size: 1 - k.t / C.life });
    m.tick -= dt;
    if (m.tick <= 0) { m.tick = C.tick;
      for (const o of b.foes(u)) { if (o.summon || o.hidden) continue; if (L.fire.some(f => f.u === u && Math.hypot(o.x - f.x, (o.y - f.y) / 0.8) < C.r + o.pad * 0.5 + 6)) { b.damage(u, o, u.st.atk * C.mult, { element: 'fire', delivery: 'ranged', noCrit: true, color: '#ffb060' }); inc(b, 'khFireHit'); } } }
    if (k.t > 0.35 && Math.hypot(m.x - k.x, m.y - k.y) < C.reach) { // 케이크 도착: 회복
      const q = Math.max(0, 1 - k.t / C.life), heal = u.maxHp * (C.healMin + (C.healMax - C.healMin) * q);
      k.ph = 'eat'; k.t = 0; k.lit = true; say(b, u, '얏호! 케이크에 불이 붙였어요!'); b.heal(u, heal); inc(b, 'khCakeLit');
      b.sparks(k.x, k.y - 10, '#ffd060', 8, 90); return; }
    if (k.t >= C.life) { k.dead = true; say(b, u, '뭐야~ 결국 가버리나요?'); inc(b, 'khCakeOut'); b.smoke(m.x, m.y - 6, '#a0a0a0', 5); }
  }

  // ---------- 3. 물이에요! 물! ----------
  SKILLS.khWater = { desc: '벽 무작위 한 곳에서 물이 새어 바닥에 물이 고이고 점점 퍼집니다(최대 반지름 125px). 고인 물 안의 상대는 이동 속도가 ×0.6으로 느려집니다. 행동도 물 위에 서지만 수영을 잘해서 오히려 이동 속도가 ×1.3이 됩니다. 상대가 물이 새는 벽 자리에 부딪히면 새는 곳이 고쳐지고, 고인 물이 서서히 줄어듭니다.',
    canUse: (u, e, d, b) => !u.khFly && !(b.kanghd && b.kanghd.water.some(W => W.u === u && !W.dead)),
    use(u, e0, b, s) { const C = { ...D.water, ...s }, L = L0(b), Bn = bounds(b, null); inc(b, 'khWater');
      const side = rand(0, 4) | 0;
      const W = side === 0 ? { side: 'left', x: Bn.L, y: rand(Bn.T + 40, Bn.B - 40) } : side === 1 ? { side: 'right', x: Bn.R, y: rand(Bn.T + 40, Bn.B - 40) } : side === 2 ? { side: 'top', x: rand(Bn.L + 40, Bn.R - 40), y: Bn.T } : { side: 'bottom', x: rand(Bn.L + 40, Bn.R - 40), y: Bn.B };
      L.water.push({ ...W, u, C, r: 6, fixed: false, t: 0, dead: false, swam: false });
      say(b, u, `어? ${nm(e0)}! 물이에요! 물! 으어어!`);
      L.look = { x: W.x, y: W.y, t: D.water.look }; L0(b).lookMax = D.water.look;
      for (const o of b.u) { if (o.dead) continue; faceLeak(o, W); if (!isYH(o)) b.applyStatus(o, 'khLook', D.water.look, u, { noResistScale: true }); }
      inc(b, 'khLook'); } };
  function faceLeak(o, W) { if (Math.abs(W.x - o.x) > 2) o.facing = W.x > o.x ? 1 : -1; o.lookUp = W.y < o.y - 8; }
  STATUS_DEFS.khLook = { name: '멈칫', color: '#9fd8ff', blocksMove: true, blocksAct: true, noResistScale: true };
  const inWater = (W, o) => Math.hypot(o.x - W.x, (o.y - W.y) / 0.8) < W.r;
  function waterStep(b, W, dt) { const C = W.C, u = W.u; W.t += dt;
    if (u.dead || !b.u.includes(u)) { W.fixed = true; }
    if (!W.fixed) { if (!W.maxR) { const Bn = bounds(b, null); W.maxR = Math.max(...[[Bn.L, Bn.T], [Bn.R, Bn.T], [Bn.L, Bn.B], [Bn.R, Bn.B]].map(([x, y]) => Math.hypot(x - W.x, (y - W.y) / 0.8))) + 4; } // t412u: 맵 전체를 덮을 때까지 퍼짐
      W.r = Math.min(W.maxR, W.r + C.grow * dt); } else { W.r -= C.shrink * dt; if (W.r <= 0) { W.dead = true; return; } }
    if (!W.fixed) for (const o of b.foes(u)) { if (o.summon || o.hidden || o.airborne) continue; const Bn = bounds(b, o);
      const near = W.side === 'left' ? o.x - Bn.L < C.wallD : W.side === 'right' ? Bn.R - o.x < C.wallD : W.side === 'top' ? o.y - Bn.T < C.wallD : Bn.B - o.y < C.wallD;
      const along = W.side === 'left' || W.side === 'right' ? Math.abs(o.y - W.y) : Math.abs(o.x - W.x);
      if (near && along < C.fixR) { W.fixed = true; inc(b, 'khWaterFix'); b.text(W.x, W.y - 20, '수리 완료!', '#9fd8ff', 10); b.sparks(W.x, W.y - 8, '#bfe8ff', 8, 100); break; } }
    const setSlow = (o, key, mul) => { const sb = o.buffs.find(x => x.type === key); if (sb) sb.t = 0.2; else o.buffs.push({ type: key, t: 0.2, spdMul: mul }); };
    for (const o of b.foes(u)) { if (o.summon || o.hidden) continue; if (inWater(W, o)) b.stats.khWetT = (b.stats.khWetT || 0) + dt; } // 고인 물 디메리트는 기존 물 지형(zoneAt 훅)으로 적용
    if (!u.dead && inWater(W, u)) { setSlow(u, 'khSwim', u.zone && u.zone.khPool ? C.swim / 0.6 : C.swim); // 물 지형 감속 상쇄
    if (!W.swam) { W.swam = true; say(b, u, '그럼, 이 강행동 님의 솜씨를 뽐내 볼까~?'); inc(b, 'khSwim'); } }
  }

  // ---------- 4. 저는 그거라면 좋아요! ----------
  SKILLS.khLike = { desc: '상대의 스킬(패시브 제외) 중 하나를 무작위로 골라 말합니다. 그 스킬이 쿨타임 중이 아니면 상대가 0.35초 동안 움찔하고, 그 스킬을 쓰지 못한 채 쿨타임이 돕니다. 이미 쿨타임 중이면 아무 일도 일어나지 않습니다.',
    canUse: (u, e, d, b) => e && !e.dead && !u.khFly && e.skills.some(s => !s.passive && !(SKILLS[s.id] && SKILLS[s.id].passive)),
    use(u, e0, b, s) { const C = { ...D.like, ...s }; inc(b, 'khLike');
      const idx = e0.skills.map((q, i) => i).filter(i => { const q = e0.skills[i]; return !q.passive && !(SKILLS[q.id] && SKILLS[q.id].passive); });
      if (!idx.length) return; const i = pick(idx), q = e0.skills[i];
      say(b, u, `저는 ${q.name}라면 좋아요! 오케이?`);
      if (e0.skillT[i] <= 0) { e0.skillT[i] = q.cd || 1; e0.khFlinch = C.flinch; inc(b, 'khLikeHit'); b.text(e0.x, e0.y - 60, '움찔!', '#ffe08a', 10); }
      else inc(b, 'khLikeMiss'); } };

  // ---------- 5. 날아간다! (패시브) ----------
  SKILLS.khFly = { desc: '(패시브) 상대에게 공격을 받으면 1.2초 동안 공중 상태가 되어 당구공처럼 매우 빠르게(720px/s) 벽에 튕기며 날아다닙니다. 공중에서는 근접 공격을 맞지 않습니다. 한 번 발동하면 7초 동안 다시 발동하지 않습니다(지속 피해로는 발동하지 않음).',
    canUse: () => false, use() {} };
  function onHurt(u, src, b, dmg, o) {
    if (u.dead || (o && (o.dot || o.reflected)) || u.khFly || b.time < (u.khFlyCd || 0)) return;
    if (u.action && u.action.type === 'khRace') return; // 달리기 시합 중엔 밀려나지 않음
    const C = D.fly; u.khFlyCd = b.time + C.dur + C.icd; inc(b, 'khFly');
    const a = src ? Math.atan2(u.y - src.y, u.x - src.x) + rand(-0.6, 0.6) : rand(0, TAU);
    u.khFly = { t: 0, a }; u.push = null; u.action = { type: 'khFly', step() { u.moving = true; if (!u.khFly || u.dead) u.action = null; } };
    u.air = { t: 0, dur: C.dur + 0.05, h: 16, ride: true };
    say(b, u, '날아간다!'); }
  function flyStep(b, u, dt) { const F = u.khFly, C = D.fly; F.t += dt;
    if (u.dead || F.t >= C.dur) { u.khFly = null; u.air = null; if (u.action && u.action.type === 'khFly') u.action = null; u.dir = fixAngle(F.a + Math.PI); return; }
    if (!u.air) u.air = { t: 0, dur: C.dur, h: 16, ride: true }; u.air.t = Math.min(u.air.t, u.air.dur * 0.5);
    let nx = u.x + Math.cos(F.a) * C.spd * dt, ny = u.y + Math.sin(F.a) * C.spd * dt; const Bn = bounds(b, u);
    let hit = false; const vx = Math.cos(F.a), vy = Math.sin(F.a);
    if (nx < Bn.L) { nx = Bn.L; F.a = Math.atan2(vy, Math.abs(vx)); hit = true; } else if (nx > Bn.R) { nx = Bn.R; F.a = Math.atan2(vy, -Math.abs(vx)); hit = true; }
    if (ny < Bn.T) { ny = Bn.T; F.a = Math.atan2(Math.abs(vy), Math.cos(F.a)); hit = true; } else if (ny > Bn.B) { ny = Bn.B; F.a = Math.atan2(-Math.abs(vy), Math.cos(F.a)); hit = true; }
    if (b.blockAt(nx, ny - 4, 9 + u.pad)) { F.a += Math.PI + rand(-0.4, 0.4); hit = true; nx = u.x; ny = u.y; }
    const q = b.clampPos(nx, ny, u.pad, u); if (!hit && (Math.abs(q.x - nx) > 0.3 || Math.abs(q.y - ny) > 0.3)) { F.a = Math.atan2(u.y - ny || vy, u.x - nx || vx); nx = q.x; ny = q.y; hit = true; } // 원형 경기장 등
    u.x = nx; u.y = ny; u.facing = Math.cos(F.a) >= 0 ? 1 : -1; u.walk += dt * 24;
    if (hit) { b.dust(u.x, u.y); b.sq = b.sq; }
  }

  // ---------- 피해 훅: 영호가 맞으면 날아감 / 달리기 중엔 밀려나지 않음 ----------
  const oDmg = Battle.prototype.damage;
  Battle.prototype.damage = function (src, tgt, amt, o = {}) {
    if (isYH(tgt)) { if (src && src.team !== tgt.team && !this.over && amt > 0) yhFly(this, tgt, src); return 0; }
    return oDmg.call(this, src, tgt, amt, o); };
  const oFixed = Battle.prototype.fixedDamage;
  Battle.prototype.fixedDamage = function (src, tgt, amt, o) {
    if (isYH(tgt)) { if (src && src.team !== tgt.team && amt > 0) yhFly(this, tgt, src); return 0; }
    return oFixed.call(this, src, tgt, amt, o); };
  const oKb = Battle.prototype.knockback;
  Battle.prototype.knockback = function (tgt, ang, spd, dur, onWall) {
    if (tgt && ((tgt.action && tgt.action.type === 'khRace') || isYH(tgt) || tgt.khFly)) return;
    return oKb.call(this, tgt, ang, spd, dur, onWall); };
  const oSt = Battle.prototype.applyStatus; Battle.prototype.applyStatus = function (tgt, id, dur, src, o) { if (isYH(tgt)) return null; return oSt.call(this, tgt, id, dur, src, o); };

  // ---------- 고인 물 = 기존 물 지형 (무인도·다이빙 존과 같은 감속 ×0.6·속성 보정·산소) ----------
  const POOL = { id: 'water', name: '물', khPool: true, spdMul: 0.6, resist: { elec: 1.4, fire: 0.8, ice: 1.05 }, oxygen: { max: 3, drain: 1, regen: 1.5, dmg: 8, tick: 0.5 }, splash: '#cfeeff' };
  const oZoneAt = Battle.prototype.zoneAt;
  Battle.prototype.zoneAt = function (x, y) {
    const z = oZoneAt.call(this, x, y); if (z || !this.kanghd) return z;
    for (const W of this.kanghd.water) if (!W.dead && W.r > 1 && Math.hypot(x - W.x, (y - W.y) / 0.8) < W.r) return POOL;
    return z; };
  // t412u: 행동도 고인 물에서 산소가 줄고 산소 게이지가 보임. 속도는 물 감속 ×0.6 을 수영 버프로 상쇄해 ×1.3 유지

  // ---------- 안전장치: 위치 NaN·경기장 밖 방지 ----------
  function guardPos(b, u) { if (!u) return;
    if (!Number.isFinite(u.x) || !Number.isFinite(u.y)) { u.x = AR.x + AR.w / 2; u.y = AR.y + AR.h / 2; if (u.khFly) { u.khFly = null; u.air = null; if (u.action && u.action.type === 'khFly') u.action = null; } }
    const q = b.clampPos(u.x, u.y, u.pad || 0, u); if (q && Number.isFinite(q.x) && Number.isFinite(q.y)) { u.x = q.x; u.y = q.y; } }

  // ---------- 스테이지 훅 (모든 스테이지) ----------
  STAGE_HOOKS.push({
    match: () => false,
    step(b, dt) {
      const L = b.kanghd;
      if (L) { for (const f of L.fly) { f.t += dt; f.x += f.vx * dt; } L.fly = L.fly.filter(f => f.t < 0.9); L.fx = L.fx.filter(f => b.time - f.t0 < f.dur); }
      if (held(b) || b.over) return;
      if (L && L.look) { L.look.t -= dt; for (const o of b.u) if (!o.dead) faceLeak(o, L.look); if (L.look.t <= 0) { for (const o of b.u) if (o.lookUp && !o.dead) o.lookUp = false; L.look = null; } }
      for (const w of b.u.slice()) if (isYH(w) && b.u.includes(w)) yhStep(b, w, dt);
      for (const u of b.u) { if (u.dead) continue;
        if (isK(u) || isYH(u)) guardPos(b, u);
        if (isK(u) && u.khFly && u.action && u.action.type === 'khRace') { u.khFly = null; }
        if (u.khFlinch > 0) u.khFlinch -= dt;
        if (u.action && u.action.type === 'khRace') u.push = null;
        if (isK(u) && u.khFly) flyStep(b, u, dt); }
      if (!L) return;
      for (const k of L.cakes) if (!k.dead) cakeStep(b, k, dt);
      L.cakes = L.cakes.filter(k => !k.dead);
      for (const f of L.fire) f.t += dt; L.fire = L.fire.filter(f => f.t < f.life);
      for (const W of L.water) if (!W.dead) waterStep(b, W, dt);
      L.water = L.water.filter(W => !W.dead);
    },
    drawUnder(ctx, b) {
      const L = b.kanghd; if (!L) return; const T = b.time;
      for (const W of L.water) { if (!(W.r > 1) || !Number.isFinite(W.x) || !Number.isFinite(W.y)) continue; ctx.save(); const g = ctx.createRadialGradient(W.x, W.y, 2, W.x, W.y, W.r);
        g.addColorStop(0, 'rgba(90,170,240,0.55)'); g.addColorStop(1, 'rgba(120,200,255,0.28)'); ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(W.x, W.y, W.r, W.r * 0.8, 0, 0, TAU); ctx.fill();
        ctx.strokeStyle = 'rgba(220,245,255,0.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(W.x, W.y, W.r, W.r * 0.8, 0, 0, TAU); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 3; i++) { const rr = W.r * (0.3 + i * 0.22) + Math.sin(T * 3 + i) * 2; if (rr > 0.5 && rr < W.r) { // 반지름이 0 이하이면 ellipse 가 IndexSizeError 를 내며 그리기가 멈춤 (t411u)
        ctx.beginPath(); ctx.ellipse(W.x, W.y, rr, rr * 0.8, 0, 0.3, 1.6); ctx.stroke(); } }
        ctx.restore(); }
      for (const f of L.fire) { const k = 1 - f.t / f.life, s = Math.max(0.3, f.size); ctx.save(); ctx.globalAlpha = 0.75 * k; const x = Math.round(f.x), y = Math.round(f.y);
        ctx.fillStyle = '#ff6a20'; ctx.fillRect(x - 5 * s, y - 4, 10 * s, 5); ctx.fillStyle = '#ffc040'; ctx.fillRect(x - 3 * s, y - 7 - Math.sin(T * 20 + f.x) * 1.5, 6 * s, 6); ctx.fillStyle = '#fff2a0'; ctx.fillRect(x - 1, y - 5, 2, 3); ctx.restore(); }
    },
    drawOver(ctx, b) {
      const V = b._v3d, T = b.time, L = b.kanghd; if (!L) return;
      const st = (x, y, z, w, h, fn) => { if (V) V.stand({ x, y, z, w, h, draw: fn }); else { ctx.save(); ctx.translate(0, -z); fn(ctx); ctx.restore(); } };
      for (const W of L.water) { if (W.fixed) continue; st(W.x, W.y, 0, 90, 90, c => { c.save(); // 새는 물줄기 (t414u: sprite-gen 시안 2, 벽 제거)
        const LI = leakImg();
        if (LI && LI.ok && LI.img.width >= LEAK.fw * LEAK.n) { const fi = Math.floor(T * LEAK.fps) % LEAK.n;
          c.imageSmoothingEnabled = false; c.translate(Math.round(W.x), Math.round(W.y));
          const fx = fi * LEAK.fw;
          if (W.side === 'top' || W.side === 'bottom') { // 위·아래 벽: 물줄기만 돌리고, 바닥 물튀김 자국은 바닥에 눕힌 채로 떨어진 자리에 그림
            const sg = W.side === 'top' ? 1 : -1; c.save(); c.rotate(sg * Math.PI / 2);
            c.drawImage(LI.img, fx, 0, LEAK.fw, LEAK.sy, -LEAK.ax, -LEAK.ay, LEAK.fw, LEAK.sy); c.restore();
            const dx = LEAK.rx - LEAK.ax, dy = LEAK.ry - LEAK.ay; // 회전 후 떨어진 자리: top (x,y)->(-y,x), bottom (x,y)->(y,-x)
            const lx = sg > 0 ? -dy : dy, ly = sg > 0 ? dx : -dx;
            c.drawImage(LI.img, fx, LEAK.sy, LEAK.fw, LEAK.fh - LEAK.sy, Math.round(lx - LEAK.rx), Math.round(ly - (LEAK.ry - LEAK.sy)), LEAK.fw, LEAK.fh - LEAK.sy);
          } else { if (W.side === 'right') c.scale(-1, 1);
            c.drawImage(LI.img, fx, 0, LEAK.fw, LEAK.fh, -LEAK.ax, -LEAK.ay, LEAK.fw, LEAK.fh); }
        } else { const ph = (T * 3) % 1; // 그림이 없으면 예전 그림
        c.fillStyle = '#5ab0f0'; c.fillRect(Math.round(W.x) - 3, Math.round(W.y) - 26, 6, 6); c.fillStyle = '#9fd8ff';
        for (let i = 0; i < 4; i++) { const k = (ph + i / 4) % 1; c.fillRect(Math.round(W.x) - 1 + Math.round(Math.sin(i * 2) * 3), Math.round(W.y) - 22 + Math.round(k * 22), 3, 4); } }
        c.strokeStyle = '#ff4040'; c.lineWidth = 2; c.beginPath(); c.arc(W.x, W.y - 24, 9 + Math.sin(T * 8) * 2, 0, TAU); c.stroke(); c.restore(); }); }
      for (const w of b.u) { if (!isYH(w) || w.summon.gone) continue; const S = w.summon, bob = S.walk ? Math.round(Math.abs(Math.sin(T * 14)) * 2) : 0;
        st(w.x, w.y, 0, 70, 90, c => { drawSpr(c, YHD, w.x, w.y - bob, w.facing, { back: S.owner && w.y > S.owner.y + 30 && S.ph === 'come' }); }); }
      for (const f of L.fly) { const k = f.t / 0.9; st(f.x, f.y, Math.sin(k * Math.PI) * 50, 90, 110, c => drawSpr(c, YHD, f.x, f.y, f.face, { rot: f.spin * f.t, a: 1 - k * k })); }
      for (const k of L.cakes) { st(k.x, k.y, 0, 60, 60, c => { c.save(); const x = Math.round(k.x), y = Math.round(k.y); // 케이크
        c.fillStyle = 'rgba(0,0,0,0.25)'; c.fillRect(x - 14, y - 1, 28, 4); c.fillStyle = '#f4e0c0'; c.fillRect(x - 12, y - 10, 24, 9); c.fillStyle = '#f08aa0'; c.fillRect(x - 12, y - 14, 24, 5); c.fillStyle = '#ffffff'; c.fillRect(x - 10, y - 15, 20, 2);
        c.fillStyle = '#f0f0f0'; c.fillRect(x - 1, y - 22, 2, 7); if (k.lit) { c.fillStyle = '#ffb030'; c.fillRect(x - 2, y - 27, 4, 5); c.fillStyle = '#fff4a0'; c.fillRect(x - 1, y - 26, 2, 3); }
        c.restore(); });
        if (k.ph === 'fly') { const m = k.m, s = Math.max(0.25, 1 - k.t / k.C.life); st(m.x, m.y, 12, 40, 40, c => { c.save(); c.translate(m.x, m.y - 12); c.rotate(m.a); // 부러진 성냥
          c.fillStyle = '#d8b070'; c.fillRect(-7 * s, -1, 12 * s, 2); c.fillStyle = '#c03020'; c.fillRect(4 * s, -2, 3, 4);
          c.fillStyle = '#ff9020'; c.fillRect(6 * s, -5, 5, 9); c.fillStyle = '#fff0a0'; c.fillRect(7 * s, -3, 2, 5); c.restore(); }); } }
      for (const f of L.fx) { const q = (T - f.t0) / f.dur; if (f.k === 'boost') st(f.x, f.y, 0, 80, 50, c => { c.save(); c.globalAlpha = 1 - q; const x = f.x - f.dx * 12, y = f.y - 12; // 부스터 불꽃·속도 줄
        c.fillStyle = '#ff7020'; c.beginPath(); c.moveTo(x, y - 6); c.lineTo(x - f.dx * (18 + q * 10), y); c.lineTo(x, y + 6); c.closePath(); c.fill();
        c.fillStyle = '#ffe060'; c.beginPath(); c.moveTo(x, y - 3); c.lineTo(x - f.dx * (10 + q * 6), y); c.lineTo(x, y + 3); c.closePath(); c.fill();
        c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 1; for (const dy of [-22, -4, 8]) { c.beginPath(); c.moveTo(f.x - f.dx * 14, f.y + dy); c.lineTo(f.x - f.dx * 40, f.y + dy); c.stroke(); } c.restore(); });
        else if (f.k === 'fly') st(f.x, f.y, 8, 50, 50, c => { c.save(); c.globalAlpha = (1 - q) * 0.5; c.strokeStyle = '#ffffff'; c.lineWidth = 2; c.beginPath(); c.arc(f.x, f.y - 20, 14, 0, TAU); c.stroke(); c.restore(); }); }
          },
  });

  // 움찔 떨림 (그리기 전용): 움찔 중인 상대의 def 에만 drawXform 을 잠시 얹어 스프라이트를 좌우·상하로 흔듦. 위치·판정·난수는 건드리지 않음
  function flinchXf(ctx, u, b, sx) { const O = u.khFlOrigDef, base = O && O.drawXform ? O.drawXform(ctx, u, b, sx) : sx;
    if (u.khFlinch > 0) { const t = b.visualTime ?? b.time; ctx.translate(Math.round(Math.sin(t * 90) * 3), Math.round(Math.sin(t * 70 + 1) * 1.5)); } return base; }
  function flinchSync(b) { for (const o of b.u) {
    if (o.khFlinch > 0 && !o.dead) { if (!o.khFlOrigDef) { o.khFlOrigDef = o.def; o.def = Object.create(o.def, { drawXform: { value: flinchXf, configurable: true } }); } }
    else if (o.khFlOrigDef) { if (Object.getPrototypeOf(o.def) === o.khFlOrigDef) o.def = o.khFlOrigDef; o.khFlOrigDef = null; } } }
  STAGE_HOOKS.push({ match: () => false, drawUnder(ctx, b) { flinchSync(b); } });

  CHARACTERS.push({
    id: ID, name: '강행동', fullName: '강행동', gender: 'male', color: COL,
    stats: { hp: 1000, atk: 30, spd: 240, range: 46, atkRate: 1.0, def: 16, crit: 0.08, critMult: 1.75 },
    attack: { element: 'blunt', delivery: 'melee' },
    resist: {},
    skills: [
      { id: 'khRace', name: '달리기 시합', cd: 15 },
      { id: 'khCake', name: '생일 케이크 촛불 붙이기', cd: 13 },
      { id: 'khWater', name: '물이에요! 물!', cd: 20 },
      { id: 'khLike', name: '저는 그거라면 좋아요!', cd: 12 },
      { id: 'khFly', name: '날아간다!', cd: 0, passive: true },
    ],
    passiveDesc: '친구 영호와 함께 사고를 쳐서 공격하는 캐릭터. 날아간다!: 상대에게 공격을 받으면 공중에서 당구공처럼 빠르게 튕겨 다닙니다(7초 내부 쿨타임).',
    sprite: { src: IMG + 'kh_front.png', back: IMG + 'kh_back.png', scale: 1.15, foot: 1, faces: { front: 'right', back: 'right' } },
    portrait: IMG + 'kh_portrait.png',
    extraDefs: [YHD],
    drawXform(ctx, u, b, sx) { if (u.khFly && !u.dead) { ctx.translate(0, -14); ctx.rotate(Math.PI / 2); ctx.translate(0, 14); } return sx; }, // 날아간다: 누운 자세 (t412u)
    onHurt,

    lines: {
      event: {
        battleStart: ['오늘도 사고 한 번 쳐 볼까?', '자, 간다!'],
        lowHp: ['어? 이거 큰일 났는데?'], stunned: ['으악!'],
        win: ['봤지? 이게 바로 강행동이야!'], lose: ['으아… 이번엔 내가 당했네…'],
      },
    },
  });
})();

/* =========================================================
 * 진화 연구소 코어 (t355u) — 화면(DOM) 없음. 메인 스레드 · 웹 워커 · Node(tools/headless.js)에서 같은 코드가 돈다.
 *  유전자 = AI 모드 가중치 포인트 10항목 (js/aimode.js AIMODE.GENE). 총합 40, 항목당 0~12.
 *  진화: 개체 8 · 엘리트 2 · 개체당 2판(같은 캐릭터 기본 AI 1판 + 고정 상대 1판, 좌우 번갈아) · 평가 판 최대 10초 · 평가 맵은 일반 1v1 스테이지를 2세대마다 순환(mapVer).
 *  점수 = (내 체력% − 상대 체력%) × 100, 이기면 +50. 두 판 평균이 적합도.
 *  교차·변이는 '포인트 옮기기'라 총합 40·0~12가 항상 유지됨. 모든 난수는 시드(전투 시드·세대 번호)에서만 나옴 → 같은 시드 = 같은 결과.
 *  t358u 속도: ① 승부가 크게 기울면 일찍 끝냄(진화 평가에서만) ② 상대·전투 시드는 2세대마다 바뀌고, 같은 환경에서 같은 유전자는 다시 돌리지 않음(메모, 결과에 영향 없음)
 *  ③ 개체 평가를 여러 워커에 나눠 줘도(evaluator) 개체마다 독립 계산이라 결과는 같음 ④ 세대 수 제한 없음, 그래프는 256점으로 합쳐 저장(hist·hstep) — 이어하기는 pop·seed·gen 그대로.
 * ========================================================= */
(() => {
  const G = window.AIMODE && AIMODE.GENE; if (!G) return;
  // 캐릭터 버전: 리메이크·기술 추가로 캐릭터가 달라지면 그 캐릭터 값을 올림 (없으면 1). 유전자는 만들 때의 버전을 저장 → 낮으면 '구버전' 표시 후 현재 버전에 맞춰 적용
  const CHAR_VER = {};
  const charVer = id => CHAR_VER[id] || 1;
  const POP = 8, ELITE = 2, MATCHES = 2, MAXSEC = 20, EVALSEC = 10, HMAX = 256, STEP = 1 / 120, MUT = 0.3, FOES = ['swordsman', 'archer', 'tank', 'mage', 'assassin', 'lancer'];
  const CH = id => CHARACTERS.find(c => c.id === id);
  const mkRng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const mix = (a, b) => (Math.imul((a ^ (b + 0x9E3779B9)) >>> 0, 0x85EBCA6B) ^ (b >>> 7)) >>> 0;
  const tick = () => new Promise(r => setTimeout(r, 0));
  const ids = G.ITEMS.map(it => it.id), sumP = p => ids.reduce((s, k) => s + p[k], 0);

  // ---- 유전자 객체 ----
  const makeGene = (char, p) => ({ v: 1, char, charVer: charVer(char), p: G.normalize(p) });
  // 저장된 유전자를 현재 버전에 적용: 새 항목은 기본값으로 채우고 모르는 항목은 버린 뒤 총합 40으로 맞춤. old = 만들 때 버전이 지금보다 낮음(구버전 표시)
  function upgrade(g) {
    const cur = charVer(g.char), old = (g.charVer || 1) < cur;
    return { gene: { v: 1, char: g.char, charVer: cur, p: G.normalize(g.p) }, old, from: g.charVer || 1, to: cur };
  }

  // ---- 한 판 (시드 난수는 이 함수 안에서만 바꿔 끼움) ----
  const teamHp = (b, team) => { let h = 0, m = 0; for (const u of b.u) if (u.team === team && !u.summon) { h += Math.max(0, u.hp); m += u.maxHp; } return m ? h / m : 0; };
  // idA/idB: 캐릭터, gA/gB: 유전자({p}) 또는 null(기본 AI), 팀 0 = A. 반환: 팀별 체력 비율, 승자 팀(-1 = 없음), 시간
  // early = { from, lead }: from초 이후 1초마다 보고, 두 팀 체력 비율 차가 lead 이상이면 그 자리에서 끝냄(진화 평가 전용). 일반 판·리플레이는 early 없이 끝까지.
  // ---- 관찰자 (t368u): 연구소 홈의 육각형 통계용. 읽기만 함 — 난수·상태를 건드리지 않고(전투 결과 비트 동일), runMatch 의 track(팀 번호)을 줄 때만 켜짐 ----
  //  명중: 내 '기술'(평타·몸통 박치기 제외, 피해가 있는 기술 AIMODE.kb(slot).dmg>0) 시전마다 3초 안에 상대에게 피해가 들어갔는지
  //  회피: 상대 기술(피해 있음·필중 아님) 시전마다 2초 안에 나에게 안 맞았는지. 맞음 = 피해 > 0, 아래는 움직임 회피로 안 세고 뺌:
  //        ① damage()가 0을 돌려줌(회피기 무적·반격·방벽·회피 확률로 무효) ② 그 시전 앞 0.3초~뒤 2초 사이에 내가 피해 없는 기술(회피기·방어기 등)을 씀 ③ 시전 뒤 1초가 안 지나 결과 미정
  //  이동력: 내가 움직인 총 거리(스텝마다 위치 변화, 40px 넘는 순간이동은 뺌) / 판 시간. 생존력: 쓰러진 시각 / 판 길이. 적응력: 상대에게 맞은 게 아닌 체력 감소(기믹·자해) 비율.
  const OBS_HIT = 3, OBS_EV = 2;
  function mkObs(team) {
    const o = { team, b: null, me: null, foe: null, casts: [], foeCasts: [], util: [], dist: 0, unattr: 0, foeUnattr: 0, inMe: 0, inFoe: 0, prev: null, prevF: null, px: null, py: 0, deathT: null };
    const KB = slot => { try { return window.AIMODE && AIMODE.kb ? AIMODE.kb(slot) : null; } catch (e) { return null; } };
    o.bind = b => { o.b = b; o.me = b.u.find(u => u.team === team && !u.summon) || null; o.foe = b.u.find(u => u.team !== team && !u.summon) || null; };
    o.skill = (u, name) => {
      if (!o.b || !u || u.summon || !u.skills) return; const slot = u.skills.find(s => s.name === name), K = slot && KB(slot); if (!K) return; const t = o.b.time;
      if (u.team === team) { if (K.dmg > 0) o.casts.push({ t, hit: false }); else o.util.push(t); }
      else if (K.dmg > 0 && !K.sure) o.foeCasts.push({ t, hit: false, blocked: false });
    };
    o.dmg = (src, tgt, op, r) => {
      if (!o.b || !src || !tgt) return; const t = o.b.time;
      if (r > 0) { if (tgt === o.me && src.team !== team) o.inMe += r; else if (tgt === o.foe && src.team === team) o.inFoe += r; }
      if (op.basic || op.dot || op.reflected || src === tgt) return;
      if (src.team === team && tgt.team !== team) { const c = o.casts[o.casts.length - 1]; if (c && !c.hit && t - c.t <= OBS_HIT && r > 0) c.hit = true; }
      else if (src.team !== team && tgt === o.me) { const c = o.foeCasts[o.foeCasts.length - 1]; if (c && !c.hit && !c.blocked && t - c.t <= OBS_EV) { if (r > 0) c.hit = true; else c.blocked = true; } }
    };
    o.step = b => {
      const me = o.me, fo = o.foe; if (!me) return;
      if (o.px != null) { const d = Math.hypot(me.x - o.px, me.y - o.py); if (d < 40) o.dist += d; } o.px = me.x; o.py = me.y;
      const hp = Math.max(0, me.hp); if (o.prev != null && o.prev > hp) o.unattr += Math.max(0, o.prev - hp - o.inMe); o.prev = hp; o.inMe = 0;
      if (fo) { const fh = Math.max(0, fo.hp); if (o.prevF != null && o.prevF > fh) o.foeUnattr += Math.max(0, o.prevF - fh - o.inFoe); o.prevF = fh; o.inFoe = 0; }
      if (me.dead && o.deathT == null) o.deathT = b.time;
    };
    o.done = (b, res, lim) => {
      const me = o.me, t = Math.max(0.001, b.time); let evHit = 0, evDodge = 0;
      for (const c of o.foeCasts) {
        if (c.hit) { evHit++; continue; } if (c.blocked || t - c.t < 1) continue;
        if (o.util.some(u => u >= c.t - 0.3 && u <= c.t + OBS_EV)) continue; evDodge++;
      }
      const alive = me && !me.dead, trailing = !!(res.early && res.win !== team);
      const surv = alive && !trailing ? 1 : Math.min(1, (alive ? t : (o.deathT == null ? t : o.deathT)) / lim);
      const mhp = (me && me.maxHp) || 1;
      return { t, casts: o.casts.length, castHit: o.casts.filter(c => c.hit).length, evHit, evDodge, dist: o.dist, surv, unattr: Math.min(1, o.unattr / mhp), gim: o.unattr > 0 || o.foeUnattr > 0 };
    };
    return o;
  }
  // idA/idB: 캐릭터, gA/gB: 유전자({p}) 또는 null(기본 AI), 팀 0 = A. 반환: 팀별 체력 비율, 승자 팀(-1 = 없음), 시간
  // early = { from, lead }: from초 이후 1초마다 보고, 두 팀 체력 비율 차가 lead 이상이면 그 자리에서 끝냄(진화 평가 전용). 일반 판·리플레이는 early 없이 끝까지.
  // track = 팀 번호(0|1)면 그 팀의 통계를 관찰해 결과의 obs 에 담음 (관찰만 — 결과는 track 없을 때와 같음)
  function runMatch(idA, gA, idB, gB, seed, maxSec, early, stageId, track) {
    const old = Math.random; Math.random = mkRng(seed); let proto = null, origDmg = null;
    try {
      const st = STAGE_DEFS[stageId] ? stageId : 'arena', hooks = { aiMode: true, aiGenes: [gA || null, gB || null] }, ob = track === 0 || track === 1 ? mkObs(track) : null;
      if (ob) hooks.onSkill = (u, n) => ob.skill(u, n);
      const b = new Battle(CH(idA), CH(idB), hooks, st); b.aiSkipTeam = -1; const lim = maxSec || MAXSEC; let n = 0;
      if (ob) { ob.bind(b); proto = Battle.prototype; origDmg = proto.damage; proto.damage = function (s, t, a, op) { const r = origDmg.apply(this, arguments); if (this === b) ob.dmg(s, t, op || {}, r); return r; }; }
      while (!b.over && b.time < lim) {
        b.update(STEP); if (ob) ob.step(b);
        if (early && ++n % 120 === 0 && b.time >= early.from) { const a = teamHp(b, 0), c = teamHp(b, 1); if (Math.abs(a - c) >= early.lead) { const r = { a, b: c, win: a > c ? 0 : 1, t: b.time, early: true }; if (ob) r.obs = ob.done(b, r, lim); return r; } }
      }
      const r = { a: teamHp(b, 0), b: teamHp(b, 1), win: b.winner ? b.winner.team : -1, t: b.time }; if (ob) r.obs = ob.done(b, r, lim); return r;
    } finally { if (proto) proto.damage = origDmg; Math.random = old; }
  }
  const score = (me, foe, won) => (me - foe) * 100 + (won ? 50 : 0);
  const foeOf = (char, k) => { const L = FOES.filter(x => x !== char); return L[k % L.length]; };
  const EARLY = { from: 4, lead: 0.6 }; // 진화 평가: 판 길이 EVALSEC(10초)로 줄이고, 4초 뒤 체력 차가 60%p 이상이면 일찍 끝냄 (시험전·일반 판은 20초 그대로)
  // 평가 맵: 일반 1v1(체력·기믹 탈락)이 성립하고 AI 모드가 켜지는 스테이지만. 순서는 고정(시드%길이 재현).
  // 빼는 것: 승패 규칙이 다른 특수 모드(축구·농구·야구·피구·레이스·팽이·뱀꼬리 = AIMODE.SKIP)와 탈출맵(스테이지 아님).
  const MAPS = ['arena', 'island', 'city', 'ballInterior', 'ballPit', 'iceCave', 'trampoline', 'tower', 'street', 'subway', 'idol', 'diving', 'fastfood', 'claw', 'bbq', 'classroom'];
  const MAP_VER = 1; // 목록이 바뀌면 올림. 옛 저장(mapVer 없음/0)은 아레나만 써서 이어하기 결과가 깨지지 않음
  const mapId = id => STAGE_DEFS[id] ? id : 'arena';
  const mapOf = (seed, e, match) => mapId(MAPS[(mix(seed, e * 17 + match * 101 + 3)) % MAPS.length]);
  const mapName = id => { const s = STAGE_DEFS[mapId(id)]; return (s && (s.short || s.name)) || '기본 아레나'; };
  // 평가 환경: 2세대마다 바뀜(상대·전투 시드·맵 세트). 같은 세대의 개체는 같은 맵 두 판. 같은 환경에서 같은 유전자 = 같은 적합도 → 메모해도 결과 불변
  const envOf = (char, seed, gen, mapVer) => {
    const e = gen >> 1, use = (mapVer || 0) >= MAP_VER;
    return { e, foe: foeOf(char, e), seed: mix(seed, e * 31 + 1), maps: use ? [mapOf(seed, e, 0), mapOf(seed, e, 1)] : ['arena', 'arena'], mapVer: use ? MAP_VER : 0 };
  };
  // 개체 하나의 적합도: 1판 = 같은 캐릭터 기본 AI(내가 팀 0), 2판 = 고정 상대(내가 팀 1). 순수 함수 (워커 어디서 돌려도 같음)
  function evalEnv(char, p, env, early) {
    const g = { p }, ea = early === undefined ? EARLY : early, s = env.seed, m = env.maps || ['arena', 'arena'];
    const r1 = runMatch(char, g, char, null, s, EVALSEC, ea, m[0]), r2 = runMatch(env.foe, null, char, g, s + 1, EVALSEC, ea, m[1]);
    return (score(r1.a, r1.b, r1.win === 0) + score(r2.b, r2.a, r2.win === 1)) / MATCHES;
  }
  // ---- 연구 통계 (t368u): 최종 세대 1위 개체를 평가 규칙(EVALSEC·EARLY) 그대로 4개 환경 × 2판 = 8판 돌려 관찰. 진화 계산과 따로 도는 순수 함수(결과·시드 영향 없음) ----
  //  승률 = 8판 중 이긴 판(승자 팀이 나, 시간 초과·일찍 끝남이면 체력 비율이 높은 쪽) / 8.
  //  축(0~100): 명중 = 맞힌 기술 시전 / 기술 시전, 회피 = 움직임으로 피한 상대 기술 / (피한 + 맞은), 이동력 = 평균 이동 속도(px/초) / MOVE_REF,
  //   생존력 = 판마다 (쓰러진 시각 / 10초, 끝까지 버티면 100%, 일찍 끝났는데 뒤지던 쪽이면 끝난 시각 / 10초) 평균,
  //   적응력 = 기믹 피해가 나온 판만 (1 − 기믹·자해 피해 / 내 최대 체력) 평균(기믹 피해가 없으면 100), 우세도 = 이긴 판의 (내 체력비 − 상대 체력비) 평균(이긴 판이 없으면 0).
  //  명중·회피는 해당 시도가 한 번도 없으면 null(화면에서 '—').
  const MOVE_REF = 400, STAT_ENVS = 4, STAT_V = 1;
  function measure(state) {
    const char = state.char, g = { p: state.top.p }, seed = mix(state.seed, 0x57A7), R = [];
    let wins = 0, n = 0;
    for (let k = 0; k < STAT_ENVS; k++) {
      const env = envOf(char, seed, k * 2, MAP_VER);
      for (let m = 0; m < 2; m++) {
        const team = m, r = m ? runMatch(env.foe, null, char, g, env.seed + 1, EVALSEC, EARLY, env.maps[1], 1) : runMatch(char, g, char, null, env.seed, EVALSEC, EARLY, env.maps[0], 0);
        const me = team ? r.b : r.a, foe = team ? r.a : r.b, won = r.win === team || (r.win === -1 && me > foe); n++; if (won) wins++;
        R.push({ won, dom: me - foe, ...r.obs });
      }
    }
    const sum = (f) => R.reduce((s, x) => s + f(x), 0), casts = sum(x => x.casts), ev = sum(x => x.evHit + x.evDodge), gm = R.filter(x => x.gim), wn = R.filter(x => x.won);
    const c01 = v => Math.max(0, Math.min(1, v)), pc = v => Math.round(c01(v) * 100);
    const ax = {
      hit: casts ? pc(sum(x => x.castHit) / casts) : null,
      dodge: ev ? pc(sum(x => x.evDodge) / ev) : null,
      move: pc(sum(x => x.dist / x.t) / R.length / MOVE_REF),
      surv: pc(sum(x => x.surv) / R.length),
      adapt: gm.length ? pc(1 - gm.reduce((s, x) => s + x.unattr, 0) / gm.length) : 100,
      dom: wn.length ? pc(wn.reduce((s, x) => s + x.dom, 0) / wn.length) : 0
    };
    return { v: STAT_V, gen: state.gen, n, wins, win: Math.round(wins / n * 100), ax, raw: { casts, castHit: sum(x => x.castHit), evHit: sum(x => x.evHit), evDodge: sum(x => x.evDodge), moveSpd: Math.round(sum(x => x.dist / x.t) / R.length), gimMatches: gm.length, winMatches: wn.length } };
  }
  const evalOne = (char, p, gen, seed, early, mapVer) => evalEnv(char, p, envOf(char, seed, gen, mapVer), early);

  // ---- 포인트 옮기기 (변이·교차 보정) ----
  function movePoint(p, rng) {
    const src = ids.filter(k => p[k] > G.MIN), dst = ids.filter(k => p[k] < G.MAX); if (!src.length || !dst.length) return;
    const a = src[Math.floor(rng() * src.length)], d2 = dst.filter(k => k !== a); if (!d2.length) return;
    p[a]--; p[d2[Math.floor(rng() * d2.length)]]++;
  }
  function crossover(a, b, rng) {
    const c = {}; for (const k of ids) c[k] = rng() < 0.5 ? a[k] : b[k];
    let s = sumP(c);
    while (s > G.TOTAL) { const L = ids.filter(k => c[k] > G.MIN); c[L[Math.floor(rng() * L.length)]]--; s--; }
    while (s < G.TOTAL) { const L = ids.filter(k => c[k] < G.MAX); c[L[Math.floor(rng() * L.length)]]++; s++; }
    return c;
  }
  const tourney = (rng, n) => { let best = Math.floor(rng() * n); for (let i = 1; i < 3; i++) best = Math.min(best, Math.floor(rng() * n)); return best; }; // 정렬된 순위에서 3명 중 가장 높은 순위

  // ---- 진화 상태 (JSON 으로 저장·재개 가능) ----
  // 상태: { v, char, charVer, seed, gen(누적 세대), pop[8], hist[{best,avg}](최대 256점), hstep, hp, top{p,fit}, mapVer(평가 맵 방식, 없으면 0=아레나만) }
  // RNG 상태는 따로 저장하지 않음: 세대 g 의 난수는 항상 mkRng(mix(seed, g+7)) 에서 새로 만들어지므로 seed+gen 만 있으면 이어 해도 한 번에 돌린 것과 같음
  function start(char, p0, seed) {
    const base = G.normalize(p0), rng = mkRng(mix(seed, 0xABCD)), pop = [Object.assign({}, base)];
    for (let i = 1; i < POP; i++) { const q = Object.assign({}, base); for (let k = 0, n = 1 + (i % 3); k < n; k++) movePoint(q, rng); pop.push(q); }
    return { v: 1, char, charVer: charVer(char), seed: seed >>> 0, gen: 0, pop, hist: [], hstep: 1, hp: null, top: { p: base, fit: null }, mapVer: MAP_VER };
  }
  // 저장된 연구를 이어하기 전: 개체군을 현재 캐릭터 버전에 맞춤 (새 항목 기본값, 총합 40)
  function upgradeState(st) {
    const s = JSON.parse(JSON.stringify(st)); s.pop = s.pop.map(p => G.normalize(p)); s.top = { p: G.normalize(s.top.p), fit: s.top.fit }; s.charVer = charVer(s.char); s.hstep = s.hstep || 1; s.hp = s.hp || null; s.mapVer = s.mapVer || 0; return s; // mapVer 없는 옛 저장은 0(아레나만) 유지 → 진행 중 이어하기 결과가 안 깨짐
  }
  // 그래프 기록: 한 세대씩 쌓다가 256점을 넘으면 둘씩 합쳐(최고 = 큰 값, 평균 = 평균) 점 하나가 담는 세대 수를 두 배로. 저장 용량 고정
  function pushHist(s, best, avg) {
    const step = s.hstep || 1, hp = s.hp ? { ...s.hp } : { n: 0, b: -1e9, a: 0 }; hp.n++; hp.b = Math.max(hp.b, best); hp.a += avg;
    let hist = s.hist.slice(), hs = step, pend = hp;
    if (hp.n >= step) { hist.push({ best: Math.round(hp.b * 10) / 10, avg: Math.round(hp.a / hp.n * 10) / 10 }); pend = null; }
    if (hist.length > HMAX) { const m = []; for (let i = 0; i + 1 < hist.length; i += 2) m.push({ best: Math.max(hist[i].best, hist[i + 1].best), avg: Math.round((hist[i].avg + hist[i + 1].avg) / 2 * 10) / 10 }); if (hist.length % 2) m.push(hist[hist.length - 1]); hist = m; hs = step * 2; }
    return { hist, hstep: hs, hp: pend };
  }
  // 화면용: 합치는 중인 마지막 점까지 포함
  const histView = s => { const h = s.hist.slice(); if (s.hp && s.hp.n) h.push({ best: Math.round(s.hp.b * 10) / 10, avg: Math.round(s.hp.a / s.hp.n * 10) / 10 }); return h; };
  const pkey = p => ids.map(k => p[k]).join(',');
  // 평가 결과(fit[8])로 한 세대 진행: 순위 → 엘리트 2 + 교차·변이. 순수 함수
  function advance(state, fit) {
    const g = state.gen, order = fit.map((f, i) => i).sort((x, y) => fit[y] - fit[x] || x - y), best = fit[order[0]], avg = fit.reduce((s, f) => s + f, 0) / fit.length;
    const rng = mkRng(mix(state.seed, g + 7)), next = [];
    for (let i = 0; i < ELITE; i++) next.push(Object.assign({}, state.pop[order[i]]));
    while (next.length < state.pop.length) {
      const c = crossover(state.pop[order[tourney(rng, order.length)]], state.pop[order[tourney(rng, order.length)]], rng);
      if (rng() < MUT) movePoint(c, rng);
      for (let tr = 0; tr < 4 && next.some(q => pkey(q) === pkey(c)); tr++) movePoint(c, rng); // 이미 있는 개체와 같으면 포인트를 더 옮겨 다양성 유지 (같은 개체를 또 돌리는 낭비도 없음)
      next.push(c);
    }
    return { ...state, gen: g + 1, pop: next, ...pushHist(state, best, avg), top: { p: Object.assign({}, state.pop[order[0]]), fit: Math.round(best * 10) / 10 } };
  }
  // 한 스레드에서 차례로 평가 (워커가 없을 때). 40ms 일하면 화면에 양보. 일시정지면 null
  async function seqEval(char, ps, g, env, ctl, onDone) {
    const out = []; let last = Date.now();
    for (let i = 0; i < ps.length; i++) {
      if (ctl.pause) return null;
      out.push(evalEnv(char, ps[i], env)); onDone(1);
      if (Date.now() - last > 40) { await tick(); last = Date.now(); }
    }
    return out;
  }
  // until 세대(누적)까지 돌림. emit(이벤트) 로 진행 알림, ctl.pause 가 켜지면 멈춤(그 세대는 처음부터 다시 — 상태는 마지막 완료 세대 그대로).
  // evaluator(char, ps, gen, env, ctl, onDone) → 적합도 배열 | null: 개체를 여러 워커에 나눠 주는 곳. 없으면 이 스레드에서 차례로. 개체마다 독립 계산이라 어디서·어떤 순서로 돌려도 결과는 같음
  async function run(state, until, emit, ctl, evaluator) {
    ctl = ctl || {}; emit = emit || (() => {}); evaluator = evaluator || seqEval;
    const memo = new Map(); let memoE = -1;
    while (state.gen < until) {
      const g = state.gen, n = state.pop.length, env = envOf(state.char, state.seed, g, state.mapVer);
      if (env.e !== memoE) { memo.clear(); memoE = env.e; }
      const keys = state.pop.map(pkey), fit = new Array(n), todo = [], seen = new Set();
      keys.forEach((k, i) => { if (memo.has(k)) fit[i] = memo.get(k); else if (!seen.has(k)) { seen.add(k); todo.push(i); } });
      let done = n - keys.filter((k, i) => fit[i] === undefined).length; emit({ type: 'prog', gen: g, done, n });
      if (todo.length) {
        if (ctl.pause) { emit({ type: 'paused', state }); return state; }
        const res = await evaluator(state.char, todo.map(i => state.pop[i]), g, env, ctl, c => { done += c; emit({ type: 'prog', gen: g, done: Math.min(done, n), n }); });
        if (!res || res.length < todo.length || res.some(v => typeof v !== 'number')) { emit({ type: 'paused', state }); return state; }
        todo.forEach((i, j) => memo.set(keys[i], res[j]));
      }
      keys.forEach((k, i) => { fit[i] = memo.get(k); });
      state = advance(state, fit); emit({ type: 'gen', state, evals: todo.length });
    }
    emit({ type: 'done', state });
    return state;
  }
  window.LAB = { CHAR_VER, charVer, POP, ELITE, MATCHES, MAXSEC, EVALSEC, HMAX, FOES, MAPS, MAP_VER, mkRng, makeGene, upgrade, upgradeState, runMatch, measure, evalOne, evalEnv, envOf, mapName, start, advance, run, histView, movePoint, crossover, sumP };
})();

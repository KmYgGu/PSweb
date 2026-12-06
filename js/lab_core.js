/* =========================================================
 * 진화 연구소 코어 (t355u) — 화면(DOM) 없음. 메인 스레드 · 웹 워커 · Node(tools/headless.js)에서 같은 코드가 돈다.
 *  유전자 = AI 모드 가중치 포인트 14항목 (js/aimode.js AIMODE.GENE, t371u 에 10 → 14). 총합 52, 항목당 0~12.
 *  진화: 개체 8 · 엘리트 2 · 개체당 2판(같은 캐릭터 기본 AI 1판 + 고정 상대 1판, 좌우 번갈아) · 평가 판 최대 10초 · 평가 맵은 일반 1v1 스테이지를 2세대마다 순환(mapVer).
 *  점수 = (내 체력% − 상대 체력%) × 100, 이기면 +50. ev 2에서는 같은 판의 기본 AI 배분 점수를 뺀 값을 세트의 평균으로 쓰고, 살아남은 배분은 이를 누적한다.
 *  교차·변이는 '포인트 옮기기'라 총합 52·0~12가 항상 유지됨. 모든 난수는 시드(전투 시드·세대 번호)에서만 나옴 → 같은 시드 = 같은 결과.
 *  t358u 속도: ① 승부가 크게 기울면 일찍 끝냄(진화 평가에서만) ② 상대·전투 시드는 2세대마다 바뀌고, 같은 환경에서 같은 유전자는 다시 돌리지 않음(메모, 결과에 영향 없음)
 *  ③ 개체 평가를 여러 워커에 나눠 줘도(evaluator) 개체마다 독립 계산이라 결과는 같음 ④ 세대 수 제한 없음, 그래프는 256점으로 합쳐 저장(hist·hstep) — 이어하기는 pop·seed·gen 그대로.
 *  t370u 평가 개편(ev 2): 세대마다 새 평가 세트 3개(6판) · 점수 = 같은 판 기본 AI 배분 대비 · 살아남은 배분은 점수 누적(acc) · 끝나면 상위 후보를 진화에 안 쓴 16판으로 최종 검증해 1위를 정함.
 * ========================================================= */
(() => {
  const G = window.AIMODE && AIMODE.GENE; if (!G) return;
  // 캐릭터 버전: 리메이크·기술 추가로 캐릭터가 달라지면 그 캐릭터 값을 올림 (없으면 1). 유전자는 만들 때의 버전을 저장 → 낮으면 '구버전' 표시 후 현재 버전에 맞춰 적용
  const CHAR_VER = {};
  const charVer = id => CHAR_VER[id] || 1;
  const POP = 8, ELITE = 2, MATCHES = 2, MAXSEC = 20, EVALSEC = 10, HMAX = 256, STEP = 1 / 120, MUT = 0.3, SETS = 3, VSETS = 8, NCAND = 3, PRIOR = 1, EV = 2, FOES = ['swordsman', 'archer', 'tank', 'mage', 'assassin', 'lancer'];
  const CH = id => CHARACTERS.find(c => c.id === id);
  const mkRng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const mix = (a, b) => (Math.imul((a ^ (b + 0x9E3779B9)) >>> 0, 0x85EBCA6B) ^ (b >>> 7)) >>> 0;
  const tick = () => new Promise(r => setTimeout(r, 0));
  const ids = G.ITEMS.map(it => it.id), sumP = p => ids.reduce((s, k) => s + p[k], 0);
  const pkey = p => ids.map(k => p[k]).join(',');

  // ---- 유전자 객체 ----
  const makeGene = (char, p) => ({ v: 1, char, charVer: charVer(char), p: G.normalize(p) });
  // 저장된 유전자를 현재 버전에 적용: 새 항목은 기본값으로 채우고 모르는 항목은 버린 뒤 총합 52로 맞춤. old = 만들 때 버전이 지금보다 낮음(구버전 표시)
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
  // 평가 세트 하나 = 상대·전투 시드·맵 두 개 (i 번째 세트). 옛 envOf(세대>>1 = i)와 같은 값
  const setOf = (char, seed, i, mapVer) => { const use = (mapVer || 0) >= MAP_VER; return { foe: foeOf(char, i), seed: mix(seed, i * 31 + 1), maps: use ? [mapOf(seed, i, 0), mapOf(seed, i, 1)] : ['arena', 'arena'] }; };
  // ev 1(옛 방식, 통계 measure 가 씀): 2세대마다 세트 하나. ev 2(t370u): 세대마다 새 세트 SETS 개 — 개체 하나를 SETS×2판으로 재서 운의 영향을 줄임
  const envOf = (char, seed, gen, mapVer, ev) => {
    const mv = (mapVer || 0) >= MAP_VER ? MAP_VER : 0;
    if ((ev || 1) < 2) { const e = gen >> 1; return { e, ...setOf(char, seed, e, mapVer), mapVer: mv }; }
    const sets = []; for (let k = 0; k < SETS; k++) sets.push(setOf(char, seed, gen * SETS + k, mapVer));
    return { e: gen, ...sets[0], sets, mapVer: mv };
  };
  // 최종 검증 세트: 진화 중에는 한 번도 안 쓰는 시드 (VSETS 개 = VSETS×2판)
  const valEnv = (char, seed, mapVer) => { const vs = mix(seed, 0x7A11D), sets = []; for (let k = 0; k < VSETS; k++) sets.push(setOf(char, vs, k, mapVer)); return { e: -1, ...sets[0], sets, mapVer: (mapVer || 0) >= MAP_VER ? MAP_VER : 0 }; };
  // 세트 하나의 점수: 1판 = 같은 캐릭터 기본 AI(내가 팀 0), 2판 = 고정 상대(내가 팀 1). 순수 함수 (워커 어디서 돌려도 같음)
  function evalSet(char, p, env, ea) {
    const g = { p }, s = env.seed, m = env.maps || ['arena', 'arena'];
    const r1 = runMatch(char, g, char, null, s, EVALSEC, ea, m[0]), r2 = runMatch(env.foe, null, char, g, s + 1, EVALSEC, ea, m[1]);
    return (score(r1.a, r1.b, r1.win === 0) + score(r2.b, r2.a, r2.win === 1)) / MATCHES;
  }
  // 개체 하나의 점수 = 세트들의 평균 (env.sets 가 없으면 옛 방식 세트 하나)
  function evalEnv(char, p, env, early) {
    const ea = early === undefined ? EARLY : early; if (!env.sets) return evalSet(char, p, env, ea);
    let t = 0; for (const st of env.sets) t += evalSet(char, p, st, ea); return t / env.sets.length;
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
  // 상태(ev 2, t370u): + ev, p0(처음 배분), acc{유전자 키: [기본 AI 대비 점수 합, 평가 횟수]}(지금 개체군 것만), h0(그래프가 시작한 세대), val(최종 검증 결과)
  function start(char, p0, seed) {
    const base = G.normalize(p0), rng = mkRng(mix(seed, 0xABCD)), pop = [Object.assign({}, base)];
    for (let i = 1; i < POP; i++) { const q = Object.assign({}, base); for (let k = 0, n = 1 + (i % 3); k < n; k++) movePoint(q, rng); pop.push(q); }
    return { v: 1, ev: EV, char, charVer: charVer(char), seed: seed >>> 0, gen: 0, pop, p0: Object.assign({}, base), acc: {}, hist: [], hstep: 1, hp: null, h0: 0, top: { p: base, fit: null }, val: null, mapVer: MAP_VER };
  }
  // 옛 평가 방식(ev 1) 연구를 이어 할 때: 개체군·세대는 그대로, 점수 기준이 바뀌므로 그래프는 지금 세대부터 새로 (h0)
  const evUp = s => (s.ev || 1) >= EV ? s : { ...s, ev: EV, acc: {}, p0: s.p0 || Object.assign({}, s.top && s.top.p || s.pop[0]), hist: [], hstep: 1, hp: null, h0: s.gen, top: { p: s.top.p, fit: null }, val: null };
  // 저장된 연구를 이어하기 전: 개체군을 현재 항목에 맞춤 (새 항목 기본값, 총합 52)
  function upgradeState(st) {
    const s = JSON.parse(JSON.stringify(st)); s.pop = s.pop.map(p => G.normalize(p)); s.top = { p: G.normalize(s.top.p), fit: s.top.fit, val: s.top.val }; s.charVer = charVer(s.char); s.hstep = s.hstep || 1; s.hp = s.hp || null; s.mapVer = s.mapVer || 0; // mapVer 없는 옛 저장은 0(아레나만) 유지
    if (s.p0) s.p0 = G.normalize(s.p0);
    if ((s.ev || 1) >= EV) { // 점수 기록: 옛 키(항목이 적던 때)는 지금 키로 옮기고, 유전자가 보정돼 키가 달라지면 버림
      const old = {}; for (const k in s.acc || {}) old[normKey(k)] = s.acc[k];
      const acc = {}; for (const p of s.pop) { const k = pkey(p); if (old[k]) acc[k] = old[k]; } s.acc = acc; }
    return evUp(s);
  }
  // 옛 유전자 키(항목이 뒤에 추가되기 전, 앞쪽 항목만) → 지금 키 (새 항목은 기본값)
  const normKey = k => { const v = String(k).split(',').map(Number), p = {}; ids.forEach((id, i) => { if (i < v.length) p[id] = v[i]; }); return pkey(G.normalize(p)); };
  // 항목이 바뀐 뒤(옛 진행 중 연구를 이어 할 때 등) 개체군을 지금 항목에 맞춤
  const needUp = s => s.pop.some(p => ids.some(k => p[k] == null) || Object.keys(p).length !== ids.length) || (s.top && s.top.p && ids.some(k => s.top.p[k] == null)) || (s.p0 && ids.some(k => s.p0[k] == null));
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
  // 누적 적합도 = 기본 AI 대비 점수 합 ÷ (평가 횟수 + PRIOR): 한 번만 잰 새 개체는 0(기본 AI 수준) 쪽으로 당겨서, 운 좋은 한 번으로 오래 살아남은 엘리트를 앞지르지 못하게 함
  const accFit = a => a ? a[0] / (a[1] + PRIOR) : 0;
  // 평가 결과(fit[8])로 한 세대 진행: 순위 → 엘리트 2 + 교차·변이. 순수 함수. avg = 이번 세대 개체들의 기본 AI 대비 평균(그래프용)
  function advance(state, fit, avg) {
    const g = state.gen, order = fit.map((f, i) => i).sort((x, y) => fit[y] - fit[x] || x - y), best = fit[order[0]];
    if (avg === undefined) avg = fit.reduce((s, f) => s + f, 0) / fit.length;
    const rng = mkRng(mix(state.seed, g + 7)), next = [];
    for (let i = 0; i < ELITE; i++) next.push(Object.assign({}, state.pop[order[i]]));
    while (next.length < state.pop.length) {
      const c = crossover(state.pop[order[tourney(rng, order.length)]], state.pop[order[tourney(rng, order.length)]], rng);
      if (rng() < MUT) movePoint(c, rng);
      for (let tr = 0; tr < 4 && next.some(q => pkey(q) === pkey(c)); tr++) movePoint(c, rng); // 이미 있는 개체와 같으면 포인트를 더 옮겨 다양성 유지 (같은 개체를 또 돌리는 낭비도 없음)
      next.push(c);
    }
    const acc = {}; if (state.acc) for (const q of next) { const k = pkey(q); if (state.acc[k]) acc[k] = state.acc[k]; } // 살아남은 유전자는 점수 기록을 이어 감
    const ta = state.acc && state.acc[pkey(state.pop[order[0]])];
    return { ...state, gen: g + 1, pop: next, acc, ...pushHist(state, best, avg), top: { p: Object.assign({}, state.pop[order[0]]), fit: Math.round(best * 10) / 10, n: ta ? ta[1] : undefined } };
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
  const bad = (res, n) => !res || res.length < n || res.some(v => typeof v !== 'number');
  // until 세대(누적)까지 돌림. emit(이벤트) 로 진행 알림, ctl.pause 가 켜지면 멈춤(그 세대는 처음부터 다시 — 상태는 마지막 완료 세대 그대로).
  // evaluator(char, ps, gen, env, ctl, onDone) → 점수 배열 | null: 개체를 여러 워커에 나눠 주는 곳. 없으면 이 스레드에서 차례로. 개체마다 독립 계산이라 어디서·어떤 순서로 돌려도 결과는 같음
  // 세대마다 (t370u): 개체(중복 제외) + 기본 AI 배분을 같은 SETS 세트로 잼 → 개체 점수 − 기본 AI 점수를 acc 에 더함 → 누적 적합도로 선택.
  // 끝나거나 ctl.stop 이면 최종 검증: 누적 상위 NCAND + 처음 배분(p0)을 진화에 안 쓴 VSETS 세트로 다시 재고, 기본 AI 대비가 가장 높은 것을 1위(top, val)로.
  async function run(state, until, emit, ctl, evaluator) {
    ctl = ctl || {}; emit = emit || (() => {}); evaluator = evaluator || seqEval; state = needUp(state) ? upgradeState(state) : evUp(state);
    const dp = G.defaults(), dk = pkey(dp);
    while (state.gen < until) {
      const g = state.gen, env = envOf(state.char, state.seed, g, state.mapVer, EV), keys = state.pop.map(pkey);
      const uniq = [dk], ps = [dp]; keys.forEach((k, i) => { if (!uniq.includes(k)) { uniq.push(k); ps.push(state.pop[i]); } });
      let done = 0; const n = ps.length; emit({ type: 'prog', gen: g, done, n });
      const halt = () => { if (ctl.stop) { ctl.pause = false; return 'stop'; } emit({ type: 'paused', state }); return 'pause'; }; // stop = '그만두고 결과 보기': 이번 세대는 버리고 바로 최종 검증
      if (ctl.pause) { if (halt() === 'stop') break; return state; }
      const res = await evaluator(state.char, ps, g, env, ctl, c => { done += c; emit({ type: 'prog', gen: g, done: Math.min(done, n), n }); });
      if (bad(res, n)) { if (halt() === 'stop') break; return state; }
      const base = res[0], d = {}; uniq.forEach((k, j) => { d[k] = res[j] - base; });
      const acc = {}; for (const k of keys) if (!acc[k]) { const a = (state.acc && state.acc[k]) || [0, 0]; acc[k] = [a[0] + d[k], a[1] + 1]; }
      const fit = keys.map(k => accFit(acc[k])), avg = keys.reduce((s, k) => s + d[k], 0) / keys.length;
      state = advance({ ...state, acc }, fit, avg); emit({ type: 'gen', state, evals: n });
    }
    if (state.gen > 0 && !(state.val && state.val.gen === state.gen)) {
      const r = await validate(state, emit, ctl, evaluator); if (!r) { emit({ type: 'paused', state }); return state; }
      state = r;
    }
    emit({ type: 'done', state });
    return state;
  }
  // 최종 검증 (순수: 같은 상태면 같은 결과). 일시정지면 null
  async function validate(state, emit, ctl, evaluator) {
    const dp = G.defaults(), dk = pkey(dp), ranked = state.pop.map(p => ({ p, k: pkey(p), f: accFit(state.acc && state.acc[pkey(p)]) })).sort((a, b) => b.f - a.f);
    const uniq = [dk], ps = [dp]; const add = p => { const k = pkey(p); if (!uniq.includes(k)) { uniq.push(k); ps.push(p); } };
    for (const c of ranked) { if (uniq.length > NCAND) break; add(c.p); }
    if (state.p0) add(state.p0);
    const n = ps.length; let done = 0; emit({ type: 'prog', gen: state.gen, done, n, val: true });
    if (ctl.pause) return null;
    const res = await evaluator(state.char, ps, state.gen, valEnv(state.char, state.seed, state.mapVer), ctl, c => { done += c; emit({ type: 'prog', gen: state.gen, done: Math.min(done, n), n, val: true }); });
    if (bad(res, n)) return null;
    const base = res[0], from = state.p0 && pkey(state.p0) === dk ? 0 : 1; let bi = -1; // 기본 배분(0번)은 처음 배분이 기본일 때만 후보 — 진화한 배분이 다 못하면 처음 배분 그대로
    for (let j = from; j < n; j++) if (bi < 0 || res[j] > res[bi]) bi = j;
    if (bi < 0) bi = 0; // 개체군이 전부 기본 배분일 때
    const c = uniq.map((k, j) => ({ k, d: Math.round((res[j] - base) * 10) / 10 }));
    return { ...state, top: { p: Object.assign({}, ps[bi]), fit: c[bi].d, val: VSETS * MATCHES }, val: { gen: state.gen, n: VSETS * MATCHES, c } };
  }
  window.LAB = { CHAR_VER, charVer, POP, ELITE, MATCHES, MAXSEC, EVALSEC, HMAX, SETS, VSETS, EV, FOES, MAPS, MAP_VER, mkRng, makeGene, upgrade, upgradeState, runMatch, measure, evalOne, evalEnv, envOf, valEnv, mapName, start, advance, run, validate, histView, movePoint, crossover, sumP, pkey };
})();

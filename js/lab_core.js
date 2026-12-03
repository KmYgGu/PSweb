/* =========================================================
 * 진화 연구소 코어 (t355u) — 화면(DOM) 없음. 메인 스레드 · 웹 워커 · Node(tools/headless.js)에서 같은 코드가 돈다.
 *  유전자 = AI 모드 가중치 포인트 10항목 (js/aimode.js AIMODE.GENE). 총합 40, 항목당 0~12.
 *  진화: 개체 8 · 엘리트 2 · 개체당 2판(같은 캐릭터 기본 AI 1판 + 고정 상대 1판, 좌우 번갈아) · 판당 최대 20초 · 기본 아레나.
 *  점수 = (내 체력% − 상대 체력%) × 100, 이기면 +50. 두 판 평균이 적합도.
 *  교차·변이는 '포인트 옮기기'라 총합 40·0~12가 항상 유지됨. 모든 난수는 시드(전투 시드·세대 번호)에서만 나옴 → 같은 시드 = 같은 결과.
 * ========================================================= */
(() => {
  const G = window.AIMODE && AIMODE.GENE; if (!G) return;
  // 캐릭터 버전: 리메이크·기술 추가로 캐릭터가 달라지면 그 캐릭터 값을 올림 (없으면 1). 유전자는 만들 때의 버전을 저장 → 낮으면 '구버전' 표시 후 현재 버전에 맞춰 적용
  const CHAR_VER = {};
  const charVer = id => CHAR_VER[id] || 1;
  const POP = 8, ELITE = 2, MATCHES = 2, MAXSEC = 20, STEP = 1 / 120, MUT = 0.3, FOES = ['swordsman', 'archer', 'tank', 'mage', 'assassin', 'lancer'];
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
  function runMatch(idA, gA, idB, gB, seed, maxSec) {
    const old = Math.random; Math.random = mkRng(seed);
    try {
      const b = new Battle(CH(idA), CH(idB), { aiMode: true, aiGenes: [gA || null, gB || null] }, 'arena'); b.aiSkipTeam = -1;
      while (!b.over && b.time < (maxSec || MAXSEC)) b.update(STEP);
      return { a: teamHp(b, 0), b: teamHp(b, 1), win: b.winner ? b.winner.team : -1, t: b.time };
    } finally { Math.random = old; }
  }
  const score = (me, foe, won) => (me - foe) * 100 + (won ? 50 : 0);
  const foeOf = (char, gen) => { const L = FOES.filter(x => x !== char); return L[gen % L.length]; };
  // 개체 하나의 적합도: 1판 = 같은 캐릭터 기본 AI(내가 팀 0), 2판 = 고정 상대(내가 팀 1)
  function evalOne(char, p, gen, seed) {
    const g = { p }, s = mix(seed, gen * 31 + 1), f = foeOf(char, gen);
    const r1 = runMatch(char, g, char, null, s, MAXSEC), r2 = runMatch(f, null, char, g, s + 1, MAXSEC);
    return (score(r1.a, r1.b, r1.win === 0) + score(r2.b, r2.a, r2.win === 1)) / MATCHES;
  }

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
  function start(char, p0, seed) {
    const base = G.normalize(p0), rng = mkRng(mix(seed, 0xABCD)), pop = [Object.assign({}, base)];
    for (let i = 1; i < POP; i++) { const q = Object.assign({}, base); for (let k = 0, n = 1 + (i % 3); k < n; k++) movePoint(q, rng); pop.push(q); }
    return { v: 1, char, charVer: charVer(char), seed: seed >>> 0, gen: 0, pop, hist: [], top: { p: base, fit: null } };
  }
  // until 세대까지 돌림. emit(이벤트) 로 진행 알림, ctl.pause 가 켜지면 지금 판이 끝난 뒤 멈춤(그 세대는 처음부터 다시 — 상태는 마지막 완료 세대 그대로).
  async function run(state, until, emit, ctl) {
    ctl = ctl || {}; emit = emit || (() => {});
    while (state.gen < until) {
      const g = state.gen, fit = [];
      for (let i = 0; i < state.pop.length; i++) {
        if (ctl.pause) { emit({ type: 'paused', state }); return state; }
        fit.push(evalOne(state.char, state.pop[i], g, state.seed));
        emit({ type: 'prog', gen: g, done: i + 1, n: state.pop.length });
        await tick();
      }
      const order = fit.map((f, i) => i).sort((x, y) => fit[y] - fit[x] || x - y), best = fit[order[0]], avg = fit.reduce((s, f) => s + f, 0) / fit.length;
      const rng = mkRng(mix(state.seed, g + 7)), next = [];
      for (let i = 0; i < ELITE; i++) next.push(Object.assign({}, state.pop[order[i]]));
      while (next.length < state.pop.length) {
        const c = crossover(state.pop[order[tourney(rng, order.length)]], state.pop[order[tourney(rng, order.length)]], rng);
        if (rng() < MUT) movePoint(c, rng);
        next.push(c);
      }
      state = { ...state, gen: g + 1, pop: next, hist: state.hist.concat([{ best: Math.round(best * 10) / 10, avg: Math.round(avg * 10) / 10 }]), top: { p: Object.assign({}, state.pop[order[0]]), fit: Math.round(best * 10) / 10 } };
      emit({ type: 'gen', state });
    }
    emit({ type: 'done', state });
    return state;
  }
  window.LAB = { CHAR_VER, charVer, POP, ELITE, MATCHES, MAXSEC, FOES, mkRng, makeGene, upgrade, runMatch, evalOne, start, run, movePoint, crossover, sumP };
})();

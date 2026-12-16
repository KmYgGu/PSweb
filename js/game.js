/* =========================================================
 * 전투 엔진 (시뮬레이션 + 렌더링). DOM 비의존 시뮬레이션: Battle.update(dt)
 * ========================================================= */
const W = 360, H = 640;
const AR = { x: 12, y: 120, w: 336, h: 410 };
// 기본 공격 = 충돌(부딪힘) 피해: ATK x BUMP_K, 각자 atkRate 쿨타임. 근접 공격 = 무기 공격(사거리 < MELEE_RANGE 캐릭터만, 사거리 안에서 자동)
// 근접 무기 캐릭터별 무기 스프라이트 키 (def.weapon 으로 덮어쓰기 가능)
const WEAPON_KEY = { swordsman: 'sword', tank: 'mace', assassin: 'dagger', lancer: 'spear', berserker: 'axe', evelyn: 'heelLeg', kidomusha: 'tachi', duck: 'duckHead', galford: 'ninjato', broly: 'kiFistG', paragus: 'kiFistP' };
const BUMP_K = 0.85, MELEE_RANGE = 80;
// ===== B타입 전투 규칙 (A타입=기존 방식은 이 값들을 전혀 읽지 않음) =====
// 근접 평타 쿨타임 배율 = cdBase + max(0, 사거리 - cdRefRange) * cdPerPx   (예: 사거리 56 → ×1.5, 78 → ×1.83)
const B_MODE = {
  cdBase: 1.5, cdRefRange: 56, cdPerPx: 0.015,
  skillCd: false,   // true 로 바꾸면 근접 캐릭터(사거리 < MELEE_RANGE)의 스킬 쿨타임에도 같은 배율 적용
  flipDot: 0.2,     // 피격 반전 임계: 이동 방향·공격이 온 방향 내적이 이 값보다 클 때만 반전 (≈ 78° 이내로 다가가는 중)
};
const bMeleeCdK = u => B_MODE.cdBase + Math.max(0, u.st.range - B_MODE.cdRefRange) * B_MODE.cdPerPx;
// 원거리 공통(v2 밸런스): 사거리 ≥ MELEE_RANGE 캐릭터(듀얼리스트 포함)는 적과 부딪히면 혼자 더 멀리 튕겨 나감
const RANGED_PUSH = { sep: 1.6, boost: 1.4, aim: 0.85 }; // sep: 위치 분리 배율, boost: 충돌 가속(일반 0.45), aim: 정반대 방향으로 꺾는 비율 // 충돌·무기 공격은 서로 독립 (별도 쿨타임)
const MANUAL = { top: 1.3, acc: 5.5, fric: 2.4, bounce: 0.75, drift: 1.0 }; // 직접 조종 이동감: 최고 속도 배율, 가속·감속(마찰, 클수록 빨리 멈춤), 튕길 때 남는 속도, 드리프트 먼지가 나는 각 차이(rad)
const FLIP_HOLD = 0.5; // 직접 플레이 모드: 반전 뒤 이 시간(초) 동안 AI 방향 전환을 되돌림 (벽·건물·캐릭터 충돌 반사는 그대로)
const RAMP_START = 25, RAMP_RATE = 0.13; // 장기전 방지 피해 증가 (시작 초, 초당 증가율)
const PROJ_COL = { flame: '#ffae6b', holy: '#fff0a0', magic: '#a8d8ff', arrow: '#e8e0c8', arrowG: '#a8f07a', wire: '#ffb070' };
const TEAM_COL = ['#6aa8ff', '#ff7b7b'];
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const playSfx = (name, o) => { if (window.Sfx) Sfx.play(name, o); };
// 캐릭터 효과음: (캐릭터 id, 이벤트) → js/sfx.js CHAR 표. 소리만 냄 (시뮬 상태·난수 사용 안 함, 헤드리스에선 아무것도 안 함)
const charSfx = (u, ev) => { if (window.Sfx && u && u.def) Sfx.play('char', { id: u.def.id, ev, owner: u, alt: ev !== 'basic' ? (u.schCopy ? u.schCopy.schFromId : u.schLastFrom) : undefined }); }; // schLastFrom: 흡수 초기화 뒤 늦게 맞는 흡수 스킬 타격도 원 캐릭터 소리 (소리 전용 값) // alt: 슈르프가 흡수한 스킬 → 원 캐릭터 소리 (슈르프 자기 소리가 우선, 기본 공격 제외)
const projectileColor = p => p.kind === 'magic' && p.hit && ELEMENT_DEFS[p.hit.element] ? ELEMENT_DEFS[p.hit.element].color : PROJ_COL[p.kind] || '#a8d8ff';
// 스프라이트 좌우 배율: sprite.faces = { front: 'left'|'right', back: ... } (원본이 바라보는 방향). 없으면 원본은 오른쪽을 본다고 가정
const waterImmune = (u, z) => !!(z && (z.water || z.id === 'water') && u.def.traits && u.def.traits.includes('waterproof')); // 패시브 '오리'
const spriteSX = (def, back, facing) => { const F = def.sprite && def.sprite.faces; if (!F) return facing; return facing * (((back ? F.back : F.front) || 'right') === 'left' ? -1 : 1); };
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// 너무 수평/수직인 각도 방지 (벽에 붙어 미끄러지는 현상 방지)
function fixAngle(a) {
  let c = Math.cos(a), s = Math.sin(a);
  const m = 0.3;
  if (Math.abs(c) < m) c = Math.sign(c || 1) * m;
  if (Math.abs(s) < m) s = Math.sign(s || 1) * m;
  return Math.atan2(s, c);
}
// 건물 인스턴스 (균열/잔해 모양을 미리 생성)
function makeBuilding(def, i) {
  let seed = (i + 1) * 9301;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const b = { ...def, maxHp: def.hp, hp: def.hp, dead: false, hitT: 0, cracks: [], rubble: [], windows: [] };
  for (let s = 0; s < 3; s++) { // 균열 3단계
    const lines = [];
    for (let k = 0; k < 2; k++) {
      let x = def.x + 4 + rnd() * (def.w - 8), y = def.y - 14 + rnd() * (def.h * 0.6);
      const pts = [[x, y]];
      for (let j = 0; j < 4; j++) { x += (rnd() - 0.5) * 10; y += 3 + rnd() * 5; pts.push([x, y]); }
      lines.push(pts);
    }
    b.cracks.push(lines);
  }
  for (let k = 0; k < 26; k++) b.rubble.push([def.x + rnd() * def.w, def.y + rnd() * def.h, 2 + rnd() * 5, 2 + rnd() * 4, Math.floor(rnd() * 3)]);
  for (let k = 0; k < 12; k++) b.windows.push(rnd() < 0.45);
  return b;
}
const easeOut = t => 1 - Math.pow(1 - t, 3);
// 떠오르는 숫자 애니메이션 (일반·직접 플레이 공용). 0.9초짜리는 예전과 같고, 합친 숫자(mergeNum)는 dur 이 늘어나 위에 머물다 사라지며 더해질 때마다 한 번 튐.
function numAnim(t) {
  const q = Math.min(1, t.t / 0.9), left = t.dur - t.t;
  let pop = q < 0.15 ? 0.7 + (t.impact ? 0.65 : 0.375) * easeOut(q / 0.15) : 1;
  if (t.mt != null) { const k = (t.t - t.mt) / 0.12; if (k >= 0 && k < 1) pop = Math.max(pop, 1 + 0.35 * (1 - k)); }
  return { pop, alpha: left < 0.315 ? Math.max(0, left / 0.315) : 1, rise: easeOut(q) };
}
const easeInOut = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

class Unit {
  constructor(def, team, slot = 0, n = 1) {
    this.def = def; this.team = team; this.slot = slot; this.n = n; // slot: 팀 내 순번, n: 팀 인원 (파라가스&브로리 = 2)
    this.gender = def.gender || 'male'; this.form = null; // form: 변신 정의 (전설의 슈퍼사이어인 등)
    this.st = { ...STAT_DEFAULTS, ...def.stats };
    this.maxHp = this.st.hp; this.hp = this.maxHp;
    this.x = team === 0 ? AR.x + 70 : AR.x + AR.w - 70;
    this.y = AR.y + AR.h / 2 + (team === 0 ? 50 : -50) + (n > 1 ? (slot ? 1 : -1) * 34 : 0);
    if (n > 1) this.x += (slot ? -1 : 1) * (team === 0 ? 14 : -14);
    this.facing = team === 0 ? 1 : -1;
    this.atkT = rand(0.6, 0.9);
    this.skills = def.skills || [];
    this.skillT = this.skills.map(s => s.cd * rand(0.35, 0.5));
    // 이동 방향 (각도). 대각선 위주로 출발
    this.dir = (team === 0 ? 0 : Math.PI) + (Math.random() < 0.5 ? -1 : 1) * rand(0.5, 1.0);
    this.bumpT = 0; this.boost = 0; this.trailT = 0;
    this.zone = null; this.o2 = null; this.o2Max = 3; this.o2Regen = 1.5; this.o2T = 0; this.rippleT = 0; this.bldT = -1;
    this.statuses = []; this.flash = 0; this.buffs = []; this.action = null;
    this.walk = 0; this.moving = false; this.dead = false; this.deadT = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = rand(1, 2.5);
    this.swing = 0; this.kx = 0; this.ky = 0;
    this.res = {}; for (const k in (def.resources || {})) this.res[k] = def.resources[k].start || 0; // 범용 자원
  }
  buff(t) { return this.buffs.find(b => b.type === t); }
  status(id) { return this.statuses.find(s => s.id === id); }
  // 상태이상 질의: 플래그(true 또는 함수) / 배율 / 최대값
  blocked(k) {
    for (const s of this.statuses) { const d = STATUS_DEFS[s.id], v = d && d[k]; if (v === true || (typeof v === 'function' && v(this, s))) return true; }
    return false;
  }
  smult(k) { let m = 1; for (const s of this.statuses) { const d = STATUS_DEFS[s.id]; if (d && d[k] != null) m *= d[k]; } return m; }
  smax(k) { let m = 0; for (const s of this.statuses) { const d = STATUS_DEFS[s.id]; if (d && d[k] != null) m = Math.max(m, d[k]); } return m; }
  get stun() { return this.blocked('blocksAct'); }
  get airborne() { return !!this.air; } // 공중 상태 (트램펄린 등)
  mult(k) { let m = 1; for (const b of this.buffs) if (b[k] != null) m *= b[k]; return m; }
  get speed() { return this.st.spd * this.mult('spdMul') * this.smult('spdMul') * (1 + this.boost) * ((this.zone && !waterImmune(this, this.zone) && this.zone.spdMul) || 1) * ((this.barrier && this.barrier.spdMul) || 1) * (this.terrainMul || 1) * (this.bbHoldMul || 1); } // bbHoldMul: t394u 농구 AI 모드 공 든 유닛 감속 (평소 1)
  get atkRate() { return this.st.atkRate * this.mult('atkRateMul'); }
  get reach() { return this.st.range + 20 + this.pad; }
  get pad() { return 15 * (this.size - 1); } // 큰 캐릭터 추가 반경
  get size() { return ((this.form && this.form.size) || this.def.size || 1) * (this.shrinkK || 1); } // shrinkK: 수축(카이바) // 충돌 반경 배율 (변신 시 form.size)
  get fdef() { return this.form || (this.oni && this.def.oni ? this.def.oni.form : this.def); } // 현재 스프라이트 정의
}

// 타이머 한 번에: 남은 시간 줄이고, 끝난 것(t <= 0)은 순서대로 꺼내 돌려줌(없으면 null), 남은 것(t > 0)만 같은 배열에 남김. 예전 filter 두 번과 같은 결과 (매 스텝 새 배열 없음)
function tickTimers(o, k, dt) {
  const T = o[k]; if (!T.length) return null; let due = null, j = 0;
  for (const t of T) t.t -= dt;
  for (let i = 0; i < T.length; i++) { const t = T[i]; if (t.t > 0) T[j++] = t; else if (t.t <= 0) (due || (due = [])).push(t); }
  T.length = j; return due;
}
// STAGE_HOOKS 중 그 메서드가 있는 훅만 (원래 순서 그대로) 미리 걸러 둠: 매 스텝·매 위치 계산마다 훅 45개를 다 훑지 않게. 훅은 스크립트 로드 때만 추가되므로 개수가 바뀌면 다시 만듦
const HKC = { n: -1, m: {} };
function HK(k) { if (HKC.n !== STAGE_HOOKS.length) { HKC.n = STAGE_HOOKS.length; HKC.m = {}; } return HKC.m[k] || (HKC.m[k] = STAGE_HOOKS.filter(h => h[k])); }
class Battle {
  constructor(defA, defB, hooks = {}, stageId = 'arena') {
    // 팀 구성: def.partner 가 있으면 [partner, def] 2인 팀 (파라가스 & 브로리). 그 외는 기존 1v1 그대로
    const squad = d => d.partner ? [d.partner, d] : [d], A = squad(defA), B = squad(defB);
    this.u = [...A.map((d, i) => new Unit(d, 0, i, A.length)), ...B.map((d, i) => new Unit(d, 1, i, B.length))];
    this.multi = this.u.length > 2;
    this.stageId = STAGE_DEFS[stageId] ? stageId : 'arena';
    this.modeB = hooks.mode === 'B'; // 전투 타입 (기본 A = 기존 방식)
    this.focusMode = !!hooks.focusMode; // 경기 집중 모드 (기본 끄기 — 예전 호출부와 비트 동일)
    this.aiMode = !!hooks.aiMode; this.aiSkipTeam = hooks.aiSkipTeam ?? -1; // AI 모드 (js/aimode.js, 기본 끄기 — 꺼지면 이동 그대로). aiSkipTeam: 직접 플레이에서 사람이 조종하는 팀
    this.stage = STAGE_DEFS[this.stageId];
    this.buildings = (this.stage.buildings || []).map((b, i) => makeBuilding(b, i));
    this.rules = { bumpDmg: 8, bumpSpeedK: 0.03, projK: 0.6, meleeK: 0.5, strongMin: 60, ...(this.stage.buildingRules || {}) };
    if (this.stage.spawns) this.u.forEach(u => { const s = this.stage.spawns[u.team]; u.x = s.x + (u.n > 1 ? (u.slot ? -1 : 1) * (u.team ? -12 : 12) : 0); u.y = s.y + (u.n > 1 ? (u.slot ? 1 : -1) * 32 : 0); });
    this.u.forEach(u => { this.resolveBuildings(u, true); u.zone = this.zoneAt(u.x, u.y); });
    this.balls = []; this.initBalls();
    this.iceSegs = [];
    const IW = this.stage.iceWalls;
    if (IW) for (const side of ['top', 'bottom', 'left', 'right']) {
      const horiz = side === 'top' || side === 'bottom', len = horiz ? AR.w : AR.h, n = Math.round(len / IW.segLen);
      for (let i = 0; i < n; i++) this.iceSegs.push({ side, a0: (horiz ? AR.x : AR.y) + len * i / n, a1: (horiz ? AR.x : AR.y) + len * (i + 1) / n, hp: IW.hp, maxHp: IW.hp, dead: false, hitT: 0, seed: i * 7 + side.length });
    }
    this.proj = []; this.parts = []; this.texts = []; this.tele = []; this.timers = []; this.fx = [];
    this.time = 0; this.slowT = 0; this.zoom = null; this.lastBump = -1; this.over = false; this.winner = null; this.ended = false; this.endT = 0;
    this.shakeT = 0; this.shakeA = 0; this.hooks = hooks;
    this.visualFx = []; this.visualTime = 0; this.impactReady = 0; this.finisher = null;
    this.stats = { lands: 0, shockHits: 0, knocks: 0 };
    this.endType = null; this.resultText = null;
    this.play = AR; // 실제 이동 가능 영역 (스테이지 훅이 좁힐 수 있음: 아이돌 무대 등)
    for (const h of STAGE_HOOKS) h.init && h.init(this); // 스테이지 확장 훅 (js/stages2.js)
    if (this.multi) this.u.forEach(u => { if (u.n > 1) { const p = this.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y; this.resolveBuildings(u, true); } });
  }
  // 상대: 1v1 이면 유일한 상대. 다인 팀이면 가장 가까운 '살아있는' 상대 (히스테리시스: 새 후보가 25% 이상 가까워야 교체)
  enemy(u) {
    const es = this.u.filter(o => o.team !== u.team);
    if (es.length === 1) return es[0];
    const live = es.filter(o => !o.dead && !o.hidden);
    if (!live.length) return es[0];
    if (live.length === 1) return (u.tgtU = live[0]);
    let best = live[0]; for (const o of live) if (dist(u, o) < dist(u, best)) best = o;
    const cur = u.tgtU && live.includes(u.tgtU) ? u.tgtU : null;
    if (!cur || dist(u, best) < dist(u, cur) * 0.75) u.tgtU = best;
    return u.tgtU;
  }
  foes(u) { return this.u.filter(o => o.team !== u.team && !o.dead); }      // 살아있는 상대 전원
  allies(u) { return this.u.filter(o => o !== u && o.team === u.team && !o.dead); } // 살아있는 아군 (자신 제외)
  teamAlive(t) { return this.u.some(o => o.team === t && !o.dead); }
  teamBest(t) { const L = this.u.filter(o => o.team === t); return L.filter(o => !o.dead).sort((a, c) => c.hp / c.maxHp - a.hp / a.maxHp)[0] || L[L.length - 1]; } // 승자 대표 (살아있는 쪽, 체력 비율 높은 쪽)
  // ---------- 대사 ----------
  // def.lines = { skill: { 스킬명: [..] }, event: { 이벤트: [..] }, cd?: { 이벤트: 초 } }. 같은 대사 연속 방지, 이벤트별/캐릭터별 쿨다운
  line(u, kind, key) {
    const L = (u.form && u.form.lines) || u.def.lines;
    let arr = L && L[kind] && L[kind][key];
    if (!arr || !arr.length) return null;
    // 대사 항목: 문자열 또는 { t, female: true } (상대가 여성일 때만 후보). '{opp}' → 가장 가까운 생존 상대 이름
    const fancy = arr.some(x => typeof x !== 'string' || x.includes('{opp}')), opp = fancy ? this.enemy(u) : null;
    if (fancy) { arr = arr.filter(x => typeof x === 'string' || !x.female || (opp && opp.gender === 'female')); if (!arr.length) return null; }
    u.voice = u.voice || { last: {}, prev: {}, any: -9 };
    const force = kind === 'skill' || key === 'win' || key === 'lose' || key === 'fallCrevasse' || key === 'battleStart';
    const cd = (L.cd && L.cd[key]) ?? (kind === 'skill' ? 0 : 6);
    if (!force && (this.time - (u.voice.last[kind + key] ?? -99) < cd || this.time - u.voice.any < 1.2)) return null;
    let i = Math.floor(Math.random() * arr.length);
    if (arr.length > 1 && i === u.voice.prev[kind + key]) i = (i + 1) % arr.length;
    u.voice.prev[kind + key] = i; u.voice.last[kind + key] = this.time; u.voice.any = this.time;
    const x = arr[i], t = typeof x === 'string' ? x : x.t;
    return fancy ? t.replace(/\{opp\}/g, opp ? opp.def.name : '') : t;
  }
  say(u, key) { // 이벤트 대사 → 로그 + 말풍선
    const t = this.line(u, 'event', key); if (!t) return;
    this.hooks.onVoice && this.hooks.onVoice(u, t, null);
    this.bubble(u, t);
  }
  bubble(u, t) { return; this.texts.push({ x: u.x, y: u.y - 70 - u.pad * 2.2, txt: t, color: '#fff6dc', size: 8, t: 0, dur: 1.6, bubble: true, u }); }
  later(t, fn) { this.timers.push({ t, fn }); }
  // 엔진 이벤트 → STAGE_HOOKS[].on(b, ev, ...args). 하나라도 true 를 반환하면 '무효' (듀얼리스트 함정 등, js/duel.js)
  emit(ev, ...a) { let neg = false; for (const h of HK('on')) if (h.on(this, ev, ...a)) neg = true; return neg; }
  clampPos(x, y, pad = 0, u = null) {
    if (u) for (const h of HK('noClamp')) if (h.noClamp(this, u)) return { x, y };
    for (const h of HK('clamp')) { const p = h.clamp(this, x, y, pad); x = p.x; y = p.y; }
    const P = this.play || AR; x = clamp(x, P.x + 14 + pad, P.x + P.w - 14 - pad); y = clamp(y, P.y + 26 + pad, P.y + P.h - 8 - pad * 0.5);
    const C = this.stage && this.stage.circle;
    if (C) { const R = this.circleR() - 12 - pad, dx = x - C.cx, dy = y - C.cy, d = Math.hypot(dx, dy); if (d > R) { x = C.cx + dx / d * R; y = C.cy + dy / d * R; } }
    return { x, y };
  }
  // 원형 경기장 현재 반지름 (부드럽게 축소)
  circleR(t = this.time) {
    const C = this.stage.circle; if (!C) return Infinity;
    const p = clamp((t - C.start) / C.dur, 0, 1);
    return C.r0 - (C.r0 - C.rMin) * easeInOut(p);
  }
  circleWall(u) {
    const C = this.stage.circle; if (!C || u.dead) return;
    const R = this.circleR() - 12 - u.pad, dx = u.x - C.cx, dy = u.y - C.cy, d = Math.hypot(dx, dy);
    if (d < R - 0.5) return;
    const nx = dx / d, ny = dy / d;
    u.x = C.cx + nx * R; u.y = C.cy + ny * R;
    if (u.action && u.action.type === 'dash') u.action.tx = u.x, u.action.ty = u.y, u.action.sx = u.x, u.action.sy = u.y;
    let vx = Math.cos(u.dir), vy = Math.sin(u.dir);
    const dot = vx * nx + vy * ny;
    if (dot > 0) { // 법선 기준 반사
      vx -= 2 * dot * nx; vy -= 2 * dot * ny;
      u.dir = Math.atan2(vy, vx) + rand(-0.25, 0.25); u.bnc = (u.bnc || 0) + 1; u.wbnc = (u.wbnc || 0) + 1;
      if (this.time - (u.wallT || -1) > 0.12) { u.wallT = this.time; this.dust(u.x, u.y); this.ring(u.x + nx * 10, u.y, 2, 10, 0.2, '#f0e8e0'); playSfx('wall'); }
    }
  }
  // ---------- 볼풀 ----------
  initBalls() {
    const B = this.stage.balls; this.balls = [];
    if (!B) return;
    const cols = Math.ceil(Math.sqrt(B.count * B.area.w / B.area.h)), rows = Math.ceil(B.count / cols);
    for (let i = 0; i < B.count; i++) {
      const c = i % cols, r = Math.floor(i / cols);
      this.balls.push({ x: B.area.x + (c + 0.5) * B.area.w / cols + rand(-3, 3), y: B.area.y + (r + 0.5) * B.area.h / rows + rand(-3, 3), vx: 0, vy: 0, r: B.r, color: B.colors[i % B.colors.length], z: 0 });
    }
  }
  pushBalls(x, y, r, power) { // 범위 충격으로 공 밀기
    for (const bl of this.balls) {
      const dx = bl.x - x, dy = bl.y - y, d = Math.hypot(dx, dy);
      if (d < r && d > 0.01) { const k = power * (1 - d / r); bl.vx += dx / d * k; bl.vy += dy / d * k; }
    }
  }
  updateBalls(dt) {
    const B = this.stage.balls; if (!B || !this.balls.length) return;
    const fr = Math.exp(-B.friction * dt), e = B.restitution;
    const L = AR.x + 4, Rr = AR.x + AR.w - 4, T = AR.y + 4, Bt = AR.y + AR.h - 4;
    for (const b of this.balls) {
      const sp2 = b.vx * b.vx + b.vy * b.vy;
      if (sp2 < 9) { b.vx = b.vy = 0; continue; }
      b.x += b.vx * dt; b.y += b.vy * dt; b.vx *= fr; b.vy *= fr;
      if (b.x < L + b.r) { b.x = L + b.r; b.vx = Math.abs(b.vx) * e; }
      if (b.x > Rr - b.r) { b.x = Rr - b.r; b.vx = -Math.abs(b.vx) * e; }
      if (b.y < T + b.r) { b.y = T + b.r; b.vy = Math.abs(b.vy) * e; }
      if (b.y > Bt - b.r) { b.y = Bt - b.r; b.vy = -Math.abs(b.vy) * e; }
    }
    // 공-공 충돌 (공간 격자)
    const S = 12, grid = new Map();
    for (const b of this.balls) { const k = ((b.x / S) | 0) * 1000 + ((b.y / S) | 0); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(b); }
    for (const b of this.balls) {
      const moving = b.vx !== 0 || b.vy !== 0; if (!moving) continue;
      const gx = (b.x / S) | 0, gy = (b.y / S) | 0;
      for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
        const a = grid.get((gx + ox) * 1000 + gy + oy); if (!a) continue;
        for (const c of a) {
          if (c === b) continue;
          const dx = c.x - b.x, dy = c.y - b.y, d2 = dx * dx + dy * dy, R = b.r + c.r;
          if (d2 >= R * R || d2 < 0.0001) continue;
          const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, pen = (R - d) / 2;
          b.x -= nx * pen; b.y -= ny * pen; c.x += nx * pen; c.y += ny * pen;
          const rel = (b.vx - c.vx) * nx + (b.vy - c.vy) * ny;
          if (rel > 0) { const j = rel * (1 + e) / 2; b.vx -= j * nx; b.vy -= j * ny; c.vx += j * nx; c.vy += j * ny; }
        }
      }
    }
    // 캐릭터-공
    for (const u of this.u) {
      if (u.dead || u.airborne) continue;
      const ux = Math.cos(u.dir) * u.speed, uy = Math.sin(u.dir) * u.speed;
      for (const b of this.balls) {
        const dx = b.x - u.x, dy = b.y - (u.y - 3), R = 12 + u.pad + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= R * R || d2 < 0.0001) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        b.x = u.x + nx * R; b.y = u.y - 3 + ny * R;
        const vin = (u.moving || u.action ? ux * nx + uy * ny : 0) - (b.vx * nx + b.vy * ny); // 접근 속도
        if (vin <= 0) continue;
        // 공은 튕겨 날아감
        const sp = Math.max(u.speed, 120) * B.push + 60;
        b.vx = nx * sp + rand(-30, 30); b.vy = ny * sp + rand(-30, 30); b.z = 7;
        if (u.action && (u.action.type === 'dash' || u.action.type === 'chase' || u.action.type === 'charge')) continue; // 돌진 중엔 뚫고 지나감
        // 캐릭터도 캐릭터끼리 충돌과 동일하게 반사 + 짧은 가속
        let vx = Math.cos(u.dir), vy = Math.sin(u.dir);
        const dot = vx * nx + vy * ny;
        if (dot > 0) { vx -= 2 * dot * nx; vy -= 2 * dot * ny; }
        u.dir = fixAngle(Math.atan2(vy, vx) + rand(-0.2, 0.2)); u.bnc = (u.bnc || 0) + 1;
        u.boost = Math.max(u.boost, B.boost ?? 0.45);
        u.kx -= nx * 5; u.ky -= ny * 5;
        u.x -= nx * 1.5; u.y -= ny * 1.5;
        if (this.time - (u.ballFxT || -1) > 0.2) {
          u.ballFxT = this.time;
          const mx = u.x + nx * 12, my = u.y - 3 + ny * 12;
          this.ring(mx, my, 3, 16, 0.22, '#f4ecd8');
          this.burst(mx, my - 6, b.color, 6);
        }
      }
    }
    for (const b of this.balls) b.z = Math.max(0, b.z - dt * 18); // 튀어 오름 표현
  }


  // ---------- 시뮬레이션 ----------
  // 화면 시간으로 재생: 배속과 무관하게 타격 문양과 반동을 읽을 수 있게 한다.
  updateVisual(dt) {
    this.visualTime += dt;
    for (const f of this.visualFx) f.t += dt;
    this.visualFx = this.visualFx.filter(f => f.t < f.dur);
    for (const u of this.u) if (u.recoil) { u.recoil.t += dt; if (u.recoil.t >= u.recoil.dur) u.recoil = null; }
    if (this.finisher) this.finisher.t += dt;
  }
  impact(x, y, ang, color, tier = 0, element = 'blunt', delivery = '') {
    // 짧은 간격의 다단 공격은 문양 수와 카메라 반응을 제한한다.
    const IQ = this._impQ || (this._impQ = []); while (IQ.length && IQ[0] < this.time - 0.28) IQ.shift(); // 개수 제한은 게임 시간 기준 (리플레이 재현성)
    if (IQ.length >= 18) return; IQ.push(this.time);
    this.visualFx.push({ type: 'impact', x, y, ang, color, tier, element, delivery, t: 0, dur: tier ? 0.28 : 0.18 });
    if (tier && this.time >= this.impactReady) { // 게임 시간 기준 (리플레이 재현성: 실시간 프레임과 무관)
      this.impactReady = this.time + 0.14;
      this.hitstop(tier === 2 ? 0.055 : 0.035);
      this.shake(tier === 2 ? 2.2 : 1.2);
      this.zoomAt(x, y, tier === 2 ? 0.035 : 0.018);
    }
  }
  finishImpact(tgt, winner) {
    if (this.freeze || this.finisher) return; // 엑조디아는 전용 연출 유지
    this.finisher = { x: tgt.x, y: tgt.y - 20 - this.airZ(tgt), winner, t: 0, dur: 1.1 };
    this.visualFx.push({ type: 'impact', x: this.finisher.x, y: this.finisher.y, ang: -0.45, color: '#ffe3a0', tier: 3, element: 'slash', t: 0, dur: 0.48 });
    this.zoomAt(tgt.x, tgt.y - 20, 0.08);
  }
  // 고속 이동 터널링 방지: 최대 1/120초 단위로 쪼개서 진행
  update(dt) {
    if (this.slowT > 0) { this.slowT -= dt; dt *= 0.35; } // 히트스톱(짧은 슬로모션)
    if (this.zoom) { this.zoom.t += dt; if (this.zoom.t > this.zoom.dur) this.zoom = null; }
    const n = Math.max(1, Math.ceil(dt / (1 / 120) - 1e-6));
    for (let i = 0; i < n; i++) this.step(dt / n);
  }
  step(dt) {
    if (!this.started) { this.started = true; this.u.forEach(u => this.say(u, 'battleStart')); playSfx('start'); }
    if (this.freeze) { this.frozenStep(dt); return; } // 전투 정지 (엑조디아 연출 등): 유닛/투사체/스킬/상태/해저드 모두 멈춤
    this.time += dt;
    if (!this.fever && this.time >= RAMP_START) { this.fever = true; this.hooks.onSystem && this.hooks.onSystem('전투가 격렬해집니다! (피해량 점점 증가)'); }
    const due = tickTimers(this, 'timers', dt); if (due) for (const t of due) t.fn();

    for (const u of this.u) { this._curU = u; this.updateUnit(u, dt); } this._curU = null; // _curU: 지금 행동 중인 유닛 → 예고 판정(tele)에 팀 표시 (AI 모드 예측용, 판정·난수 무관)
    for (let i = 0; i < this.u.length; i++) for (let j = i + 1; j < this.u.length; j++) this.collide(this.u[i], this.u[j]);
    if (this.buildings.some(bl => bl.life != null)) { // 임시 지형 (브로리 지반 격파): 수명이 다하면 복구
      for (const bl of this.buildings) if (bl.life != null) { bl.life -= dt; if (bl.life <= 0) { this.smoke(bl.x + bl.w / 2, bl.y + bl.h / 2, '#9a8a78', 10); this.dust(bl.x + bl.w / 2, bl.y + bl.h / 2); } }
      this.buildings = this.buildings.filter(bl => bl.life == null || bl.life > 0);
    }
    for (const u of this.u) { this.updateAir(u, dt); if (!u.airborne) this.resolveBuildings(u); this.circleWall(u); if (!u.airborne) this.updateTerrain(u, dt); }
    this.updateBalls(dt);
    for (const u of this.u) if (u.flipHold) this.holdFlip(u); // 직접 플레이 모드 반전 유지 (반전한 적 없으면 아무 일 없음)
    for (const h of HK('step')) h.step(this, dt);
    for (const bl of this.buildings) bl.hitT = Math.max(0, bl.hitT - dt);
    this.updateProj(dt);
    for (const p of this.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g || 0) * dt; p.vx *= 1 - 2 * dt; }
    this.parts = this.parts.filter(p => p.life > 0);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter(t => t.t < t.dur);
    for (const t of this.tele) t.t += dt;
    this.tele = this.tele.filter(t => t.t < t.dur);
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter(f => f.t < f.dur);
    this.shakeT = Math.max(0, this.shakeT - dt);
    if (this.over) {
      this.endT += dt;
      if (!this.ended && this.endT > 1.3 && (!this.finisher || this.finisher.t >= 0.9)) { this.ended = true; this.hooks.onEnd && this.hooks.onEnd(this.winner); }
    }
  }

  // 전투 정지 중 진행: 정지 전용 타이머 + 순수 시각 효과 + 결과 처리만
  frozenStep(dt) {
    const F = this.freeze;
    const due = tickTimers(F, 'timers', dt); if (due) for (const t of due) t.fn();
    for (const h of HK('frozenStep')) h.frozenStep(this, dt);
    for (const p of this.parts) { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += (p.g || 0) * dt; p.vx *= 1 - 2 * dt; }
    this.parts = this.parts.filter(p => p.life > 0);
    for (const t of this.texts) t.t += dt;
    this.texts = this.texts.filter(t => t.t < t.dur);
    for (const f of this.fx) f.t += dt;
    this.fx = this.fx.filter(f => f.t < f.dur);
    this.shakeT = Math.max(0, this.shakeT - dt);
    if (this.over) {
      this.endT += dt;
      if (!this.ended && this.endT > 1.3) { this.ended = true; this.hooks.onEnd && this.hooks.onEnd(this.winner); }
    }
  }
  // 전투 정지 시작. winner 지정 시 승자 고정 (다른 승리/KO 판정이 덮어쓰지 못함)
  freezeBattle(winner) {
    if (this.freeze) return;
    this.freeze = { timers: [], winner: winner || null };
    this.proj = [];
    for (const u of this.u) { u.action = null; u.push = null; u.vx = 0; u.vy = 0; u.kx = 0; u.ky = 0; u.boost = 0; }
  }
  // ---------- 직접 플레이 모드 (js/direct.js) ----------
  // 플레이어 입력 = 진행 방향 반전 (난수 안 씀). 리플레이는 입력이 들어간 스텝 번호로 똑같이 다시 넣어 재현 (main.js REC.inp)
  playerFlip(u) {
    if (!u || u.dead || this.over || this.freeze || u.action) return false; // 돌진·스킬 동작 중에는 동작이 이동을 정함
    if (u.manual) return false; // 직접 조종: 클릭·탭으로 방향을 바꾸지 않음 (이동은 키·조이패드)
    u.dir = fixAngle(u.dir + Math.PI);
    if (u.v) { u.v[0] = -u.v[0]; u.v[1] = -u.v[1]; } // 빙판 관성도 반대로
    u.flipHold = { until: this.time + FLIP_HOLD, dir: u.dir, n: u.bnc || 0 };
    return true;
  }
  // 직접 플레이의 스테이지 입력 (야구장 스윙·투구 게이지·송구 등, js/baseball.js BB.act). 받아들이면 true → 리플레이에 [스텝, 유닛, 종류, 값] 으로 기록
  // 직접 조종 이동 (속도 벡터 u.mv): 누르는 방향으로 가속(최고 속도 = 캐릭터 속도 × top), 손 떼면 미끄러지듯 감속, 급하게 꺾으면 드리프트(먼지),
  // 벽·캐릭터에 튕기면(u.bnc 증가) 튕긴 방향으로 속도의 bounce 만큼 유지. 입력 = 리플레이에 기록된 방향뿐이라 재현됨
  // 혼란: 자동 이동과 같이 가끔 엉뚱한 방향(s.forced)으로 감. 직접 플레이·AI가 고른 방향을 이 값으로 덮음 (AI는 미리 보정하지 않음)
  confusedDir(u) { const s = u.status && u.status('confusion'); return s && s.forced != null ? s.forced : null; }
  manualMove(u, dt) {
    const M = MANUAL, v = u.mv || (u.mv = [0, 0]);
    if (u.mbn !== (u.bnc || 0)) { u.mbn = u.bnc || 0; const s = Math.hypot(v[0], v[1]) * M.bounce; v[0] = Math.cos(u.dir) * s; v[1] = Math.sin(u.dir) * s; } // 튕김
    const top = u.speed * M.top, want = this.confusedDir(u) != null ? this.confusedDir(u) : u.steer; // 혼란 중엔 입력 대신 엉뚱한 방향
    if (want != null) {
      const ice = this.stage.ice ? 0.3 : 1, tx = Math.cos(want) * top, ty = Math.sin(want) * top, a = 1 - Math.exp(-M.acc * ice * dt), sp0 = Math.hypot(v[0], v[1]); // 빙판: 가속·감속 30% (더 미끄러움)
      if (sp0 > 120) { let d = want - Math.atan2(v[1], v[0]); d = Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); if (d > M.drift && Math.random() < dt * 30) this.parts.push({ x: u.x + rand(-5, 5), y: u.y + 1, vx: -v[0] * 0.15 + rand(-20, 20), vy: -v[1] * 0.15 + rand(-20, 20), life: 0.35, max: 0.35, color: '#b8b0a0', size: 2.5 }); } // 드리프트 먼지
      v[0] += (tx - v[0]) * a; v[1] += (ty - v[1]) * a;
      const vm = Math.hypot(v[0], v[1]); if (vm > top * 1.6) { v[0] *= top * 1.6 / vm; v[1] *= top * 1.6 / vm; } // 튕김·넉백 뒤 과속 상한
    } else { const f = Math.exp(-M.fric * (this.stage.ice ? 0.3 : 1) * dt); v[0] *= f; v[1] *= f; }
    const sp = Math.hypot(v[0], v[1]);
    if (sp < 6 && want == null) { v[0] = v[1] = 0; u.moving = false; return; }
    u.dir = Math.atan2(v[1], v[0]); u.x += v[0] * dt; u.y += v[1] * dt; u.moving = true; u.walk += dt * Math.min(sp, 160) * 0.15;
    this.bounceWalls(u);
    u.trailT -= dt; if (u.trailT <= 0) { u.trailT = 0.035; if (!u.def.noDraw) this.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.16, a: 0.1 + 0.2 * Math.min(1, sp / (top * 1.2)) }); } // 빠를수록 진한 잔상
  }
  playerAct(u, kind, val) {
    // 직접 조종(시험): 'manual' = 이 유닛을 사람이 움직임(첫 프레임 1회), 'steer' = 가고 싶은 월드 각(null = 손 뗌 → 멈춤). 이동은 updateUnit 에서
    if (kind === 'manual') { if (!u) return false; u.manual = true; return true; }
    if (kind === 'steer') { if (!u || !u.manual) return false; u.steer = val == null ? null : +val; return true; } // 아웃된 주인공(dead 처리)도 받음 → 피구 외야 분신을 움직임
    for (const h of STAGE_HOOKS) if (h.act) { const r = h.act(this, u, kind, val); if (r != null) return !!r; } return false; }
  // 반전 직후 FLIP_HOLD 초: 벽·건물·캐릭터 충돌 반사(u.bnc 증가)는 받아들이고, 그 밖의 방향 전환(스킬 끝·캐릭터 AI 등)은 반전 방향으로 되돌림
  holdFlip(u) {
    const H = u.flipHold;
    if (u.dead || u.action || this.time >= H.until) { u.flipHold = null; return; }
    if (this.confusedDir(u) != null) return; // 혼란 중엔 반전 유지도 원하는 대로 안 됨
    if ((u.bnc || 0) !== H.n) { H.n = u.bnc || 0; H.dir = u.dir; return; }
    if (u.dir !== H.dir) { u.dir = H.dir; if (u.v) { const sp = Math.hypot(u.v[0], u.v[1]); u.v = [Math.cos(H.dir) * sp, Math.sin(H.dir) * sp]; } }
  }
  freezeLater(t, fn) { if (this.freeze) this.freeze.timers.push({ t, fn }); }
  updateUnit(u, dt) {
    if (Number.isFinite(u.hp)) u.lastHp = u.hp; else { console.warn('[battle] NaN HP 복구', u.def.id); u.hp = Number.isFinite(u.lastHp) ? u.lastHp : u.maxHp; } // 방어: HP NaN 방지
    u.flash = Math.max(0, u.flash - dt); u.swing = Math.max(0, u.swing - dt); if (u.wSwing && (u.wSwing.t += dt) >= u.wSwing.dur) u.wSwing = null;
    u.boost *= Math.pow(0.08, dt); // 충돌 가속 감쇠 (~0.6초)
    if (u.def.spellCharge && !u.dead) { const SC = u.def.spellCharge; u.mCharge = Math.min(SC.cap, (u.mCharge || 0) + SC.rate * dt); } // 마법사: 맞지 않는 동안 다음 마법 강화 충전
    u.kx *= Math.pow(0.001, dt); u.ky *= Math.pow(0.001, dt);
    if (u.dead) { u.deadT += dt; return; }
    if (u.buffs.length > (u.nBuffs || 0)) this.say(u, 'buffed'); // 새 버프 감지
    for (const b of u.buffs) b.t -= dt;
    u.buffs = u.buffs.filter(b => b.t > 0); u.nBuffs = u.buffs.length;
    if (u.def.oni) this.updateOni(u, dt);
    if (u.poseT > 0) u.poseT -= dt;
    if (u.ghostChain) window.ghostTick(u, this, dt);
    if (u.spirit) { u.spirit.t -= dt; if (Math.random() < dt * 10) this.parts.push({ x: u.x + rand(-8, 8), y: u.y - rand(4, 34), vx: rand(-8, 8), vy: rand(-40, -15), life: 0.6, max: 0.6, color: '#c8d4ff', size: 2, soft: true }); if (u.spirit.t <= 0) window.spiritEnd(u, this); }
    u.hamSwing = Math.max(0, (u.hamSwing || 0) - dt);
    if (u.barrier) this.updateBarrier(u, dt);
    if (u.counter) { u.counter.t -= dt; if (u.counter.t <= 0) { u.counter = null; if (!u.dead) { this.resEvent(u, 'counterFail'); this.text(u.x, u.y - 60, '+매듭', '#ffb070', 8); } } }
    if (u.pull && !u.dead) { // 와이어에 끌려감
      const P = u.pull, s = P.src, R = 15 * (u.size + s.size) + 4, d = dist(u, s);
      P.t -= dt; if (d > R) { const k = Math.min(d - R, 640 * dt); u.x += (s.x - u.x) / d * k; u.y += (s.y - u.y) / d * k; const p = this.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y; }
      if (P.t <= 0 || d <= R) u.pull = null;
    }
    if (u.push && !u.dead) this.pushStep(u, dt); // 넉백 (파라가스 데드☆퍼니셔 등)
    { // 격투게임식 방향: 상대 위치 기준 (히스테리시스)
      const e0 = this.enemy(u), HY = 10, HX = 8;
      if (!u.dead && e0) {
        const dy = e0.y - u.y, dx = e0.x - u.x;
        if (dy > HY) u.lookUp = false; else if (dy < -HY) u.lookUp = true;  // 위에 있으면 앞모습, 아래면 뒷모습
        if (!u.blocked('blocksAct')) { if (dx > HX) u.facing = 1; else if (dx < -HX) u.facing = -1; }
      }
    }
    if (u.buff('rage') && Math.random() < dt * 14) this.spark(u.x + rand(-8, 8), u.y - rand(4, 30), '#ff8a6a', -30);
    const e = this.enemy(u);
    if (this.over) { u.moving = false; return; }
    this.updateStatuses(u, dt);
    if (this.noCombat && !(u.manual && u.steer != null)) { u.moving = false; return; } // 연습(자이로 시험장): 모두 가만히 (스킬·공격·이동 없음). 직접 조작으로 누를 때만 내 캐릭터가 움직임
    if (u.dead) return;
    u.atkT -= dt; u.bumpT = (u.bumpT || 0) - dt; const cdr = dt * u.mult('cdRate'); for (let i = 0; i < u.skillT.length; i++) u.skillT[i] -= cdr; // cdRate: 쿨타임 감소 속도 (성직자 기도)
    const noAct = u.blocked('blocksAct'), noMove = u.blocked('blocksMove');
    if (noAct && noMove) { u.moving = false; return; }
    if (u.action) { if (!noAct) { try { this.updateAction(u, e, dt); } catch (err) { console.warn('action error', u.action && u.action.type, err); u.action = null; } } return; }
    const d = dist(u, e);
    const noSkill = u.blocked('blocksSkill') || this.noCombat; // 봉인: 스킬 사용 불가 (패시브는 동작)
    for (let i = 0; i < u.skills.length && !noAct && !noSkill; i++) {
      const slot = u.skills[i], sk = SKILLS[slot.id];
      if (!sk || u.skillT[i] > 0) continue;
      if (!this.canPay(u, slot)) continue;
      let ok; try { ok = slot.canUse ? slot.canUse(u, e, d, this) : sk.canUse(u, e, d, this); } catch (err) { console.warn('skill canUse error', slot.id, err); u.skillT[i] = 9999; continue; } // 오류난 스킬은 끄고 계속 (게임 멈춤 방지)
      if (!ok) continue;
      if (this.aiMode && window.AIMODE && AIMODE.gate && AIMODE.active(this, u) && !AIMODE.gate(this, u, e, slot, i)) continue; // AI 모드: 기술별 사용 기준이 낮으면 잠깐 미룸
      u.skillT[i] = slot.cd; if (this.modeB && B_MODE.skillCd && u.st.range < MELEE_RANGE) u.skillT[i] *= bMeleeCdK(u);
      this.pay(u, slot); charSfx(u, slot.id); // 스킬 시전 효과음
      const vl = sk.say ? sk.say(u, e, this, slot) : this.line(u, 'skill', slot.name); // sk.say: 동적 대사 (예: '기를 낮추거라 <상대>!')
      this.hooks.onSkill && this.hooks.onSkill(u, slot.name, vl);
      if (vl) this.bubble(u, vl);
      if (this.emit('skill', u, slot, e)) { this.text(u.x, u.y - 60, '무효!', '#c8c0ff', 11); break; } // 함정 등으로 무효
      if (this.aiMode) u.aiCast = { slot, t: this.time }; // AI 모드: 상대가 방금 쓴 스킬 (시전 후 반응용)
      this._curSk = slot; try { sk.use(u, e, this, slot); } catch (err) { console.warn('skill use error', slot.id, err); u.skillT[i] = 9999; u.action = null; } this._curSk = null;
      break;
    }
    if (u.action) return;
    const aiStay = !noMove && !u.manual && this.aiMode && window.AIMODE && AIMODE.active(this, u) && AIMODE.steer(this, u, e); // AI 모드: 점수 높은 방향으로 u.dir 설정 (true = 제자리)
    const conf = this.confusedDir(u);
    if (u.manual && !noMove) { this.manualMove(u, dt); } else
    if (noMove || (aiStay && conf == null)) { u.moving = false; } else {
    if (conf != null) u.dir = conf; // 혼란: AI가 고른 방향을 덮음 (미리 보정하지 않음)

    // 이동: 직선 주행 + 벽 반사 (DVD 로고 방식)
    const sp = u.speed;
    if (this.stage.ice) { // 빙판: 관성/미끄러짐 (빠를수록 접지력 낮음)
      const I = this.stage.ice, wx = Math.cos(u.dir) * sp, wy = Math.sin(u.dir) * sp;
      if (!u.v) u.v = [wx, wy];
      const a = 1 - Math.exp(-I.traction * I.speedRef / Math.max(60, sp) * dt);
      u.v[0] += (wx - u.v[0]) * a; u.v[1] += (wy - u.v[1]) * a;
      const m = Math.hypot(u.v[0], u.v[1]) || 1; u.v[0] *= sp / m; u.v[1] *= sp / m; // 속도 크기 유지
      u.x += u.v[0] * dt; u.y += u.v[1] * dt;
      if (Math.random() < dt * 8) this.parts.push({ x: u.x + rand(-6, 6), y: u.y + 1, vx: -u.v[0] * 0.1, vy: -u.v[1] * 0.1, life: 0.4, max: 0.4, color: '#e8f8ff', size: 1.5 });
    } else { u.x += Math.cos(u.dir) * sp * dt; u.y += Math.sin(u.dir) * sp * dt; }
    u.moving = true; u.walk += dt * Math.min(sp, 160) * 0.15;
    this.bounceWalls(u);
    u.trailT -= dt;
    if (u.trailT <= 0) { u.trailT = 0.035; if (!u.def.noDraw) this.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.16, a: 0.16 + 0.12 * u.boost }); }
    }
    const r = u.reach;
    if (!noAct && !this.noCombat && u.st.range < MELEE_RANGE && d <= r && u.atkT <= 0) { this.basicAttack(u, e); u.atkT = 1 / (u.atkRate * u.mult('meleeRateMul')); if (this.modeB) u.atkT *= bMeleeCdK(u); }
    else if (!noAct && !this.noCombat && u.def.rangedBasic && d <= r && u.atkT <= 0) { this.basicAttack(u, e); u.atkT = u.def.rangedBasic.interval; } // 궁수만: 논타겟 화살 기본 공격 // 근접 공격(무기) (meleeRateMul: 육망성의 저주 등): 근접 캐릭터만. 원거리 자동 발사는 없음
  }

  // ---------- 상태이상 ----------
  updateStatuses(u, dt) {
    for (const s of u.statuses) {
      const d = STATUS_DEFS[s.id]; if (!d) { s.t = 0; continue; }
      s.t -= dt;
      if (d.tick && d.onTick) { s.tickT -= dt; if (s.tickT <= 0) { s.tickT += d.tick; d.onTick(u, this, s); } }
      if (d.onUpdate) d.onUpdate(u, this, s, dt);
      if (d.particle && Math.random() < dt * 9) this.parts.push({ x: u.x + rand(-9, 9), y: u.y - rand(6, 34), vx: rand(-6, 6), vy: rand(-30, -14), life: 0.6, max: 0.6, color: d.particle, size: 2, glow: true });
      if (u.dead) break;
    }
    const gone = u.statuses.filter(s => s.t <= 0);
    if (gone.length) { u.statuses = u.statuses.filter(s => s.t > 0); gone.forEach(s => { const d = STATUS_DEFS[s.id]; d && d.onExpire && d.onExpire(u, this, s); }); }
  }
  applyStatus(tgt, id, dur, src, o = {}) {
    const d = STATUS_DEFS[id];
    if (!d || tgt.dead || this.over) return null;
    if (src && src !== tgt && !d.positive && (tgt.counter || tgt.evadeT > this.time)) { if (tgt.counter) this.counterTrigger(tgt, src); return null; }
    if (!o.fromList && !o.noResistScale && !d.noResistScale && !d.positive && src && src !== tgt) { const m = this.statusResistMod(tgt, id); if (m < 0) dur *= 1 - m / 2; } // 직접 부여도 저항 감소 반영
    let s = tgt.status(id);
    if (s) { if (d.stack !== 'ignore') { s.t = Math.max(s.t, dur); s.dur = Math.max(s.dur, dur); s.src = src; } return s; }
    s = { id, t: dur, dur, src, power: o.power, tickT: d.tick || 0 };
    tgt.statuses.push(s);
    d.onApply && d.onApply(tgt, this, s);
    if (id === 'stun') this.later(0, () => { if (!s.knock) this.say(tgt, 'stunned'); });
    if (o.quiet) return s; // quiet: 표시·소리·로그 없이 (샌즈 졸음·정지처럼 캐릭터가 따로 연출하는 상태)
    if (!d.positive) this.say(tgt, 'debuffed'); // 해로운 상태이상 (positive: true 면 제외)
    this.hooks.onStatus && this.hooks.onStatus(tgt, d.name, d.color);
    playSfx(id === 'stun' ? 'stun' : d.positive ? 'buff' : 'status', { element: id }); if (window.Sfx) Sfx.play('cstat', { id }); // 상태이상 효과음 (독·마비·석화, 캐릭터 공통)
    this.text(tgt.x, tgt.y - 84, d.name + '!', d.color, 11);
    this.shock(tgt.x, tgt.y - 18, 6, 30, d.color, 0.35, 3);
    return s;
  }
  // ---------- 얼음벽 / 크레바스 ----------
  segAt(side, u) { const c = side === 'top' || side === 'bottom' ? u.x : u.y; return this.iceSegs.find(s => s.side === side && c >= s.a0 && c < s.a1); }
  iceWallHit(u, sides) {
    const IW = this.stage.iceWalls;
    for (const side of sides) {
      const s = this.segAt(side, u); if (!s) continue;
      if (s.dead) { if (!this.over && !u.airborne) { this.fall(u, side); return true; } continue; }
      const vx = u.v ? u.v[0] : Math.cos(u.dir) * u.speed, vy = u.v ? u.v[1] : Math.sin(u.dir) * u.speed;
      const imp = side === 'left' ? -vx : side === 'right' ? vx : side === 'top' ? -vy : vy; // 벽 방향 속도 성분
      const dash = u.action && (u.action.type === 'dash' || u.action.type === 'chase');
      if ((imp >= IW.crackSpeed || dash) && this.time - s.hitT > IW.hitCd) {
        s.hitT = this.time; s.hp -= 1;
        const px = side === 'left' ? AR.x : side === 'right' ? AR.x + AR.w : u.x, py = side === 'top' ? AR.y : side === 'bottom' ? AR.y + AR.h : u.y;
        this.sparks(px, py, '#e0f6ff', 8, 140); this.shock(px, py, 3, 16, '#d8f2ff', 0.25, 2);
        if (s.hp <= 0) { s.dead = true; this.debrisIce(px, py); this.shake(2); this.hooks.onSystem && this.hooks.onSystem('얼음벽이 깨졌습니다! 크레바스 주의!'); }
      }
    }
    return false;
  }
  debrisIce(x, y) { for (let i = 0; i < 24; i++) { const a = rand(0, 6.28), sp = rand(40, 150); this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, g: 300, life: rand(0.4, 0.8), max: 0.8, color: ['#e8f8ff', '#bfe6f8', '#9fd0ea'][i % 3], size: rand(1.5, 3.5) }); } }
  fall(u, side) {
    if (this.freeze) return;
    this.say(u, 'fallCrevasse');
    u.dead = true; u.fallen = { t: 0, side, x: u.x, y: u.y }; u.action = null; u.statuses = [];
    this.hooks.onSystem && this.hooks.onSystem(u.def.name + ' 크레바스에 추락!');
    if (this.teamAlive(u.team)) { this.allyDown(u); this.hitstop(0.12); return; } // 팀원이 남아 있으면 계속
    this.over = true; this.winner = this.teamBest(1 - u.team); this.fallen = u;
    this.u.forEach(o => { if (o.team !== u.team && !o.dead && (o === this.winner || this.multi)) this.say(o, 'win'); });
    this.hitstop(0.2);
    playSfx('ko');
  }
  // ---------- 트램펄린 / 공중 ----------
  updateAir(u, dt) {
    if (u.dead) return;
    if (u.air) {
      if (!u.air.sfx) { u.air.sfx = 1; playSfx('jump'); }
      u.air.t += dt;
      if (u.air.fling) { const F = u.air.fling, k = easeInOut(clamp(u.air.t / u.air.dur, 0, 1)); u.x = F.x0 + (F.x1 - F.x0) * k; u.y = F.y0 + (F.y1 - F.y0) * k; }
      if (u.air.t >= u.air.dur) { const ride = u.air.ride || u.air.noLand; u.air = null; u.padCd = this.time; if (!ride) this.landShock(u); } // ride(블레이드 탑승): 착지 충격 없음
      return;
    }
    for (const p of this.stage.pads || []) {
      if (Math.hypot((u.x - p.cx) / p.r, (u.y - p.cy) / (p.r * 0.7)) <= 1 && this.time - (u.padCd ?? -9) > p.cd) {
        u.air = { t: 0, dur: p.air, h: p.height }; this.say(u, 'airborne'); (this.padT || (this.padT = new Map())).set(p, this.time);
        this.shock(p.cx, p.cy, 6, p.r + 10, '#ffe8a0', 0.35, 4);
        this.text(u.x, u.y - 50, '점프!', '#ffe8a0', 10);
      }
    }
  }
  landShock(u) { // 착지 충격파: 범위 내 상대를 넘어뜨리고 기절
    playSfx('land');
    const LS = this.stage.landShock || { r: 0 };
    this.stats.lands++;
    this.shock(u.x, u.y, 6, LS.r || 22, '#fff4d0', 0.45, 3);
    this.shock(u.x, u.y, 4, (LS.r || 22) * 0.6, '#ffffff', 0.3, 2);
    for (let i = 0; i < 6; i++) this.dust(u.x + rand(-1, 1) * (LS.r || 20) * 0.6, u.y + rand(-1, 1) * (LS.r || 20) * 0.35);
    if (!LS.r) return;
    this.shake(1.5);
    for (const e of this.foes(u)) {
      if (e.airborne || Math.hypot(e.x - u.x, (e.y - u.y) / 0.7) > LS.r) continue;
      this.stats.shockHits++;
      if (this.knockdown(u, e, LS.stun, LS.chance ?? 1)) this.stats.knocks++;
    }
  }
  airZ(u) { if (u.air && u.air.ride) return u.air.h * clamp(Math.min(u.air.t, u.air.dur - u.air.t) / 0.15, 0, 1); return u.air ? Math.sin(Math.PI * clamp(u.air.t / u.air.dur, 0, 1)) * u.air.h : 0; }
  // 명중 판정 (향후 명중/회피 스탯 확장용 훅)
  accuracy(src, o) { return src.st.acc || 0; }   // TODO: 명중 스탯
  evasion(tgt, o) { let v = tgt.st.eva || 0; for (const b of tgt.buffs) if (b.eva) v += b.eva; return v; } // 버프 eva (블레이드 은신 등)    // TODO: 회피 스탯
  hitCheck(src, tgt, o) {
    if (o.dot || o.reflected) return { hit: true };
    if (tgt.airborne) {
      if (o.airHit) return { hit: true }; // 공중 추격 공격 (고스트 온)
      if (o.delivery === 'melee') return { hit: false, label: '회피' }; // 공중: 근접은 항상 빗나감
      if (o.delivery === 'ranged') return { hit: true, sure: true, label: '명중' }; // 원거리는 항상 명중
    }
    const p = clamp(this.evasion(tgt, o) - this.accuracy(src, o), 0, 0.95); // 기본값 0 → 항상 명중
    return Math.random() < p ? { hit: false, label: '회피' } : { hit: true };
  }

  // ---------- 지형 ----------
  zoneAt(x, y) { for (const z of this.stage.terrain || []) if (shapeContains(z.shape, x, y)) return z; return null; }
  updateTerrain(u, dt) {
    if (u.dead) return;
    const prev = u.zone, z = this.zoneAt(u.x, u.y);
    u.zone = z;
    if (z && z !== prev && z.splash) { this.splash(u.x, u.y, z.splash); if (!this.over) this.say(u, 'water'); this.later(1.5, () => { if (!u.dead && !this.over && u.zone && u.zone.splash && !u.air) this.say(u, 'swimStart'); }); } // swimStart: 물 위 이동 (오리 등)
    if (!z && prev && prev.splash) this.splash(u.x, u.y, prev.splash, 0.5);
    if (z && z.splash && (u.moving || u.action)) { u.rippleT -= dt; if (u.rippleT <= 0) { u.rippleT = 0.16; this.fx.push({ type: 'ripple', x: u.x, y: u.y + 1, t: 0, dur: 0.7 }); } }
    if (this.over) return;
    if (z && z.oxygen && !waterImmune(u, z)) {
      const O = z.oxygen;
      if (u.o2 == null) u.o2 = O.max;
      u.o2Max = O.max; u.o2Regen = O.regen;
      u.o2 = Math.max(0, u.o2 - O.drain * dt);
      if (u.o2 <= 0) {
        u.o2T -= dt;
        if (u.o2T <= 0) {
          u.o2T = O.tick;
          this.damage(this.enemy(u), u, O.dmg, { dot: true, color: '#9fd8ff' });
          for (let i = 0; i < 3; i++) this.parts.push({ x: u.x + rand(-6, 6), y: u.y - rand(10, 30), vx: rand(-5, 5), vy: rand(-40, -20), life: 0.6, max: 0.6, color: '#d8f4ff', size: 2, glow: true });
        }
      }
    } else if (u.o2 != null) {
      u.o2 += u.o2Regen * dt; u.o2T = 0;
      if (u.o2 >= u.o2Max) u.o2 = null;
    }
  }
  splash(x, y, color, k = 1) {
    playSfx('splash');
    this.fx.push({ type: 'ripple', x, y, t: 0, dur: 0.6, big: true });
    for (let i = 0; i < 14 * k; i++) { const a = rand(Math.PI, Math.PI * 2), s = rand(40, 110); this.parts.push({ x, y: y - 2, vx: Math.cos(a) * s * 0.7, vy: Math.sin(a) * s, g: 360, life: rand(0.3, 0.55), max: 0.55, color, size: rand(1.5, 3) }); }
  }

  // ---------- 건물 ----------
  // 장애물 충돌음: 법선(n, 장애물→캐릭터) 방향으로 실제로 파고드는 속도가 있을 때만 (반사 전에 호출)
  wallImpact(u, nx, ny) {
    const a = u.action, dash = (a && ['dash', 'chase', 'charge', 'combo'].includes(a.type)) || !!u.push;
    const imp = -(Math.cos(u.dir) * nx + Math.sin(u.dir) * ny) * (u.speed || 0);
    if (dash || imp > 40) playSfx('wall');
  }
  blockAt(x, y, pad = 0) {
    for (const b of this.buildings) if (!b.dead && x >= b.x - pad && x <= b.x + b.w + pad && y >= b.y - pad && y <= b.y + b.h + pad) return b;
    // 스테이지 고체 장애물 (철망·해치 벽·전광판·정차 열차 벽 등): { stageSolid, hit(dmg, strong, x, y) } → 벽 충돌 규칙을 건물과 똑같이 적용
    for (const h of HK('solidAt')) { const o = h.solidAt(this, x, y, pad); if (o) return o; }
    return null;
  }
  resolveBuildings(u, spawn) {
    if (u.dead) return;
    for (let iter = 0; iter < 3; iter++) {
      let any = false;
      for (const b of this.buildings) {
        if (b.dead) continue;
        const cx = u.x, cy = u.y - 4, R = 11 + u.pad;
        const qx = clamp(cx, b.x, b.x + b.w), qy = clamp(cy, b.y, b.y + b.h);
        let dx = cx - qx, dy = cy - qy, d = Math.hypot(dx, dy);
        if (d >= R) continue;
        any = true;
        let nx, ny, pen;
        if (d > 0.001) { nx = dx / d; ny = dy / d; pen = R - d; }
        else { // 중심이 내부: 가장 가까운 면으로 밀어냄
          const opts = [[cx - b.x, -1, 0], [b.x + b.w - cx, 1, 0], [cy - b.y, 0, -1], [b.y + b.h - cy, 0, 1]].sort((a, c) => a[0] - c[0]);
          [pen, nx, ny] = [opts[0][0] + R, opts[0][1], opts[0][2]];
        }
        u.x += nx * pen; u.y += ny * pen;
        if (spawn) continue;
        this.wallImpact(u, nx, ny);
        const a = u.action;
        if (a && (a.type === 'dash' || a.type === 'chase')) { // 돌진: 강한 충돌
          this.hitBuilding(b, 90, true, u.x - nx * 10, u.y - 14, u, 'dash');
          if (!b.dead) { u.action = null; u.dir = fixAngle(Math.atan2(ny, nx) + rand(-0.5, 0.5)); u.bnc = (u.bnc || 0) + 1; u.wbnc = (u.wbnc || 0) + 1; }
        } else {
          let vx = Math.cos(u.dir), vy = Math.sin(u.dir);
          const dot = vx * nx + vy * ny;
          if (dot < 0) { vx -= 2 * dot * nx; vy -= 2 * dot * ny; u.dir = fixAngle(Math.atan2(vy, vx) + rand(-0.25, 0.25)); u.bnc = (u.bnc || 0) + 1; u.wbnc = (u.wbnc || 0) + 1; }
          if (this.time - u.bldT > 0.15) {
            u.bldT = this.time;
            this.hitBuilding(b, this.rules.bumpDmg + u.speed * this.rules.bumpSpeedK, false, u.x - nx * 11, u.y - 8, u, 'bump');
            this.ring(u.x - nx * 11, u.y - 4, 2, 10, 0.2, '#e0d8c8');
          }
        }
      }
      const p = this.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y;
      if (!any) break;
    }
  }
  hitBuilding(b, dmg, strong, x, y, src, kind) { // src/kind: 가해자·종류 ('dash'|'bump'|'melee'|'proj', 없으면 미상) — 육군보병 군장 판정용, 일반 건물은 무시
    if (!b || b.dead) return;
    if (b.stageSolid) { b.hit && b.hit(dmg, strong, x, y); return; } // 스테이지 장애물 (철망 칸 손상 등)
    if (b.solid) { b.hitT = 0.15; for (let i = 0; i < 3; i++) this.parts.push({ x: x ?? b.x + b.w / 2, y: y ?? b.y, vx: rand(-60, 60), vy: rand(-90, -30), g: 360, life: 0.4, max: 0.4, color: ['#8a7a68', '#b0a088'][i % 2], size: rand(1.5, 2.5) }); return; } // 파괴 불가 임시 지형
    b.hp -= dmg; b.hitT = 0.15;
    for (let i = 0; i < 4; i++) this.parts.push({ x: x ?? b.x + b.w / 2, y: y ?? b.y, vx: rand(-60, 60), vy: rand(-90, -30), g: 360, life: 0.45, max: 0.45, color: ['#a89878', '#c8b898', '#8a7a68'][i % 3], size: rand(1.5, 2.5) });
    if (strong && dmg >= this.rules.strongMin) b.hp = 0;
    if (b.hp <= 0) this.collapse(b);
  }
  areaBuildings(x, y, r, dmg, strong) {
    for (const b of this.buildings) {
      if (b.dead) continue;
      const qx = clamp(x, b.x, b.x + b.w), qy = clamp(y, b.y, b.y + b.h);
      if (Math.hypot(x - qx, y - qy) <= r) this.hitBuilding(b, dmg, strong, qx, qy - 10);
    }
  }
  collapse(b) {
    b.dead = true; b.hp = 0; b.collapseT = this.time;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    this.debris(cx, cy, 40);
    this.smoke(cx, cy - 8, '#a89c8c', 26);
    this.shock(cx, cy + 6, 6, Math.max(b.w, b.h), '#e0d4c0', 0.5, 5);
    this.shake(2);
    this.hooks.onSystem && this.hooks.onSystem('건물이 무너졌습니다!');
  }

  elemMult(tgt, o) {
    if (o.dot || o.reflected) return 1;
    const r = tgt.def.resist || {};
    let m = 1;
    if (tgt.zone && !waterImmune(tgt, tgt.zone) && tgt.zone.resist && o.element && tgt.zone.resist[o.element] != null) m *= tgt.zone.resist[o.element]; // 지형 보정
    if (o.element && r[o.element] != null) m *= r[o.element];
    if (o.delivery && r[o.delivery] != null) m *= r[o.delivery];
    for (const b of tgt.buffs) if (b.resist && o.element && b.resist[o.element] != null) m *= b.resist[o.element];
    if (o.element2) { const e2 = o.element2; // 이중 속성: 두 번째 속성 저항도 곱함 (예: 헬 파이어 = 어둠+화염)
      if (r[e2] != null) m *= r[e2];
      if (tgt.zone && !waterImmune(tgt, tgt.zone) && tgt.zone.resist && tgt.zone.resist[e2] != null) m *= tgt.zone.resist[e2];
      for (const b of tgt.buffs) if (b.resist && b.resist[e2] != null) m *= b.resist[e2]; }
    return m;
  }
  // 상태이상 저항: 캐릭터 statusResist(all + 개별) + 버프 statusResist 합산 (최대 0.9)
  statusResist(u, id) {
    const sr = u.def.statusResist || {};
    let r = (sr.all || 0) + (sr[id] || 0);
    for (const b of u.buffs) if (b.statusResist) r += typeof b.statusResist === 'number' ? b.statusResist : (b.statusResist.all || 0) + (b.statusResist[id] || 0);
    r += this.statusResistMod(u, id);
    return clamp(r, -0.6, 0.9); // 음수 = 저항 감소 디버프 (갈포드): 확률·지속시간 증가
  }
  // 상태이상 저항 보정 (statusResistMod: 음수 = 저항 감소). 대상 상태 자신은 제외
  statusResistMod(u, id) { let m = 0; for (const s of u.statuses) { const d = STATUS_DEFS[s.id]; if (d && d.statusResistMod && s.id !== id && !(d.statusResistExclude && d.statusResistExclude.includes(id))) m += d.statusResistMod; } return m; }
  // applies: [{ status, duration, chance=1, power }]  → 저항: 확률 x(1-r), 지속시간 x(1-r/2)
  applyList(src, tgt, list) {
    if (!list || tgt.dead) return;
    for (const a of list) {
      const r = this.statusResist(tgt, a.status), roll = Math.random(), base = a.chance ?? 1;
      if (roll < base * (1 - r)) this.applyStatus(tgt, a.status, a.duration * (1 - r / 2), src, { ...a, fromList: true });
      else if (roll < base && STATUS_DEFS[a.status]) this.text(tgt.x, tgt.y - 84, STATUS_DEFS[a.status].name + ' 저항', '#a8b0c4', 9);
    }
  }

  bounceWalls(u) {
    for (const h of HK('noClamp')) if (h.noClamp(this, u)) return;
    const P = this.play || AR, pd = u.pad, L = P.x + 14 + pd, R = P.x + P.w - 14 - pd, T = P.y + 26 + pd, B = P.y + P.h - 8 - pd * 0.5;
    let vx = Math.cos(u.dir), vy = Math.sin(u.dir), hit = false;
    const sides = [];
    if (u.x < L) { sides.push('left'); }
    if (u.x > R) { sides.push('right'); }
    if (u.y < T) { sides.push('top'); }
    if (u.y > B) { sides.push('bottom'); }
    if (this.iceSegs.length && sides.length && this.iceWallHit(u, sides)) return; // 크레바스 추락
    if (u.x < L) { u.x = L; vx = Math.abs(vx); hit = true; if (u.v) u.v[0] = Math.abs(u.v[0]); }
    if (u.x > R) { u.x = R; vx = -Math.abs(vx); hit = true; if (u.v) u.v[0] = -Math.abs(u.v[0]); }
    if (u.y < T) { u.y = T; vy = Math.abs(vy); hit = true; if (u.v) u.v[1] = Math.abs(u.v[1]); }
    if (u.y > B) { u.y = B; vy = -Math.abs(vy); hit = true; if (u.v) u.v[1] = -Math.abs(u.v[1]); }
    if (hit) {
      // 순수 반사: 법선 기준 반사각 + ±0.25rad 무작위 흔들림 (상대 방향 보정 없음 — 전투·탈출맵 공통)
      const ang = Math.atan2(vy, vx) + rand(-0.25, 0.25);
      u.dir = fixAngle(ang); u.bnc = (u.bnc || 0) + 1; u.wbnc = (u.wbnc || 0) + 1; if (!u.sq || this.visualTime - u.sq.t > 0.24) u.sq = { t: this.visualTime, h: u.x <= L || u.x >= R, k: 0.3 }; if (P === AR) { const W = this._wallHits || (this._wallHits = []); for (const sd of sides) W.push({ side: sd, x: u.x, y: u.y - 12, t: this.visualTime }); if (W.length > 10) W.splice(0, W.length - 10); } /* 벽 반응 (화면 전용) */ /* 튕김 찌그러짐 (화면 전용, 벽에 계속 붙어 있으면 다시 걸지 않음) */ this.dust(u.x, u.y); this.ring(u.x, u.y, 2, 9, 0.18, '#cfd8c8'); playSfx('wall'); } // wbnc: 벽·장애물·건물에 튕긴 횟수 (농구장 덩크 판정용, 그 밖엔 안 씀)
  }

  collide(a, b) {
    if (a.airborne || b.airborne) return; // 공중이면 지상 충돌 없음
    if (a.spirit || b.spirit) return; // 혼령: 통과
    const isRush = u => u.action && (u.action.type === 'dash' || u.action.type === 'charge');
    if (a.dead || b.dead || isRush(a) || isRush(b)) return;
    const d = dist(a, b), R = 15 * (a.size + b.size), ally = a.team === b.team; // 아군끼리: 튕기기만 (충돌 공격/연계 없음)
    if (d >= R || d < 0.01) return;
    const nx = (b.x - a.x) / d, ny = (b.y - a.y) / d;
    const push = (R - d) / 2 + 0.5;
    a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
    // 동일 질량 탄성 충돌: 법선 방향 속도 성분 교환
    const va = [Math.cos(a.dir) * a.speed, Math.sin(a.dir) * a.speed], vb = [Math.cos(b.dir) * b.speed, Math.sin(b.dir) * b.speed];
    const pa = va[0] * nx + va[1] * ny, pb = vb[0] * nx + vb[1] * ny;
    const impact = Math.abs(pa - pb);
    if (pa - pb > 0) {
      va[0] += (pb - pa) * nx; va[1] += (pb - pa) * ny; vb[0] += (pa - pb) * nx; vb[1] += (pa - pb) * ny;
    }
    // 서로 멀어지도록 보정
    if (va[0] * nx + va[1] * ny > -5) { va[0] -= nx * 20; va[1] -= ny * 20; }
    if (vb[0] * nx + vb[1] * ny < 5) { vb[0] += nx * 20; vb[1] += ny * 20; }
    a.dir = fixAngle(Math.atan2(va[1], va[0]) + rand(-0.2, 0.2));
    if (a.v) a.v = [va[0], va[1]]; if (b.v) b.v = [vb[0], vb[1]]; // 빙판: 충돌은 즉시 반영
    b.dir = fixAngle(Math.atan2(vb[1], vb[0]) + rand(-0.2, 0.2));
    { const sq = { t: this.visualTime, h: Math.abs(nx) > Math.abs(ny), k: Math.min(0.36, 0.18 + impact / 2000) }; for (const u of [a, b]) if (!u.sq || this.visualTime - u.sq.t > 0.24) u.sq = sq; } // 충돌 찌그러짐 (화면 전용, 충돌 방향으로 눌림)
    a.bnc = (a.bnc || 0) + 1; b.bnc = (b.bnc || 0) + 1; // 충돌 반사 표시 (직접 플레이 반전 유지 판정용, 그 밖엔 안 씀)
    a.kx -= nx * 5; a.ky -= ny * 5; b.kx += nx * 5; b.ky += ny * 5;
    for (const u of [a, b]) { const kk = Math.hypot(u.kx, u.ky); if (kk > 10) { u.kx *= 10 / kk; u.ky *= 10 / kk; } } // 연속 충돌 시 시각 반동 누적 상한
    a.boost = Math.max(a.boost, 0.45); b.boost = Math.max(b.boost, 0.45); // 충돌 직후 가속
    if (!ally) for (const [u, s] of [[a, -1], [b, 1]]) if ((u.st.range || 0) >= MELEE_RANGE && !u.airborne) { // 원거리 공통: 혼자 더 멀리 밀려남
      const ax = nx * s, ay = ny * s, cur = u.dir, away = Math.atan2(ay, ax);
      u.dir = fixAngle(cur + Math.atan2(Math.sin(away - cur), Math.cos(away - cur)) * RANGED_PUSH.aim);
      u.x += ax * push * (RANGED_PUSH.sep - 1); u.y += ay * push * (RANGED_PUSH.sep - 1);
      u.boost = Math.max(u.boost, RANGED_PUSH.boost); u.kx += ax * 4; u.ky += ay * 4;
      if (u.v) { const sp = Math.hypot(u.v[0], u.v[1]) * RANGED_PUSH.sep; u.v = [Math.cos(u.dir) * sp, Math.sin(u.dir) * sp]; }
    }
    if (impact > 420) this.shake(1.5);
    for (const u of [a, b]) { const p = this.clampPos(u.x, u.y, u.pad, u); u.x = p.x; u.y = p.y; }
    // 기본 공격 = 충돌 피해: 모든 캐릭터, 상대와 부딪히면 각자 쿨타임(1/atkRate)마다 (아군 제외)
    for (const [u, e] of ally ? [] : [[a, b], [b, a]]) this.bumpAttack(u, e);
    if (!ally) for (const u of [a, b]) if (u.ghostChain) window.ghostBump(u, this); // 고스트 온 연계
    if (this.time - this.lastBump > 0.25) {
      this.lastBump = this.time;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 16;
      this.ring(mx, my + 14, 4, 20, 0.25, '#f4ecd8');
      this.burst(mx, my, '#fff3c8', 8);
      playSfx(impact > 420 && !ally ? 'bumpHard' : 'bump');
    }
  }

  dust(x, y) { for (let i = 0; i < 3; i++) this.parts.push({ x: x + rand(-4, 4), y: y + rand(-2, 2), vx: rand(-15, 15), vy: rand(-15, -5), life: 0.35, max: 0.35, color: '#9aa597', size: 2 }); }

  updateAction(u, e, dt) {
    const a = u.action;
    u.moving = false;
    const px = u.x, py = u.y;
    this.actionStep(u, e, dt, a);
    if (a.trail && (px !== u.x || py !== u.y)) {
      if (a.type === 'charge' && u.def.hammer) {
        a.afterT = (a.afterT || 0) - dt;
        if (a.afterT <= 0) {
          a.afterT = 0.045;
          this.fx.push({ type: 'after', x: px, y: py, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.2, a: 0.32 });
        }
      }
      this.fx.push({ type: 'streak', x1: px, y1: py - 18, x2: u.x, y2: u.y - 18, color: a.trail, w: 12, t: 0, dur: 0.3 });
      if (Math.random() < 0.6) this.parts.push({ x: u.x, y: u.y - 18 + rand(-8, 8), vx: rand(-20, 20), vy: rand(-20, 20), life: 0.4, max: 0.4, color: a.trail, size: 2.5, glow: true });
    }
  }
  actionStep(u, e, dt, a) {
    if (a.step) { a.step(dt); return; } // 커스텀 액션 (캐릭터 파일 정의)
    if (a.type === 'wind') {
      a.t -= dt;
      if (a.t <= 0) { u.action = null; a.next && a.next(); }
    } else if (a.type === 'chase') {
      a.t += dt;
      if (a.e && !a.e.dead) e = a.e; // 시전 시 대상 고정 (다인 팀)
      const d = dist(u, e), st = Math.min(d, a.spd * dt);
      const ang = Math.atan2(e.y - u.y, e.x - u.x);
      u.x += Math.cos(ang) * st; u.y += Math.sin(ang) * st;
      if (Math.random() < 0.7) this.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.25 });
      if (d < (a.reach || 28) || a.t >= a.dur) { // a.reach: 큰 캐릭터용 접촉 거리 (기본 28)
        u.action = null; u.dir = fixAngle(ang + Math.PI + rand(-0.7, 0.7));
        if (d < (a.reach || 28) + 6 && !e.dead) a.onTouch && a.onTouch();
      }
    } else if (a.type === 'combo') { // 2연타: 후퇴 → 재접근 → 2타
      a.t += dt; const C = a.C, canMove = !u.blocked('blocksMove');
      if (a.phase === 0) {
        if (canMove) { const p = this.clampPos(u.x + Math.cos(a.ang) * C.retreatSpd * dt, u.y + Math.sin(a.ang) * C.retreatSpd * dt, u.pad); u.x = p.x; u.y = p.y; }
        if (a.t >= C.retreat) a.phase = 1;
      } else {
        const d = dist(u, e);
        if (canMove && d > 24) { const st = Math.min(d - 24, C.approachSpd * dt); u.x += (e.x - u.x) / d * st; u.y += (e.y - u.y) / d * st; }
        if (d <= u.reach && !e.dead) {
          u.swing = 0.2; u.action = null; u.dir = fixAngle(a.ang + rand(-0.8, 0.8));
          const bd = this.damage(u, e, u.st.atk * (C.mult2 || 1), a.atk);
          if (bd > 0) this.resEvent(u, 'basicHit');
          this.slashFx(e.x - u.facing * 4, e.y - 18, u.facing, '#ffd8a0', 1);
          this.stats.combo2 = (this.stats.combo2 || 0) + 1;
        }
      }
      if (u.action === a && a.t >= C.maxT) { u.action = null; u.dir = fixAngle(a.ang + rand(-0.8, 0.8)); }
    } else if (a.type === 'charge') {
      this.chargeStep(u, e, dt, a);
    } else if (a.type === 'dash') {
      a.t += dt;
      const p = Math.min(1, a.t / a.dur), k = easeOut(p);
      u.x = a.sx + (a.tx - a.sx) * k; u.y = a.sy + (a.ty - a.sy) * k;
      u.facing = a.tx >= a.sx ? 1 : -1;
      if (Math.random() < 0.7) this.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.25 });
      if (!a.touched && !e.dead && dist(u, e) < 28) { a.touched = true; a.onTouch && a.onTouch(); }
      if (p >= 1) { u.action = null; u.dir = fixAngle(Math.atan2(a.ty - a.sy, a.tx - a.sx) + Math.PI + rand(-0.6, 0.6)); if (!a.touched && dist(u, e) < 34) a.onTouch && a.onTouch(); }
    }
  }

  // ---------- 라인하르트: 돌진 ----------
  // o: 추가 옵션 { trail, tgt(미리 붙잡은 대상), pin, maxT, onImpact(e, w) } — 브로리 암반이 재사용
  charge(u, ang, spd, slot, o = {}) { u.action = { type: 'charge', ang, spd, t: 0, slot, pin: false, trail: '#ffc88a', ...o }; u.dir = ang; if (o.tgt && o.pin) this.pinUnit(u, o.tgt, u.action, true); }
  pinUnit(u, e, a, quiet) { // 돌진 접촉 → 제압 (붙잡은 대상은 a.tgt 로 고정)
    a.pin = true; a.tgt = e; e.action = null; this.say(u, 'pinned'); this.say(e, 'pinnedBySomeone');
    e.statuses = e.statuses.filter(s => s.id !== 'pin');
    this.applyStatus(e, 'pin', 3, u); // 안전장치 3초 (벽 충돌 시 해제)
    if (!quiet) { this.shock(e.x, e.y - 18, 6, 34, '#ffc88a', 0.3, 4); this.hitstop(0.06); }
  }
  chargeStep(u, e, dt, a) {
    a.t += dt;
    const cx = Math.cos(a.ang), cy = Math.sin(a.ang), st = a.spd * dt;
    if (!a.pin && !a.missed) for (const f of this.foes(u)) { // 경로상의 상대 (다인 팀이면 먼저 닿은 쪽)
      if (dist(u, f) >= 15 * (u.size + f.size) + 6) continue;
      if (f.counter || f.evadeT > this.time) { a.missed = true; if (f.counter) this.counterTrigger(f, u); break; }
      if (f.airborne || f.fallen) continue;
      this.pinUnit(u, f, a); break;
    }
    if (a.pin && (!a.tgt || a.tgt.dead)) a.pin = false;
    e = a.tgt || e;
    const R = 15 * (u.size + e.size);
    const lead = a.pin ? R - 2 : 0;
    const nx = u.x + cx * st, ny = u.y + cy * st, fx = nx + cx * lead, fy = ny + cy * lead;
    const cu = this.clampPos(nx, ny, u.pad), cf = this.clampPos(fx, fy, a.pin ? e.pad : u.pad);
    let wall = null;
    if (Math.abs(cf.x - fx) > 0.01 || Math.abs(cf.y - fy) > 0.01) wall = { x: cf.x + cx * 10, y: cf.y + cy * 10 };
    else if (Math.abs(cu.x - nx) > 0.01 || Math.abs(cu.y - ny) > 0.01) wall = { x: cu.x + cx * 10, y: cu.y + cy * 10 };
    const bl = this.blockAt(fx, fy - 4, 9 + (a.pin ? e.pad : u.pad));
    if (bl) wall = { x: fx, y: fy - 4, bl };
    if (!wall && this.balls.length) this.pushBalls(fx, fy, 22, 240 * dt * 8); // 공을 밀어냄
    if (wall) return this.chargeImpact(u, a.pin ? e : null, a, wall, a.pin ? cf : cu);
    u.x = nx; u.y = ny;
    if (a.pin && !e.dead) { e.x = fx; e.y = fy; e.kx = e.ky = 0; e.facing = -Math.sign(cx) || e.facing; }
    if (Math.random() < 0.5) this.dust(u.x, u.y);
    if (a.t > (a.maxT || 2.5)) { u.action = null; if (a.pin) this.releasePin(e); }
  }
  // 상태 해제(정화·부스터·변신 등): pred(s) 가 참인 상태를 지우고 남은 순서는 그대로, 지운 상태의 종료 처리(onExpire)를 실행 (시간 만료와 같게). 지운 목록 반환
  removeStatuses(u, pred) {
    let gone = null; const keep = [];
    for (const s of u.statuses) { if (pred(s)) (gone || (gone = [])).push(s); else keep.push(s); }
    if (!gone) return []; u.statuses = keep;
    for (const s of gone) { const d = STATUS_DEFS[s.id]; d && d.onExpire && d.onExpire(u, this, s); }
    return gone;
  }
  releasePin(e) { e.statuses = e.statuses.filter(s => s.id !== 'pin'); }
  chargeImpact(u, e, a, w, front) {
    charSfx(u, 'chargeImpact'); // 돌진 충돌 (라인하르트 돌진쾅)
    u.action = null; u.dir = fixAngle(a.ang + Math.PI + rand(-0.6, 0.6));
    // 얼음벽: 균열 / 크레바스
    if (this.iceSegs.length && !w.bl) {
      const P = this.play || AR, fu = a.pin ? e : u, pd = fu.pad, L = P.x + 14 + pd, Rr = P.x + P.w - 14 - pd, T = P.y + 26 + pd, B = P.y + P.h - 8 - pd * 0.5;
      const side = front.x <= L + 0.5 ? 'left' : front.x >= Rr - 0.5 ? 'right' : front.y <= T + 0.5 ? 'top' : front.y >= B - 0.5 ? 'bottom' : null;
      const seg = side && this.segAt(side, front);
      if (seg && seg.dead) { if (a.pin) this.releasePin(e); this.fall(fu, side); return; }
      if (seg) { seg.hp -= a.pin ? 2 : 1; seg.hitT = this.time; this.sparks(w.x, w.y, '#e0f6ff', 12, 160); if (seg.hp <= 0) { seg.dead = true; this.debrisIce(w.x, w.y); this.hooks.onSystem && this.hooks.onSystem('얼음벽이 깨졌습니다! 크레바스 주의!'); } }
    }
    if (w.bl) this.hitBuilding(w.bl, a.pin ? 200 : 90, true, w.x, w.y, u, 'dash');
    if (a.pin && !e.dead) {
      this.releasePin(e);
      this.stats.pinImpacts = (this.stats.pinImpacts || 0) + 1; this.later(0.25, () => this.say(u, 'wallSlam'));
      this.damage(u, e, u.st.atk * ((a.slot && a.slot.mult) || 3.6), { big: true, ...hit(a.slot), color: '#ffd08a', noCrit: true }); /* 돌진 벽 충돌: 치명타 없음 (라인하르트 돌진·브로리 암반) */
      e.kx -= Math.cos(a.ang) * 6; e.ky -= Math.sin(a.ang) * 6;
      this.shock(w.x, w.y - 10, 8, 70, '#ffe0b0', 0.55, 7);
      this.shock(w.x, w.y - 10, 4, 40, '#ffffff', 0.35, 4);
      this.glow(w.x, w.y - 14, 60, '#ffb36b', 0.45);
      this.debris(w.x, w.y, 34); this.sparks(w.x, w.y - 14, '#fff0c8', 30, 280);
      this.impact(w.x, w.y - 18, a.ang, '#ffd08a', 2, 'blunt');
      // 벽에서 퍼져나오는 먼지와 방향성 파편. 시각 효과만 추가한다.
      this.sparks(w.x, w.y - 12, '#ffe5af', 14, 240, a.ang + Math.PI);
      this.visualFx.push({ type: 'wallDust', x: w.x, y: w.y, ang: a.ang, t: 0, dur: 0.65, color: '#b4a58d' });
      this.hitstop(0.18); this.shake(3.5); this.zoomAt(w.x, w.y, 0.06);
      if (a.onImpact) a.onImpact(e, w);
    } else {
      this.stats.wallStops = (this.stats.wallStops || 0) + 1;
      this.dust(u.x, u.y); this.dust(u.x, u.y); this.ring(w.x, w.y, 3, 18, 0.25, '#f0e8d8'); this.shake(1);
      this.text(u.x, u.y - 64, '휘청', '#d8d0c0', 9); this.say(u, 'chargeMiss');
      u.action = { type: 'wind', t: 0.45 }; // 작은 경직
    }
  }
  // ---------- 범용 자원 (게이지/표식) ----------
  updateOni(u, dt) { // 오니화: 게이지 가득 → 변신, 서서히 감소, 0이면 복귀
    const O = u.def.oni, R = u.def.resources[O.res], v = u.res[O.res] || 0;
    if (!u.oni && v >= R.max) {
      u.oni = true; this.hooks.onSystem && this.hooks.onSystem(u.def.name + ' 오니화!'); this.say(u, 'oniAwaken'); charSfx(u, 'oni');
      this.shock(u.x, u.y, 6, 60, '#ff4a5a', 0.5, 5); this.glow(u.x, u.y - 22, 50, '#ff4a5a', 0.6); this.embers(u.x, u.y, '#ff6a7a', 16); this.hitstop(0.08);
    } else if (u.oni) {
      u.res[O.res] = Math.max(0, v - O.drain * dt);
      if (Math.random() < dt * 8) this.parts.push({ x: u.x + rand(-10, 10), y: u.y - rand(10, 40), vx: rand(-10, 10), vy: rand(-50, -20), life: 0.6, max: 0.6, color: '#ff5a6a', size: 2, glow: true });
      if (u.res[O.res] <= 0) { u.oni = false; this.hooks.onSystem && this.hooks.onSystem(u.def.name + ' 오니화 해제'); this.say(u, 'oniEnd'); this.smoke(u.x, u.y - 18, '#ff8a96', 8); }
    }
  }
  // 이로운 효과 해제: 버프(nodispel 제외), 방벽, 혼령, 반격 자세, 이로운 상태(positive, nodispel 제외 — 종료 처리 포함). 해제된 이름 목록 반환
  dispel(src, tgt) {
    const out = [], NAMES = { shield: '철벽 방패', invis: '은신', rage: '광폭화', garrote: '교살 자세' };
    const keep = tgt.buffs.filter(b => b.nodispel); for (const b of tgt.buffs) if (!b.nodispel) out.push(NAMES[b.type] || b.name || b.type); tgt.buffs = keep;
    if (tgt.barrier) { this.burst(tgt.x, tgt.y - 20, '#bfe3ff', 12); tgt.barrier = null; out.push('방벽'); }
    if (tgt.spirit) { tgt.spirit = null; this.smoke(tgt.x, tgt.y - 18, '#c8d4ff', 6); out.push('혼령'); }
    if (tgt.counter) { tgt.counter = null; out.push('반격 자세'); }
    for (const s of this.removeStatuses(tgt, s => { const d = STATUS_DEFS[s.id]; return !!(d && d.positive && !d.nodispel); })) out.push(STATUS_DEFS[s.id].name);
    if (out.length) this.stats.dispels = (this.stats.dispels || 0) + 1;
    return [...new Set(out)];
  }
  gainRes(u, id, amt) {
    const R = u.def.resources && u.def.resources[id]; if (!R) return;
    if (u.oni && u.def.oni && u.def.oni.res === id && amt !== 'max' && amt > 0) return; // 오니화 중 충전 불가
    const before = u.res[id] || 0;
    u.res[id] = clamp(amt === 'max' ? R.max : before + amt, 0, R.max);
    if (before < R.max && u.res[id] >= R.max) this.later(0.3, () => !u.dead && !this.over && this.say(u, id + 'Full')); // 대사: 자원 가득 (예: emberFull)
    if (R.display === 'pips' && u.res[id] > before) this.text(u.x, u.y - 70 - u.pad * 2, R.name + ' ' + u.res[id], R.color, 9);
  }
  resEvent(u, evt) { const D = u.def.resources; if (!D) return; for (const k in D) { const g = D[k].gain && D[k].gain[evt]; if (g != null) this.gainRes(u, k, g); } }
  canPay(u, slot) {
    for (const k in (slot.cost || {})) if ((u.res[k] || 0) < slot.cost[k]) return false;
    for (const k in (slot.requires || {})) if ((u.res[k] || 0) < slot.requires[k]) return false;
    return true;
  }
  pay(u, slot) {
    for (const k in (slot.cost || {})) u.res[k] -= slot.cost[k];
    for (const k of (slot.consumeAll || [])) u.res[k] = 0;
  }
  // ---------- 이블린: 와이어 / 반격 ----------
  pull(tgt, src, dur) { if (tgt.dead || tgt.airborne) return; tgt.action = null; tgt.pull = { t: dur, src }; }
  wireFx(u, tgt, dur, n = 1) { this.fx.push({ type: 'wire', u, tgt, n, t: 0, dur }); }
  garroteFx(tgt, dur, big) { this.fx.push({ type: 'garrote', tgt, big, t: 0, dur }); for (let i = 0; i < (big ? 14 : 8); i++) this.spark(tgt.x + rand(-12, 12), tgt.y - rand(6, 30), '#ffb36b', -40); }
  threatTo(u) { // 반격 AI: 다가오는 공격 감지
    for (const p of this.proj) {
      if (p.src === u) continue;
      const dx = u.x - p.x, dy = u.y - 18 - p.y, d = Math.hypot(dx, dy);
      if (d < 110 && (p.vx * dx + p.vy * dy) > 0) return true;
    }
    const e = this.enemy(u), a = e.action, d = dist(u, e);
    if (a && (a.type === 'dash' || a.type === 'chase' || a.type === 'charge') && d < 200) return true;
    if (a && a.type === 'wind' && d < 150) return true;
    for (const t of this.tele) if (Math.hypot((t.x ?? t.x2 ?? 0) - u.x, (t.y ?? t.y2 ?? 0) - u.y) < 80) return true;
    return false;
  }
  startCounter(u, w) {
    u.counter = { t: w, max: w };
    this.shock(u.x, u.y - 16, 4, 26, '#ffd8a0', 0.3, 2);
  }
  counterTrigger(u, src) {
    u.counter = null; u.evadeT = this.time + 0.35;
    this.stats.counters = (this.stats.counters || 0) + 1;
    this.resEvent(u, 'counterSuccess'); this.say(u, 'counterSuccess'); // 대사: 반격 성공
    const e = src || this.enemy(u), a = Math.atan2(u.y - e.y, u.x - e.x) + (Math.random() < 0.5 ? 1.3 : -1.3);
    this.fx.push({ type: 'after', x: u.x, y: u.y, def: u.fdef, back: !!u.lookUp, facing: u.facing, t: 0, dur: 0.35, a: 0.5 });
    const p = this.clampPos(u.x + Math.cos(a) * 26, u.y + Math.sin(a) * 26, u.pad); u.x = p.x; u.y = p.y;
    this.text(u.x, u.y - 52, '회피', '#ffe0a0', 12);
    this.ring(u.x, u.y - 16, 4, 30, 0.3, '#ffd08a'); this.glow(u.x, u.y - 18, 34, '#ff9a4a', 0.35);
    this.wireFx(u, e, 0.3);
  }
  // ---------- 넘어짐 기절 (트램펄린 충격파 / 대지 분쇄 공용) ----------
  knockdown(src, e, dur, chance = 1) {
    const r = this.statusResist(e, 'stun');
    if (Math.random() < chance * (1 - r)) {
      const s = this.applyStatus(e, 'stun', dur * (1 - r / 2), src);
      if (s) { s.knock = true; e.knockSide = e.x < src.x ? -1 : 1; this.dust(e.x, e.y); this.say(e, 'knockedDown'); return true; }
    } else this.text(e.x, e.y - 84, '기절 저항', '#a8b0c4', 9);
    return false;
  }
  crackLine(x, y, ang, len) {
    const pts = [[x, y]]; let px = x, py = y;
    for (let i = 1; i <= 10; i++) { const r = len * i / 10, j = rand(-6, 6); pts.push([x + Math.cos(ang) * r - Math.sin(ang) * j, y + Math.sin(ang) * r * 0.85 + Math.cos(ang) * j]); }
    this.fx.push({ type: 'crack', pts, t: 0, dur: 1.6 });
    this.stats.shatters = (this.stats.shatters || 0) + 1;
  }
  // ---------- 라인하르트: 방벽 ----------
  barrierGeom(u) { const B = u.barrier, c = Math.cos(B.ang), s = Math.sin(B.ang); return { cx: u.x + c * 26, cy: u.y - 18 + s * 22, nx: c, ny: s, tx: -s, ty: c, hw: 30 }; }
  updateBarrier(u, dt) {
    const B = u.barrier, e = this.enemy(u);
    B.t -= dt; B.hitT = Math.max(0, B.hitT - dt);
    if (!u.dead && !e.dead) { const ta = Math.atan2(e.y - u.y, e.x - u.x), df = Math.atan2(Math.sin(ta - B.ang), Math.cos(ta - B.ang)); B.ang += clamp(df, -6 * dt, 6 * dt); }
    if (B.t <= 0 || u.dead) { const g = this.barrierGeom(u); this.ring(g.cx, g.cy + 18, 4, 26, 0.3, '#bfe3ff'); u.barrier = null; }
  }
  barrierHit(u, amt, x, y) {
    const B = u.barrier; if (!B) return;
    B.hp -= amt; B.hitT = 0.15; if (B.hp > 0) this.say(u, 'barrierHit'); this.stats.blocked = (this.stats.blocked || 0) + amt;
    this.text(x, y - 8, String(Math.round(amt)), '#9fd8ff', 9);
    this.burst(x, y, '#cfeaff', 5); this.ring(x, y, 2, 12, 0.2, '#bfe3ff');
    if (B.hp <= 0) {
      const g = this.barrierGeom(u);
      for (let i = 0; i < 26; i++) { const k = rand(-1, 1); this.parts.push({ x: g.cx + g.tx * g.hw * k, y: g.cy - rand(-8, 24), vx: g.nx * rand(20, 90) + rand(-40, 40), vy: rand(-90, -20), g: 300, life: rand(0.4, 0.8), max: 0.8, color: ['#cfeaff', '#8fc8ff', '#ffffff'][i % 3], size: rand(2, 3.5), glow: i % 3 === 0 }); }
      this.shock(g.cx, g.cy + 10, 6, 40, '#bfe3ff', 0.4, 4); this.shake(1.5);
      this.hooks.onSystem && this.hooks.onSystem('방벽이 파괴되었습니다!'); this.say(u, 'barrierBroken');
      u.barrier = null;
    }
  }
  // 투사체가 방벽을 통과하는지 (앞면으로 들어오는 경우만)
  barrierBlocks(u, p) {
    if (!u.barrier || u.dead) return false;
    const g = this.barrierGeom(u), rx = p.x - g.cx, ry = p.y - g.cy, dn = rx * g.nx + ry * g.ny, dtn = rx * g.tx + ry * g.ty;
    return Math.abs(dtn) < g.hw && dn < 5 && dn > -12 && (p.vx * g.nx + p.vy * g.ny) < 0;
  }
  // 기본 공격(충돌): ATK x BUMP_K. 기본 공격 속성/상태이상 유지. 무기 공격과 독립된 쿨타임(bumpT)
  fixedDamage(src, tgt, amount, o) {
    const dmg = Math.max(0, Math.round(Number.isFinite(amount) ? amount : 0)); if (!dmg) return 0;
    tgt.hp -= dmg; tgt.flash = 0.12; if (tgt.mCharge) tgt.mCharge = 0;
    if (src !== tgt) { this.resEvent(src, 'dealt'); this.resEvent(tgt, 'damaged'); }
    this.text(tgt.x + rand(-6, 6), tgt.y - 40, String(dmg), o.color || '#ffd060', 17);
    this.text(tgt.x, tgt.y - 60, '고정 피해!', '#ffe08a', 9);
    const a = Math.atan2(tgt.y - src.y, tgt.x - src.x); tgt.kx += Math.cos(a) * 7; tgt.ky += Math.sin(a) * 7;
    this.impact(tgt.x, tgt.y - 20 - this.airZ(tgt), a, '#ffb040', 2, o.element);
    if (tgt.hp <= 0) this.kill(tgt, src);
    if (src !== tgt && !this.over) this.emit('damaged', src, tgt, dmg, o);
    return dmg;
  }
  // B타입: 피격 반전. 공격이 온 쪽으로 다가가던 중일 때만 진행 방향을 반대로 (영구, 다음 튕김/피격까지)
  bFlip(src, tgt, o) {
    if (o.dot || o.reflected || o.selfHit || o.fixed || o.noFlip || src === tgt || tgt.dead) return; // noFlip: 오쿠야스 더 핸드 피격(공유 체력) 등
    if (tgt.action || tgt.stun || tgt.blocked('blocksMove') || tgt.push || tgt.pull || tgt.airborne || tgt.climb || tgt.fallen || tgt.air) return; // 돌진/행동 중·CC·공중은 제외
    const P = this.curProj;
    let sx, sy;
    if (P && P.src === src && (P.vx || P.vy)) { sx = -P.vx; sy = -P.vy; } else { sx = src.x - tgt.x; sy = src.y - tgt.y; }
    const L = Math.hypot(sx, sy); if (!(L > 1e-6)) return;
    if ((Math.cos(tgt.dir) * sx + Math.sin(tgt.dir) * sy) / L <= B_MODE.flipDot) return;
    tgt.dir = fixAngle(tgt.dir + Math.PI);
    if (tgt.v) { tgt.v[0] = -tgt.v[0]; tgt.v[1] = -tgt.v[1]; } // 빙판 관성
    tgt.bFlips = (tgt.bFlips || 0) + 1; tgt.bnc = (tgt.bnc || 0) + 1;
  }
  bumpAttack(u, e) {
    if (this.modeB) return; // B타입: 몸 부딪힘 피해 없음 (튕김·소리는 collide 에서 그대로)
    if (u.dead || e.dead || this.over || this.freeze || u.stun || (u.bumpT || 0) > 0) return;
    u.bumpT = 1 / u.atkRate;
    if (this.emit('attack', u, e, { bump: true })) { this.text(u.x, u.y - 50, '무효!', '#c8c0ff', 10); return; } // 미러 포스류 함정
    const atk = { ...(u.def.attack || {}), delivery: 'melee', applies: u.def.attackApplies, basic: true, bump: true, color: '#fff3c8' };
    const bd = this.damage(u, e, u.st.atk * BUMP_K, atk);
    if (bd > 0) this.resEvent(u, 'basicHit');
  }
  basicAttack(u, e) {
    if (this.emit('attack', u, e)) { this.text(u.x, u.y - 50, '무효!', '#c8c0ff', 10); return; } // 미러 포스류 함정
    u.swing = 0.2; charSfx(u, 'basic'); // 기본 공격 효과음 (휘두르기·발사 순간)
    const miss = Math.random() < u.smax('misdirect') && !(u.st.range >= 80 && e.airborne); // 혼란: 오조준 (공중 대상 원거리는 반드시 명중)
    const atk = { ...(u.def.attack || {}), applies: u.def.attackApplies, basic: true }; // 기본 공격 피해 속성 (basic: 기본/충돌 공격 표시)
    if (u.st.range >= 80) {
      if (miss) {
        const a = Math.atan2(e.y - u.y, e.x - u.x) + (Math.random() < 0.5 ? -1 : 1) * rand(0.7, 1.6);
        this.shoot(u, { angle: a, spd: 560, dmg: u.st.atk, kind: u.def.projectile || 'arrow', hit: atk });
        this.text(u.x, u.y - 50, '?', '#e0b8ff', 12);
      } else if (u.def.rangedBasic) { // 논타겟: 발사 순간 적 위치로 직선, 유도 없음 (회피 가능)
        const RB = u.def.rangedBasic;
        this.shoot(u, { angle: Math.atan2(e.y - u.y, e.x - u.x), spd: RB.spd, dmg: u.st.atk * RB.mult, kind: u.def.projectile || 'arrow', hit: atk });
        playSfx('shot');
      } else {
        this.proj.push({ x: u.x + u.facing * 10, y: u.y - 18, tgt: e, src: u, spd: 560, dmg: u.st.atk, kind: u.def.projectile || 'arrow', homing: true, life: 2.5, trail: 0, hit: atk });
        playSfx('shot');
      }
    } else {
      const wk = !u.def.hammer && (u.def.weapon || WEAPON_KEY[u.def.id]); // 근접 무기 휘두르기 표시 (충돌 공격엔 없음)
      if (wk) u.wSwing = { t: 0, dur: 0.26, ang: Math.atan2((e.y - 18) - (u.y - 20), e.x - u.x), k: wk };
      this.later(0.08, () => {
        if (miss) { this.slashFx(u.x - u.facing * 18, u.y - 18, -u.facing, '#e0b8ff', 0.8); this.text(u.x, u.y - 50, '빗나감', '#e0b8ff', 10); playSfx('whiff'); return; }
        if (!u.dead && !u.stun && dist(u, e) <= u.reach + 12) {
          const bd = this.damage(u, e, u.st.atk, atk);
          if (bd > 0) this.resEvent(u, 'basicHit');
          if (u.def.combo && !u.action && !u.dead && !e.dead) u.action = { type: 'combo', phase: 0, t: 0, ang: Math.atan2(u.y - e.y, u.x - e.x), C: u.def.combo, atk, trail: '#ffc890' };
          this.slashFx(e.x - u.facing * 4, e.y - 18, u.facing, '#ffffff', 1);
        } else { this.slashFx(u.x + u.facing * 18, u.y - 18, u.facing, '#ffffff', 0.8); playSfx('whiff'); }
        const bl = this.blockAt(u.x + u.facing * 20, u.y - 4, 8); // 근처 건물도 타격
        if (bl) this.hitBuilding(bl, u.st.atk * this.rules.meleeK, false, u.x + u.facing * 16, u.y - 14, u, 'melee');
      });
    }
  }

  shoot(u, o) {
    this.proj.push({ x: u.x + u.facing * 10, y: u.y - 18, vx: Math.cos(o.angle) * o.spd, vy: Math.sin(o.angle) * o.spd, src: u, dmg: o.dmg, kind: o.kind, homing: false, life: 1.6, trail: 0, piercesBarrier: !!o.piercesBarrier, hit: o.hit || { applies: o.applies } });
    playSfx('shot');
  }

  // 투사체: 상대 팀 전원과 충돌 판정 (p.hitAlly(o) 가 true 면 아군도 맞음 — 파라가스 초음파/브로리 기탄)
  //  p.r: 충돌 반경, p.onHitUnit(o): 커스텀 적중 처리(피해 직접), p.cancel: 닿은 상대 팀 투사체 소멸, p.fizzle(): 수명 종료 시
  updateProj(dt) {
    for (const p of this.proj) {
      p.life -= dt;
      if (p.life <= 0 && p.fizzle) { p.fizzle(p); p.fizzle = null; continue; } // 수명 종료 (커스텀 투사체만)
      const e = this.enemy(p.src);
      if (e.airborne && !e.dead && !p.noAirLock) { p.homing = true; p.tgt = e; } // 공중 대상: 원거리 필중
      if (p.homing) {
        if (!p.tgt || p.tgt.dead) p.tgt = e; // 대상이 쓰러지면 남은 상대에게
        if (!p.tgt.dead) {
          const tx = p.tgt.x, ty = p.tgt.y - 18 - this.airZ(p.tgt), d = Math.hypot(tx - p.x, ty - p.y);
          p.vx = (tx - p.x) / (d || 1) * p.spd; p.vy = (ty - p.y) / (d || 1) * p.spd;
        }
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
      const C = this.stage.circle;
      if (C && Math.hypot(p.x - C.cx, p.y + 14 - C.cy) > this.circleR()) { p.life = 0; this.burst(p.x, p.y, '#f0e8e0', 4); p.fizzle && p.fizzle(p); continue; }
      if (this.balls.length) for (const ball of this.balls) { const dx = ball.x - p.x, dy = ball.y - (p.y + 14); if (dx * dx + dy * dy < 64) { const sp = Math.hypot(p.vx, p.vy) || 1; ball.vx += p.vx / sp * 160; ball.vy += p.vy / sp * 160; ball.z = 5; } }
      const bar = !p.piercesBarrier && this.u.find(o => o.team !== p.src.team && this.barrierBlocks(o, p));
      if (bar) { p.life = 0; this.barrierHit(bar, p.dmg, p.x, p.y); continue; } // 방벽
      let bl = this.blockAt(p.x, p.y + 14); if (bl && p.passB && p.passB(bl)) bl = null; // passB: 통과할 장애물 (육군보병 조준 사격 → 자기 군장)
      if (bl && p.pierce) { if (!(p.hitB || (p.hitB = new Set())).has(bl)) { p.hitB.add(bl); this.hitBuilding(bl, p.dmg * this.rules.projK, false, p.x, p.y, p.src, 'proj'); } }
      else if (bl) { // 건물이 투사체를 막음
        p.life = 0; this.hitBuilding(bl, p.dmg * this.rules.projK, false, p.x, p.y, p.src, 'proj');
        this.burst(p.x, p.y, projectileColor(p), 4); p.fizzle && p.fizzle(p); continue;
      }
      if (p.cancel) for (const q of this.proj) { // 데덴탄: 상대 투사체 상쇄
        if (q === p || q.life <= 0 || q.src.team === p.src.team || Math.hypot(q.x - p.x, q.y - p.y) > (p.r || 12) + 6) continue;
        q.life = 0; this.burst(q.x, q.y, '#c8ffb0', 8); this.ring(q.x, q.y, 3, 18, 0.25, '#b8ff9a'); this.stats.cancels = (this.stats.cancels || 0) + 1;
      }
      p.trail += dt;
      if (!p.draw && p.kind !== 'arrow' && p.trail > 0.016) { p.trail = 0; this.parts.push({ x: p.x, y: p.y, vx: rand(-10, 10), vy: rand(-10, 10), life: 0.3, max: 0.3, color: projectileColor(p), size: p.kind === 'arrowG' ? 2.5 : 2, glow: true }); }
      if (!p.done) for (const o of this.u) {
        if (o.dead || o === p.src || o.hidden || (o.team === p.src.team && !(p.hitAlly && p.hitAlly(o)))) continue;
        if (p.hitSet && p.hitSet.has(o)) continue;
        if (Math.hypot(o.x - p.x, o.y - 18 - this.airZ(o) - p.y) >= (p.r || (p.pierce ? 18 : 12)) + (p.r ? o.pad * 0.6 : 0)) continue;
        if (p.pierce) (p.hitSet || (p.hitSet = new Set())).add(o); else p.life = 0;
        this.curProj = p; // B타입 반전 판정용 (투사체가 날아온 방향)
        if (p.onHitUnit) p.onHitUnit(o, p);
        else {
          const pd = this.damage(p.src, o, p.dmg, { ...(p.hit || {}), viaProj: true });
          if (pd > 0 && p.onHit) p.onHit(o);
        }
        this.curProj = null;
        const c = projectileColor(p);
        if (!p.draw) { this.burst(p.x, p.y, c, 5); if (p.kind !== 'arrow') this.glow(p.x, p.y, 18, c, 0.25); }
        if (!p.pierce) break;
      }
      if (p.x < AR.x - 20 || p.x > AR.x + AR.w + 20 || p.y < AR.y - 40 || p.y > AR.y + AR.h + 20) p.life = 0;
    }
    this.proj = this.proj.filter(p => p.life > 0);
  }

  // ---------- 전투 API (스킬에서 사용) ----------
  damage(src, tgt, amount, o = {}) {
    if (this.noCombat) return 0; // 자이로 시험장 등 연습: 피해 없음
    if (tgt.dead || this.over || this.freeze) return 0;
    if ((tgt.counter || tgt.evadeT > this.time) && src !== tgt && !o.dot && !o.reflected) { // 반격 회피
      if (tgt.counter) this.counterTrigger(tgt, src); else { this.text(tgt.x, tgt.y - 52, '회피', '#ffe0a0', 10); playSfx('whiff'); }
      return 0;
    }
    if (tgt.barrier && o.delivery === 'ranged' && !o.viaProj && !o.piercesBarrier && !o.dot && !o.reflected) { // 비투사체 원거리: 정면이면 방벽이 흡수
      const ta = Math.atan2(src.y - tgt.y, src.x - tgt.x), df = Math.abs(Math.atan2(Math.sin(ta - tgt.barrier.ang), Math.cos(ta - tgt.barrier.ang)));
      if (df < 1.2) { const g = this.barrierGeom(tgt); this.barrierHit(tgt, amount, g.cx, g.cy); return 0; }
    }
    if (!o.dot) for (const h of HK('preDamage')) { // 피해 직전 훅: true = 무효, 숫자 = 피해량 변경 (듀얼리스트 크리보/방패/함정 등)
      const r = h.preDamage(this, src, tgt, amount, o); if (r === true) return 0; if (typeof r === 'number' && !o.fixed) amount = r; // o.fixed: 피해 감소 무시 (무효는 적용)
    }
    const hc = this.hitCheck(src, tgt, o);
    if (!hc.hit) { this.text(tgt.x, tgt.y - 48 - this.airZ(tgt), hc.label, '#c8d8ff', 11); playSfx('whiff'); return 0; }
    if (hc.sure) this.text(tgt.x + 8, tgt.y - 58 - this.airZ(tgt), hc.label, '#9ff0ff', 9);
    let dmg = amount, crit = !!o.crit;
    if (o.fixed) return this.fixedDamage(src, tgt, amount, o); // 고정 피해: 방어·속성·배율·LP 환산 무시
    if (!crit && !o.noCrit && Math.random() < src.st.crit) crit = true;
    if (crit) dmg *= src.st.critMult || 1.75; /* 캐릭터별 치명타 배율 (기본 1.75) */
    // 방어력 (관통: 방어력의 일부 무시). 지속 피해는 방어 무시
    const effDef = o.dot ? 0 : Math.max(0, tgt.st.def * (1 - clamp(o.pierce || 0, 0, 1)));
    dmg *= 100 / (100 + effDef);
    // 속성 / 전달 방식 배율
    const em = this.elemMult(tgt, o);
    dmg *= em;
    if (tgt.def.takenMul) { const T = tgt.def.takenMul; dmg *= (o.delivery === 'melee' ? T.melee : T.ranged) ?? 1; } // 캐릭터별 받는 피해 배율 (광전사: 원거리/스킬 피해에 더 약함)
    dmg *= tgt.mult('dmgTaken') * tgt.smult('dmgTaken') * src.smult('dmgDealt') * src.mult('dmgDealt'); // 버프 dmgDealt (아이돌 무대 팬심 등)
    for (const s of [...tgt.statuses]) { const d = STATUS_DEFS[s.id]; if (d && d.onDamaged) dmg *= d.onDamaged(tgt, this, s, o) ?? 1; }
    dmg *= 1 + Math.max(0, this.time - RAMP_START) * RAMP_RATE; // 장기전 방지: RAMP_START초 이후 피해 점증
    const lpK = tgt.def.duelist ? (window.DUEL_LP_SCALE || 1) : 1; dmg *= lpK; // 듀얼리스트(LP 4000): 받는 피해를 LP 단위로 환산 (js/duel.js)
    dmg = Math.max(1, Math.round(dmg * rand(0.85, 1.15)));
    if (!Number.isFinite(dmg)) dmg = 0; // 방어: NaN 피해 무시
    tgt.hp -= dmg; if (dmg > 0 && tgt.mCharge) tgt.mCharge = 0; // 피격: 마법 충전 초기화
    if (o.dot) { // 지속 피해: 조용히 표시
      this.text(tgt.x + rand(-8, 8), tgt.y - 36, String(dmg), o.color || '#b8f08a', 9);
      if (src !== tgt && this.hooks.onDmg) this.hooks.onDmg(src, tgt, dmg, true); // 결과 요약용 (화면 전용)
      if (tgt.hp <= 0) this.kill(tgt, src);
      return dmg;
    }
    if (src !== tgt) { this.resEvent(src, 'dealt'); this.resEvent(tgt, 'damaged'); }
    if (src.oni && src !== tgt && !o.reflected && !o.selfHit) { // 오니화: 모든 공격 2회 + 적중마다 자해
      const O = src.def.oni;
      if (!o.oniEcho) this.later(O.echoDelay, () => { if (!tgt.dead && !src.dead && !this.over) { this.slashFx(tgt.x + rand(-6, 6), tgt.y - 18 - this.airZ(tgt), -src.facing, '#ff6a7a', 1); this.damage(src, tgt, amount * O.echoMult, { ...o, oniEcho: true, applies: null }); } });
      const sd = Math.max(O.selfMin, Math.round(dmg * O.selfK));
      if (src.hp > 1) { src.hp = Math.max(1, src.hp - sd); this.text(src.x + rand(-6, 6), src.y - 44, String(sd), '#ff6a7a', 9); }
    }
    tgt.flash = 0.12;
    if (src !== tgt && this.hooks.onDmg) this.hooks.onDmg(src, tgt, dmg, false); // 결과 요약용: 총 피해·최대 한방 (화면 전용, 난수 없음)
    if (this.modeB) this.bFlip(src, tgt, o);
    const a = Math.atan2(tgt.y - src.y, tgt.x - src.x), kb = o.big ? 7 : 3;
    tgt.kx += Math.cos(a) * kb; tgt.ky += Math.sin(a) * kb;
    const big = o.big || dmg / lpK >= 45;
    const wk = em >= ELEMENT_FX.weak.min ? ELEMENT_FX.weak : em <= ELEMENT_FX.resist.max ? ELEMENT_FX.resist : null;
    const ncol = wk ? wk.color : crit ? '#ffe27a' : (o.color || '#ffffff');
    tgt.flashCol = wk === ELEMENT_FX.weak ? '#ff9a5a' : wk ? '#9fc4e8' : crit ? '#ffe27a' : tgt.buff('shield') ? '#bfe3ff' : null; tgt.flashAt = this.time; // 피격 플래시 색 (화면 전용)
    this.text(tgt.x + rand(-6, 6), tgt.y - 40, String(dmg), ncol, (big ? 15 : 11) + (wk ? wk.sizeAdd : 0));
    let damageNumber = this.texts[this.texts.length - 1];
    if (wk) this.text(tgt.x + rand(-4, 4), tgt.y - 56, wk.label, wk.color, wk === ELEMENT_FX.weak ? 10 : 9);
    damageNumber = this.mergeNum(damageNumber, wk ? this.texts[this.texts.length - 1] : null, tgt, dmg, wk ? 2 : crit ? 1 : 0, lpK); // 연타 숫자 합치기 (화면 전용)
    this.burst(tgt.x, tgt.y - 18, crit ? '#ffe27a' : '#ffd9c8', big ? 10 : 5);
    if (dmg > 0 && src !== tgt && !o.reflected && !o.selfHit) {
      const tier = o.big || dmg / tgt.maxHp >= 0.08 ? 2 : crit ? 1 : 0;
      const color = crit ? '#ffe27a' : (ELEMENT_DEFS[o.element] || {}).color || o.color || '#ffd9c8';
      this.impact(tgt.x, tgt.y - 20 - this.airZ(tgt), a, color, tier, o.element, o.viaProj ? 'ranged' : o.delivery);
      tgt.recoil = { t: 0, dur: tier ? 0.23 : 0.16, strength: tier ? 0.16 : 0.08, dir: Math.cos(a) >= 0 ? 1 : -1 };
      if (!damageNumber.hits) { damageNumber.impact = tier + 1; damageNumber.dx = Math.cos(a) * (tier ? 14 : 7); } else damageNumber.impact = Math.max(damageNumber.impact || 0, tier + 1);
    }
    playSfx(big ? 'big' : crit ? 'crit' : (o.viaProj || o.delivery === 'ranged') ? 'projHit' : 'melee', { element: o.element, dmg, crit });
    const sh = tgt.buff('shield');
    if (sh && sh.reflect && !o.reflected) this.damage(tgt, src, dmg / sh.dmgTaken * sh.reflect, { reflected: true, noCrit: true, color: '#bfe3ff' });
    const ls = src.buffs.reduce((s, b) => s + (b.lifesteal || 0), 0);
    if (ls > 0 && !src.dead) this.heal(src, dmg * ls, true);
    if (tgt.hp > 0 && !tgt.lowSaid && tgt.hp < tgt.maxHp * 0.3) { tgt.lowSaid = true; this.say(tgt, 'lowHp'); }
    if (tgt.hp <= 0) this.kill(tgt, src);
    else if (o.applies) this.applyList(src, tgt, o.applies);
    if (src !== tgt && !this.over) this.emit('damaged', src, tgt, dmg, o);
    if (src !== tgt && src.team !== tgt.team && !tgt.dead && !src.dead && !this.over && !o.reflected) { // 캐릭터 패시브 훅: def.onHit(공격 적중) / def.onHurt(피격)
      if (src.def.onHit) src.def.onHit(src, tgt, this, dmg, o);
      if (tgt.def.onHurt) tgt.def.onHurt(tgt, src, this, dmg, o);
    }
    return dmg;
  }
  kill(tgt, src) {
    if (tgt.dead) return;
    if (this.freeze && (!this.freeze.allowKill || (this.freeze.winner && tgt.team === this.freeze.winner.team))) return;
    tgt.hp = 0; tgt.dead = true; tgt.action = null; tgt.statuses = [];
    if (this.teamAlive(tgt.team)) { // 다인 팀: 팀원이 남아 있으면 계속 (팀 전멸 시 패배)
      this.say(tgt, 'lose');
      this.burst(tgt.x, tgt.y - 16, tgt.def.color, 20); this.glow(tgt.x, tgt.y - 18, 50, tgt.def.color, 0.5);
      this.shock(tgt.x, tgt.y, 6, 60, tgt.def.color, 0.5, 5); this.hitstop(0.15); this.shake(2.5);
      this.hooks.onSystem && this.hooks.onSystem(tgt.def.name + ' 쓰러짐!');
      this.allyDown(tgt);
      return;
    }
    this.over = true; this.winner = src && src.team !== tgt.team && !src.dead ? src : this.teamBest(1 - tgt.team);
    if (this.freeze && this.freeze.winner) this.winner = this.freeze.winner;
    this.finishImpact(tgt, this.winner);
    const w = this.winner; if (w.def.lines && w.def.lines.event && w.def.lines.event.kill) this.say(w, 'kill'); else this.say(w, 'win');
    if (this.multi) this.u.forEach(o => { if (o !== w && o.team === w.team && !o.dead) this.say(o, 'win'); }); // 2인 팀: 생존 팀원도 승리 대사
    this.say(tgt, 'lose');
    this.burst(tgt.x, tgt.y - 16, tgt.def.color, 26);
    this.glow(tgt.x, tgt.y - 18, 60, tgt.def.color, 0.6);
    this.shock(tgt.x, tgt.y, 6, 70, tgt.def.color, 0.6, 6);
    this.hitstop(0.25);
    this.shake(3);
    playSfx('ko');
  }
  // 팀원 쓰러짐: 붙잡고 있던 대상 해제 + 남은 팀원의 def.onAllyDown 훅 (브로리 → 전설의 슈퍼사이어인)
  allyDown(d) {
    for (const o of this.u) if (o.action && o.action.tgt === d) { if (o.action.pin) this.releasePin(d); o.action = null; }
    for (const a of this.allies(d)) a.def.onAllyDown && a.def.onAllyDown(a, d, this);
  }
  // 넉백: 지정 방향으로 미끄러져 밀려남. 벽/장애물에 막히면 정지(+onWall)
  knockback(tgt, ang, spd, dur, onWall) { if (tgt.dead || tgt.airborne || tgt.climb || tgt.inTrain) return; tgt.action = null; tgt.push = { ang, spd, t: dur, dur, onWall }; }
  pushStep(u, dt) {
    const P = u.push, k = P.spd * (0.35 + 0.65 * P.t / P.dur) * dt, c = Math.cos(P.ang), s = Math.sin(P.ang);
    P.t -= dt;
    const nx = u.x + c * k, ny = u.y + s * k, q = this.clampPos(nx, ny, u.pad, u), bl = this.blockAt(nx, ny - 4, 9 + u.pad);
    if (bl || Math.abs(q.x - nx) > 0.3 || Math.abs(q.y - ny) > 0.3) {
      u.push = null; playSfx('wall'); this.dust(u.x, u.y); this.ring(u.x + c * 12, u.y - 6, 2, 14, 0.25, '#f0e8d8');
      u.dir = fixAngle(P.ang + Math.PI + rand(-0.6, 0.6)); u.bnc = (u.bnc || 0) + 1; u.wbnc = (u.wbnc || 0) + 1; P.onWall && P.onWall(bl); return;
    }
    u.x = q.x; u.y = q.y; if (Math.random() < 0.6) this.dust(u.x, u.y);
    if (P.t <= 0 || u.climb || u.airborne) u.push = null;
  }
  heal(u, amt, quiet) {
    if (u.dead || !Number.isFinite(amt)) return; // 방어: NaN/undefined 회복량 무시
    if (!Number.isFinite(u.hp)) u.hp = u.maxHp;
    amt = Math.round(Math.min(amt, u.maxHp - u.hp));
    if (amt <= 0) return;
    u.hp += amt; this.say(u, 'healed'); if (!quiet && window.Sfx) Sfx.play('cstat', { id: 'heal' }); // 체력 회복 효과음 (흡혈 등 조용한 회복 제외)
    if (!quiet || amt >= 8) this.text(u.x + rand(-6, 6), u.y - 44, '+' + amt, '#9cf0a0', quiet ? 10 : 13);
  }
  stun(u, t, src) { this.applyStatus(u, 'stun', t, src || this.enemy(u)); }
  // ---------- 화려한 이펙트 API ----------
  hitstop(t) { this.slowT = Math.max(this.slowT || 0, t); }
  zoomAt(x, y, k) { if (this.zoom && this.zoom.k > k && this.zoom.t < this.zoom.dur * 0.6) return; this.zoom = { x, y, k: Math.min(0.08, k), t: 0, dur: 0.35 }; }
  glow(x, y, r, color, dur = 0.4) { this.fx.push({ type: 'glow', x, y, r, color, t: 0, dur }); }
  shock(x, y, r0, r1, color, dur = 0.45, w = 6) { this.fx.push({ type: 'shock', x, y, r0, r1, color, w, t: 0, dur }); if (this.balls && this.balls.length) this.pushBalls(x, y, r1 * 1.15, 260); }
  streak(x1, y1, x2, y2, color, w = 10, dur = 0.3) { this.fx.push({ type: 'streak', x1, y1, x2, y2, color, w, t: 0, dur }); }
  crescent(x, y, r, ang, color, dur = 0.3, delay = 0) { this.fx.push({ type: 'crescent', x, y, r, ang, color, t: -delay, dur: dur + delay, delay }); }
  bolt(x, y, h, color) {
    const pts = []; for (let i = 0; i <= 7; i++) pts.push([x + (i === 0 || i === 7 ? 0 : rand(-10, 10)), y - h + h * i / 7]);
    this.fx.push({ type: 'bolt', pts, color, t: 0, dur: 0.35 });
  }
  zap(x, y) { this.bolt(x, y, 26, '#fff4a0'); this.sparks(x, y, '#fff6a8', 6, 100); }
  sparks(x, y, color, n, spd = 200, dir = null) {
    for (let i = 0; i < n; i++) {
      const a = dir == null ? rand(0, 6.28) : dir + rand(-0.9, 0.9), s = rand(0.4, 1) * spd;
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.2, 0.45), max: 0.45, color, size: 2, line: true, glow: true });
    }
  }
  embers(x, y, color, n) { for (let i = 0; i < n; i++) this.parts.push({ x: x + rand(-16, 16), y: y - rand(0, 24), vx: rand(-15, 15), vy: rand(-90, -30), life: rand(0.5, 1), max: 1, color, size: rand(2, 3.5), glow: true }); }
  smoke(x, y, color, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28), s = rand(20, 80); this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6 - 15, life: rand(0.4, 0.8), max: 0.8, color, size: rand(3, 6), soft: true }); } this.glow(x, y, 34, color, 0.4); }
  debris(x, y, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28), s = rand(60, 180); this.parts.push({ x, y: y - 4, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.5 - rand(60, 140), g: 420, life: rand(0.4, 0.8), max: 0.8, color: ['#a89878', '#c8b898', '#7a6a58'][i % 3], size: rand(2, 4) }); } }
  shatter(x, y) { this.debris(x, y + 14, 22); this.shock(x, y + 18, 4, 40, '#e8e0d0', 0.4, 4); this.hitstop(0.12); }
  windup(u, t, next) { u.action = { type: 'wind', t, next }; }
  // 추적 돌진: 대상에게 닿을 때까지(최대 dur초) 고속 추적
  chase(u, e, spd, dur, onTouch, trail) { u.action = { type: 'chase', e, spd, dur, t: 0, onTouch, trail }; }
  // 이동 예측 위치 (직선 가정, 경기장 안으로 제한)
  predict(e, t) { if (e.action || e.stun > 0) return { x: e.x, y: e.y }; return this.clampPos(e.x + Math.cos(e.dir) * e.speed * t, e.y + Math.sin(e.dir) * e.speed * t); }
  dash(u, tx, ty, dur, onTouch, trail) { u.action = { type: 'dash', sx: u.x, sy: u.y, tx, ty, dur, t: 0, onTouch, touched: false, trail }; playSfx('dash'); }
  shake(a) { this.shakeA = Math.min(4, Math.max(this.shakeT > 0 ? this.shakeA : 0, a)); this.shakeT = 0.18; }
  text(x, y, txt, color, size) { this.texts.push({ x, y, txt, color, size, t: 0, dur: 0.9 }); }
  // 같은 대상이 0.2초 안에 또 맞으면 새 숫자 대신 떠 있는 숫자에 더함 (화면 전용: 난수·판정·해시 영향 없음).
  // 합친 숫자는 커지며 한 번 튀고, 마지막 타격 뒤 0.75초 더 보임(최대 2.2초). 색은 약점 > 치명타 > 보통 순으로 올라감.
  mergeNum(n, lbl, tgt, dmg, rank, lpK) {
    const T = this.texts;
    n.dmgU = tgt; n.sum = dmg; n.hitT = this.time; n.rank = rank; if (lbl) lbl.dmgL = tgt;
    let e = null;
    for (let i = T.length - 1; i >= 0; i--) { const c = T[i]; if (c !== n && c.dmgU === tgt && this.time - c.hitT <= 0.2 && c.t < c.dur - 0.3) { e = c; break; } }
    if (!e) return n;
    T.splice(T.indexOf(n), 1);
    if (lbl && T.some(c => c !== lbl && c.dmgL === tgt && c.t < c.dur - 0.3)) T.splice(T.indexOf(lbl), 1); // 약점·저항 글자도 하나만
    e.sum += dmg; e.txt = String(e.sum); e.hitT = this.time; e.hits = (e.hits || 1) + 1; e.mt = e.t;
    if (rank > e.rank) { e.rank = rank; e.color = n.color; }
    e.size = Math.min(19, Math.max(e.size, n.size, e.sum / lpK >= 45 ? 15 : 11) + (e.hits % 3 === 0 ? 1 : 0));
    e.dur = Math.max(e.dur, Math.min(e.t + 0.75, 2.2));
    return e;
  }
  telegraphLine(x1, y1, x2, y2, w, dur, color) { this.tele.push({ type: 'line', x1, y1, x2, y2, w, dur, color, t: 0, team: this._curU ? this._curU.team : null, src: this._curU || null, sk: this._curSk || null }); }
  telegraphCircle(x, y, r, dur, color) { this.tele.push({ type: 'circle', x, y, r, dur, color, t: 0, team: this._curU ? this._curU.team : null, src: this._curU || null, sk: this._curSk || null }); }
  telegraphFan(x, y, a, spread, len, dur, color) { this.tele.push({ type: 'fan', x, y, a, spread, len, dur, color, t: 0, team: this._curU ? this._curU.team : null, src: this._curU || null, sk: this._curSk || null }); }
  slashFx(x, y, dir, color, s) { this.fx.push({ type: 'slash', x, y, dir, color, s, t: 0, dur: 0.18 }); }
  ring(x, y, r0, r1, dur, color) { this.fx.push({ type: 'ring', x, y, r0, r1, color, t: 0, dur }); }
  pillar(x, y, color) { this.fx.push({ type: 'pillar', x, y, color, t: 0, dur: 1.0 }); for (let i = 0; i < 14; i++) this.spark(x + rand(-12, 12), y - rand(0, 30), color, -50); }
  meteor(x, y, dur) { this.fx.push({ type: 'meteor', x, y, t: 0, dur }); }
  explosion(x, y, r) {
    playSfx('boom');
    this.areaBuildings(x, y, r * 1.1, 160, true);
    this.shock(x, y, 8, r * 1.5, '#ffcf8a', 0.55, 9);
    this.shock(x, y, 4, r, '#fff0c8', 0.35, 4);
    this.glow(x, y - 8, r * 1.4, '#ff9a4a', 0.6);
    this.glow(x, y - 8, r * 0.7, '#ffe0a0', 0.3);
    this.embers(x, y, '#ffb36b', 18);
    this.sparks(x, y - 8, '#ffd8a0', 20, 300);
    this.smoke(x, y - 10, '#6a5048', 10);
    this.hitstop(0.14); this.zoomAt(x, y, 0.05); this.shake(2.5);
    for (let i = 0; i < 26; i++) { const a = rand(0, 6.28), s = rand(30, 120); this.parts.push({ x, y: y - 6, vx: Math.cos(a) * s, vy: Math.sin(a) * s * 0.6 - 20, life: rand(0.3, 0.7), max: 0.7, color: ['#ffb36b', '#ffd38a', '#e8735a'][i % 3], size: rand(2, 4) }); }
  }
  puff(x, y, color) { for (let i = 0; i < 14; i++) { const a = rand(0, 6.28), s = rand(20, 60); this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 10, life: rand(0.3, 0.6), max: 0.6, color, size: rand(2, 4) }); } }
  burst(x, y, color, n) { for (let i = 0; i < n; i++) { const a = rand(0, 6.28), s = rand(30, 90); this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 20, g: 160, life: rand(0.25, 0.5), max: 0.5, color, size: rand(1.5, 3) }); } }
  spark(x, y, color, vy) { this.parts.push({ x, y, vx: rand(-8, 8), vy: vy * rand(0.6, 1.2), life: 0.6, max: 0.6, color, size: 2 }); }
}

/* ---------- 렌더링 ---------- */
const Render = (() => {
  const floors = {}, floorsRaw = {}; // floorsRaw: 직접 플레이 3D 용 (벽 테두리 없이 경기장 둘레를 이어 채운 바닥)
  function makeFloor(stageId = 'arena', v3d = false) { // 바닥 그림은 경기장 칸 안으로 자름. v3d(직접 플레이 3D): 벽은 3D 상자로 따로 세우므로 바닥 벽 테두리 없이, 경기장 둘레(3D 바닥 텍스처 범위 30px)를 안쪽 그림을 거울처럼 이어 채움
    const st = STAGE_DEFS[stageId] || STAGE_DEFS.arena;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const x = c.getContext('2d');
    x.fillStyle = '#1e2130'; x.fillRect(0, 0, W, H);
    const T = 24;
    x.save(); x.beginPath(); x.rect(AR.x, AR.y, AR.w, AR.h); x.clip(); // 바닥(기본 타일·스테이지 바닥)은 경기장 안에만 그림: 24px 타일 18줄 = 432px 가 경기장 높이 410px 을 넘어 아래 벽 밖으로 삐져나와, 어느 스테이지든 아래쪽에 기본 바닥 띠가 보이던 문제
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) {
      const px = AR.x + i * T, py = AR.y + j * T;
      x.fillStyle = (i + j) % 2 ? '#3f4c45' : '#44524a';
      x.fillRect(px, py, T, T);
      x.fillStyle = 'rgba(255,255,255,0.035)'; x.fillRect(px, py, T, 1); x.fillRect(px, py, 1, T);
      x.fillStyle = 'rgba(0,0,0,0.08)'; x.fillRect(px, py + T - 1, T, 1);
      if (((i * 7 + j * 13) % 5) === 0) { x.fillStyle = 'rgba(0,0,0,0.12)'; x.fillRect(px + 6 + (i % 3) * 4, py + 8 + (j % 3) * 3, 2, 2); }
    }
    for (const h of STAGE_HOOKS) h.floor && h.floor(x, st);
    if (st.theme === 'island') paintIsland(x, st);
    if (st.theme === 'city') paintCity(x, st);
    if (st.theme === 'ball') { x.fillStyle = '#1c1a24'; x.fillRect(AR.x, AR.y, AR.w, AR.h); x.fillStyle = '#24212e'; for (let j = 0; j < AR.h; j += 8) for (let i = (j / 8) % 2 * 8; i < AR.w; i += 16) x.fillRect(AR.x + i, AR.y + j, 8, 8); }
    if (st.theme === 'pit') paintPit(x, st);
    if (st.theme === 'ice') paintIce(x, st);
    if (st.theme === 'tramp') paintTramp(x, st);
    x.restore(); // 스테이지별 바닥 그림도 경기장 안까지만 (아래 벽 밖으로 삐져나오던 띠 제거)
    if (v3d) { // 3D: 경기장 밖 34px 를 안쪽 가장자리 그림의 거울상으로 채움 (무인도는 바다가, 기본 경기장은 타일이 이어짐 — 어두운 바탕·삐져나온 기본 타일 없음)
      const B = 34, t = document.createElement('canvas'); t.width = W; t.height = H; const tx = t.getContext('2d');
      const mir = (sx, sy, sw, sh, fx, fy) => { tx.clearRect(0, 0, W, H); tx.drawImage(c, 0, 0); x.save(); x.translate(fx ? 2 * fx : 0, fy ? 2 * fy : 0); x.scale(fx ? -1 : 1, fy ? -1 : 1); x.drawImage(t, sx, sy, sw, sh, sx, sy, sw, sh); x.restore(); };
      mir(AR.x, AR.y, AR.w, B, 0, AR.y); mir(AR.x, AR.y + AR.h - B, AR.w, B, 0, AR.y + AR.h); // 위·아래
      mir(AR.x, AR.y - B, B, AR.h + 2 * B, AR.x, 0); mir(AR.x + AR.w - B, AR.y - B, B, AR.h + 2 * B, AR.x + AR.w, 0); // 왼쪽·오른쪽 (모서리 포함)
    } else {
    // 벽 테두리
    x.fillStyle = '#2b2f40'; x.fillRect(AR.x - 6, AR.y - 6, AR.w + 12, 6); x.fillRect(AR.x - 6, AR.y + AR.h, AR.w + 12, 6);
    x.fillRect(AR.x - 6, AR.y, 6, AR.h); x.fillRect(AR.x + AR.w, AR.y, 6, AR.h);
    x.fillStyle = '#3a3f55';
    for (let i = 0; i < AR.w + 12; i += 12) { x.fillRect(AR.x - 6 + i, AR.y - 6, 10, 2); x.fillRect(AR.x - 6 + i, AR.y + AR.h, 10, 2); }
    }
    if (st.theme !== 'arena') return c;
    // 중앙 원
    x.strokeStyle = 'rgba(255,255,255,0.06)'; x.lineWidth = 2;
    x.beginPath(); x.arc(AR.x + AR.w / 2, AR.y + AR.h / 2, 50, 0, 6.28); x.stroke();
    x.beginPath(); x.moveTo(AR.x + AR.w / 2, AR.y); x.lineTo(AR.x + AR.w / 2, AR.y + AR.h); x.stroke();
    return c;
  }

  // 무인도: 물 타일 + 모래 테두리 + 잔디 섬
  function paintIsland(x, st) {
    const I = st.island, T = 12;
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) {
      const px = AR.x + i * T, py = AR.y + j * T;
      x.fillStyle = (i + j) % 2 ? '#2f6f9a' : '#32739f'; x.fillRect(px, py, T, T);
      x.fillStyle = '#3a82b0'; x.fillRect(px + ((i * 5 + j * 3) % 8), py + ((i * 3 + j * 7) % 9), 3, 1);
      if ((i * 11 + j * 5) % 7 === 0) { x.fillStyle = '#28628a'; x.fillRect(px + 2, py + 6, 4, 1); }
    }
    const ell = (rx, ry) => { x.beginPath(); x.ellipse(I.cx, I.cy, rx, ry, 0, 0, 6.28); };
    x.fillStyle = 'rgba(160,220,240,0.25)'; ell(I.rx + I.sand + 6, I.ry + I.sand + 6); x.fill(); // 얕은 물
    x.fillStyle = '#d8c48a'; ell(I.rx + I.sand * 0.4, I.ry + I.sand * 0.4); x.fill();             // 모래
    x.save(); ell(I.rx - I.sand * 0.6, I.ry - I.sand * 0.6); x.clip();
    for (let j = 0; j * 16 < AR.h; j++) for (let i = 0; i * 16 < AR.w; i++) {
      const px = AR.x + i * 16, py = AR.y + j * 16;
      x.fillStyle = (i + j) % 2 ? '#5f8f4f' : '#659855'; x.fillRect(px, py, 16, 16);
      if ((i * 7 + j * 3) % 4 === 0) { x.fillStyle = '#7aae62'; x.fillRect(px + 4 + (i % 3) * 3, py + 5, 1, 3); x.fillRect(px + 6 + (i % 3) * 3, py + 6, 1, 2); }
    }
    x.restore();
    // 모래 점묘
    for (let k = 0; k < 140; k++) {
      const a = k * 2.399, rr = 1 - (k % 5) * 0.012;
      x.fillStyle = k % 2 ? '#c8b07a' : '#e8d8a4';
      x.fillRect(Math.round(I.cx + Math.cos(a) * I.rx * rr), Math.round(I.cy + Math.sin(a) * I.ry * rr), 2, 1);
    }
    // 야자수 몇 그루 (장식)
    for (const [tx, ty] of [[150, 250], [222, 410], [120, 400]]) {
      x.fillStyle = 'rgba(0,0,0,0.18)'; x.beginPath(); x.ellipse(tx + 3, ty + 2, 9, 3, 0, 0, 6.28); x.fill();
      x.fillStyle = '#8a6a44'; x.fillRect(tx, ty - 14, 3, 15);
      x.fillStyle = '#3f7a3a'; x.fillRect(tx - 7, ty - 17, 17, 3); x.fillRect(tx - 3, ty - 20, 9, 3); x.fillRect(tx - 9, ty - 14, 4, 2); x.fillRect(tx + 8, ty - 14, 4, 2);
    }
  }
  // 시가지: 아스팔트 도로 + 차선 + 보도
  function paintCity(x, st) {
    const T = 16;
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) {
      const px = AR.x + i * T, py = AR.y + j * T;
      x.fillStyle = (i + j) % 2 ? '#4a4c56' : '#4e505a'; x.fillRect(px, py, T, T);
      if ((i * 13 + j * 7) % 9 === 0) { x.fillStyle = '#44464f'; x.fillRect(px + 5, py + 9, 3, 2); }
    }
    x.fillStyle = 'rgba(240,220,140,0.35)';
    for (let yy = AR.y + 8; yy < AR.y + AR.h; yy += 18) x.fillRect(AR.x + AR.w / 2 - 1, yy, 2, 9);
    for (let xx = AR.x + 8; xx < AR.x + AR.w; xx += 18) { x.fillRect(xx, 344, 9, 2); }
    for (const b of st.buildings || []) { // 보도
      x.fillStyle = '#6a6c74'; x.fillRect(b.x - 5, b.y - 5, b.w + 10, b.h + 10);
      x.fillStyle = '#787a82'; for (let k = b.x - 5; k < b.x + b.w + 5; k += 6) x.fillRect(k, b.y - 5, 1, b.h + 10);
    }
  }
  function paintIce(x, st) {
    const T = 24;
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) {
      const px = AR.x + i * T, py = AR.y + j * T;
      x.fillStyle = (i + j) % 2 ? '#bcdcea' : '#c4e2ee'; x.fillRect(px, py, T, T);
      x.fillStyle = 'rgba(255,255,255,0.35)'; if ((i * 5 + j * 3) % 4 === 0) { x.fillRect(px + 4, py + 6, 8, 1); x.fillRect(px + 6, py + 7, 4, 1); }
      x.fillStyle = 'rgba(90,140,170,0.18)'; if ((i * 7 + j * 11) % 6 === 0) { x.fillRect(px + 12, py + 14, 6, 1); x.fillRect(px + 17, py + 15, 1, 4); }
    }
    const g = x.createRadialGradient(180, 325, 40, 180, 325, 260); g.addColorStop(0, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(60,90,120,0.18)');
    x.fillStyle = g; x.fillRect(AR.x, AR.y, AR.w, AR.h);
  }
  function paintTramp(x, st) {
    const T = 20;
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) { x.fillStyle = (i + j) % 2 ? '#5b8f6a' : '#629870'; x.fillRect(AR.x + i * T, AR.y + j * T, T, T); }
    x.fillStyle = 'rgba(255,255,255,0.05)'; for (let j = 0; j < AR.h; j += 40) x.fillRect(AR.x, AR.y + j, AR.w, 20);
  }
  // 트램펄린 (출렁임 애니메이션)
  function drawPads(ctx, b, time) {
    for (const p of b.stage.pads || []) {
      const since = time - ((b.padT && b.padT.get(p)) ?? -9), w = since >= 0 && since < 0.5 ? Math.sin(since * 25) * (1 - since / 0.5) * 3 : 0;
      ctx.save();
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(p.cx + 3, p.cy + 4, p.r + 6, (p.r + 6) * 0.7, 0, 0, 6.28); ctx.fill();
      ctx.fillStyle = '#3a6ac0'; ctx.beginPath(); ctx.ellipse(p.cx, p.cy, p.r + 6, (p.r + 6) * 0.7, 0, 0, 6.28); ctx.fill(); // 프레임
      for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28; ctx.fillStyle = k % 2 ? '#f2c94c' : '#ef7a7a'; ctx.fillRect(Math.round(p.cx + Math.cos(a) * (p.r + 3)) - 2, Math.round(p.cy + Math.sin(a) * (p.r + 3) * 0.7) - 2, 4, 4); }
      ctx.fillStyle = '#2a2a3a'; ctx.beginPath(); ctx.ellipse(p.cx, p.cy + w * 0.5, p.r - w, (p.r - w) * 0.7, 0, 0, 6.28); ctx.fill(); // 매트
      ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1;
      for (const rr of [0.35, 0.7]) { ctx.beginPath(); ctx.ellipse(p.cx, p.cy + w * 0.5, (p.r - w) * rr, (p.r - w) * rr * 0.7, 0, 0, 6.28); ctx.stroke(); }
      ctx.restore();
    }
  }
  // 얼음벽 구간 + 크레바스
  function drawIceWalls(ctx, b) {
    for (const s of b.iceSegs) {
      const horiz = s.side === 'top' || s.side === 'bottom';
      const x = horiz ? s.a0 : s.side === 'left' ? AR.x - 6 : AR.x + AR.w - 6;
      const y = horiz ? (s.side === 'top' ? AR.y - 6 : AR.y + AR.h - 6) : s.a0;
      const w = horiz ? s.a1 - s.a0 : 12, h = horiz ? 12 : s.a1 - s.a0;
      if (s.dead) { // 크레바스: 어두운 틈
        const g = horiz ? ctx.createLinearGradient(0, s.side === 'top' ? y + h : y, 0, s.side === 'top' ? y - 4 : y + h + 4) : ctx.createLinearGradient(s.side === 'left' ? x + w : x, 0, s.side === 'left' ? x - 4 : x + w + 4, 0);
        g.addColorStop(0, '#3a5a78'); g.addColorStop(0.4, '#14202e'); g.addColorStop(1, '#05080e');
        ctx.fillStyle = g; ctx.fillRect(x - (horiz ? 0 : 2), y - (horiz ? 2 : 0), w + (horiz ? 0 : 4), h + (horiz ? 4 : 0));
        ctx.fillStyle = '#e8f8ff'; for (let k = 0; k < 4; k++) { const t = (k + 0.5) / 4; ctx.fillRect(Math.round(horiz ? x + w * t : (s.side === 'left' ? x + w - 2 : x)), Math.round(horiz ? (s.side === 'top' ? y + h - 2 : y) : y + h * t), 2, 2); }
        continue;
      }
      ctx.fillStyle = '#9fd0ea'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#d8f2ff'; ctx.fillRect(x + 1, y + 1, w - 2, 2);
      ctx.fillStyle = 'rgba(60,110,150,0.6)'; ctx.fillRect(x, y + h - 1, w, 1); ctx.fillRect(x + w - 1, y, 1, h);
      const cs = s.maxHp - s.hp; // 균열 단계
      ctx.strokeStyle = '#3a6888'; ctx.lineWidth = 1;
      for (let k = 0; k < cs; k++) {
        ctx.beginPath();
        let cx = x + (horiz ? w * (0.25 + 0.25 * k) : 6), cy = y + (horiz ? 6 : h * (0.25 + 0.25 * k));
        ctx.moveTo(cx, cy);
        for (let q = 0; q < 4; q++) { cx += horiz ? ((s.seed + q * 3 + k) % 5 - 2) * 2 : (q % 2 ? 3 : -3); cy += horiz ? (q % 2 ? 3 : -3) : ((s.seed + q * 3 + k) % 5 - 2) * 2; ctx.lineTo(cx, cy); }
        ctx.stroke();
      }
    }
  }
  // 볼풀 바닥: 부드러운 매트 + 테두리 쿠션
  function paintPit(x, st) {
    const T = 20;
    for (let j = 0; j * T < AR.h; j++) for (let i = 0; i * T < AR.w; i++) {
      x.fillStyle = (i + j) % 2 ? '#5a6fa0' : '#6078a8'; x.fillRect(AR.x + i * T, AR.y + j * T, T, T);
    }
    x.fillStyle = 'rgba(255,255,255,0.06)'; for (let i = 0; i < AR.w; i += 40) x.fillRect(AR.x + i, AR.y, 20, AR.h);
    const cush = ['#f2c94c', '#ef7a7a', '#7fd38a', '#6fa8f0'];
    for (let i = 0; i < AR.w; i += 28) { x.fillStyle = cush[(i / 28) % 4]; x.fillRect(AR.x + i, AR.y, 26, 4); x.fillRect(AR.x + i, AR.y + AR.h - 4, 26, 4); }
    for (let j = 0; j < AR.h; j += 28) { x.fillStyle = cush[(j / 28 + 2) % 4]; x.fillRect(AR.x, AR.y + j, 4, 26); x.fillRect(AR.x + AR.w - 4, AR.y + j, 4, 26); }
  }
  function drawBalls(ctx, balls) {
    for (const b of balls) {
      const z = b.z || 0, x = Math.round(b.x), y = Math.round(b.y - z);
      ctx.fillStyle = 'rgba(0,0,0,0.22)'; ctx.fillRect(Math.round(b.x) - b.r + 1, Math.round(b.y) + b.r - 2, b.r * 2 - 2, 2);
      ctx.fillStyle = Sprites.shade(b.color, 0.7); ctx.beginPath(); ctx.arc(x, y, b.r, 0, 6.28); ctx.fill();
      ctx.fillStyle = b.color; ctx.beginPath(); ctx.arc(x - 0.6, y - 0.6, b.r - 1.2, 0, 6.28); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(x - 3, y - 3, 2, 2);
    }
  }
  // 캡슐 내부: 위 빨강 / 아래 흰색 / 가운데 띠와 버튼 (현재 반지름 R)
  function drawCapsule(ctx, C, R, R0, warnR, time) { capsuleBody(ctx, C, R, R0); capsuleRing(ctx, C, R, warnR, time); }
  function capsuleBody(ctx, C, R, R0) { // 몬스터볼 바닥·벽 (R 이 같으면 같은 그림 → 직접 플레이는 캐시, js/direct.js)
    ctx.save();
    // 닫힌 영역 (원래 반지름 ~ 현재 반지름)
    ctx.beginPath(); ctx.arc(C.cx, C.cy, R0 + 6, 0, 6.28); ctx.fillStyle = '#2a2632'; ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(C.cx, C.cy, R0 + 6, 0, 6.28); ctx.clip();
    ctx.strokeStyle = 'rgba(255,255,255,0.04)'; ctx.lineWidth = 3;
    for (let k = -R0 * 2; k < R0 * 2; k += 12) { ctx.beginPath(); ctx.moveTo(C.cx + k, C.cy - R0 - 6); ctx.lineTo(C.cx + k + R0, C.cy + R0 + 6); ctx.stroke(); }
    ctx.restore();
    ctx.beginPath(); ctx.arc(C.cx, C.cy, R, 0, 6.28); ctx.clip();
    ctx.fillStyle = '#c8605c'; ctx.fillRect(C.cx - R, C.cy - R, R * 2, R);
    ctx.fillStyle = '#e8e2d8'; ctx.fillRect(C.cx - R, C.cy, R * 2, R);
    // 은은한 타일 무늬
    for (let j = -R; j < R; j += 16) for (let i = -R; i < R; i += 16) { if (((i + j) / 16) % 2) { ctx.fillStyle = j < 0 ? 'rgba(0,0,0,0.05)' : 'rgba(0,0,0,0.035)'; ctx.fillRect(C.cx + i, C.cy + j, 16, 16); } }
    // 곡면 하이라이트
    const hg = ctx.createRadialGradient(C.cx - R * 0.4, C.cy - R * 0.5, 0, C.cx - R * 0.4, C.cy - R * 0.5, R * 0.9);
    hg.addColorStop(0, 'rgba(255,255,255,0.16)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hg; ctx.fillRect(C.cx - R, C.cy - R, R * 2, R * 2);
    // 가운데 띠 + 버튼 (장식, 통과 가능)
    ctx.fillStyle = '#34303c'; ctx.fillRect(C.cx - R, C.cy - 5, R * 2, 10);
    ctx.fillStyle = '#34303c'; ctx.beginPath(); ctx.arc(C.cx, C.cy, 20, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#f4f0ea'; ctx.beginPath(); ctx.arc(C.cx, C.cy, 13, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#d8d2c8'; ctx.beginPath(); ctx.arc(C.cx, C.cy, 7, 0, 6.28); ctx.fill();
    ctx.restore();
    // 벽
    ctx.save();
    ctx.strokeStyle = '#2a2632'; ctx.lineWidth = 6; ctx.beginPath(); ctx.arc(C.cx, C.cy, R + 3, 0, 6.28); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(C.cx, C.cy, R, 0, 6.28); ctx.stroke();
    ctx.restore();
  }
  function capsuleRing(ctx, C, R, warnR, time) { // 축소 예고 링 (깜박임)
    ctx.save();
    if (warnR < R - 1) {
      ctx.globalAlpha = 0.35 + 0.15 * Math.sin(time * 4); ctx.strokeStyle = '#ffb0a0'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(C.cx, C.cy, warnR, 0, 6.28); ctx.stroke();
    }
    ctx.restore();
  }
  // 물결 애니메이션 (물 구역만)
  const glints = Array.from({ length: 70 }, (_, i) => ({ x: AR.x + ((i * 97) % AR.w), y: AR.y + ((i * 61 + (i % 7) * 13) % AR.h), ph: i * 1.7 }));
  function drawWater(ctx, b) {
    const I = b.stage.island; if (!I) return;
    ctx.save();
    ctx.beginPath(); ctx.rect(AR.x, AR.y, AR.w, AR.h); ctx.ellipse(I.cx, I.cy, I.rx + I.sand * 0.4, I.ry + I.sand * 0.4, 0, 0, 6.28); ctx.clip('evenodd');
    for (const g of glints) {
      const a = 0.18 + 0.18 * Math.sin(b.time * 1.6 + g.ph);
      const ox = Math.sin(b.time * 0.8 + g.ph) * 3;
      ctx.globalAlpha = a; ctx.fillStyle = '#d8f4ff'; ctx.fillRect(Math.round(g.x + ox), g.y, 5, 1); ctx.fillRect(Math.round(g.x + ox + 2), g.y - 1, 2, 1);
    }
    // 해안 물보라
    for (let k = 0; k < 2; k++) {
      const s = 1 + ((b.time * 0.25 + k * 0.5) % 1) * 0.08;
      ctx.globalAlpha = 0.35 * (1 - ((b.time * 0.25 + k * 0.5) % 1)); ctx.strokeStyle = '#eaf8ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(I.cx, I.cy, (I.rx + I.sand * 0.4) * s, (I.ry + I.sand * 0.4) * s, 0, 0, 6.28); ctx.stroke();
    }
    ctx.restore();
  }
  const WALL = ['#b88a6a', '#8a9ab0', '#c8b088'], ROOF = ['#7a4a3a', '#4a5a70', '#8a6a4a'];
  function drawRubble(ctx, b) {
    ctx.fillStyle = 'rgba(40,36,34,0.35)'; ctx.fillRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
    for (const [rx, ry, w, h, c] of b.rubble) { ctx.fillStyle = ['#8a7e70', '#a69a88', '#6a6058'][c]; ctx.fillRect(Math.round(rx - w / 2), Math.round(ry - h / 2), Math.round(w), Math.round(h)); }
  }
  function drawBuilding(ctx, b) {
    if (b.draw) return b.draw(ctx, b); // 임시 지형 (지반 격파 암반 등) 커스텀 그리기
    const H = 14, s = b.style % 3, j = b.hitT > 0 ? Math.round(rand(-1, 1)) : 0;
    const x = b.x + j, y = b.y;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + 4, y + 4, b.w, b.h);
    // 지붕
    ctx.fillStyle = ROOF[s]; ctx.fillRect(x, y - H, b.w, b.h);
    ctx.fillStyle = Sprites.shade(ROOF[s], 0.85); for (let yy = y - H + 3; yy < y - H + b.h; yy += 5) ctx.fillRect(x, yy, b.w, 1);
    ctx.fillStyle = Sprites.shade(ROOF[s], 1.25); ctx.fillRect(x, y - H, b.w, 2);
    // 전면 벽 + 창문 + 문
    ctx.fillStyle = WALL[s]; ctx.fillRect(x, y + b.h - H, b.w, H);
    ctx.fillStyle = Sprites.shade(WALL[s], 0.75); ctx.fillRect(x, y + b.h - 1, b.w, 1);
    const n = Math.floor((b.w - 6) / 9);
    for (let k = 0; k < n; k++) {
      const wx = x + 5 + k * 9;
      if (k === Math.floor(n / 2)) { ctx.fillStyle = '#4a3a30'; ctx.fillRect(wx, y + b.h - 9, 5, 8); continue; }
      ctx.fillStyle = b.windows[k % 12] ? '#ffe8a0' : '#3a4250'; ctx.fillRect(wx, y + b.h - 11, 5, 5);
      ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(wx, y + b.h - 11, 5, 1);
    }
    // 균열 (체력에 따라 단계적으로)
    const r = b.hp / b.maxHp, stage = r > 0.75 ? 0 : r > 0.5 ? 1 : r > 0.25 ? 2 : 3;
    ctx.strokeStyle = 'rgba(30,24,26,0.85)'; ctx.lineWidth = 1;
    for (let k = 0; k < stage; k++) for (const pts of b.cracks[k]) {
      ctx.beginPath(); pts.forEach(([px, py], i) => i ? ctx.lineTo(px + j, py) : ctx.moveTo(px + j, py)); ctx.stroke();
    }
    if (stage >= 3) { ctx.fillStyle = 'rgba(30,24,26,0.5)'; ctx.fillRect(x + 3, y - H + 2, 4, 3); ctx.fillRect(x + b.w - 9, y + 4, 5, 3); }
  }
  // 산소 게이지
  function drawO2(ctx, u, x, y) {
    if (u.o2 == null || u.dead) return;
    const r = clamp(u.o2 / u.o2Max, 0, 1), top = Math.round(y - 57);
    ctx.save();
    ctx.globalAlpha = 0.9; ctx.fillStyle = 'rgba(18,16,28,0.8)'; ctx.fillRect(x - 15, top, 30, 6);
    ctx.fillStyle = r > 0.3 ? '#7fd0ff' : '#ff9a8a'; ctx.fillRect(x - 9, top + 2, 22 * r, 2);
    ctx.strokeStyle = '#d8f4ff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x - 12, top + 3, 2, 0, 6.28); ctx.stroke();
    ctx.restore();
  }
  function thumb(stageId) {
    const st = STAGE_DEFS[stageId], f = makeFloor(stageId);
    const c = document.createElement('canvas'); c.width = 112; c.height = 136;
    const x = c.getContext('2d');
    const tmp = document.createElement('canvas'); tmp.width = W; tmp.height = H;
    const t = tmp.getContext('2d'); t.drawImage(f, 0, 0);
    (st.buildings || []).forEach((b, i) => drawBuilding(t, makeBuilding(b, i)));
    if (st.circle && !st.circle.hidden) drawCapsule(t, st.circle, st.circle.r0, st.circle.r0, st.circle.r0, 0);
    if (st.iceWalls || st.pads) { const fake = new Battle(CHARACTERS[0], CHARACTERS[1], {}, stageId); if (st.iceWalls) drawIceWalls(t, fake); if (st.pads) drawPads(t, fake, 0); }
    if (STAGE_HOOKS.some(h => h.drawUnder && h.match(st))) { const fake = new Battle(CHARACTERS[0], CHARACTERS[1], {}, stageId); for (const h of STAGE_HOOKS) h.drawUnder && h.drawUnder(t, fake, true); }
    if (st.balls) { const fake = new Battle(CHARACTERS[0], CHARACTERS[1], {}, stageId); drawBalls(t, fake.balls); }
    x.imageSmoothingEnabled = true; x.drawImage(tmp, AR.x, AR.y, AR.w, AR.h, 0, 0, 112, 136);
    return c.toDataURL();
  }

  const glowCache = {};
  function glowSprite(color) {
    if (glowCache[color]) return glowCache[color];
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, color + 'b0'); g.addColorStop(0.4, color + '48'); g.addColorStop(1, color + '00');
    x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    return (glowCache[color] = c);
  }
  // 부드러운 발광 (가산 혼합)
  function glowAt(ctx, x, y, r, color, a) {
    if (a <= 0 || r <= 0) return;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = Math.min(1, a);
    ctx.drawImage(glowSprite(color), x - r, y - r * 0.85, r * 2, r * 1.7); ctx.restore();
  }

  function drawStatusIcons(ctx, u, b, x, y) {
    if (!u.statuses.length) return;
    ctx.save();
    ctx.font = 'bold 8px "Galmuri11", "Malgun Gothic", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const items = u.statuses.map(s => { const d = STATUS_DEFS[s.id]; return { s, d, w: Math.ceil(ctx.measureText(d.name).width) + 7 }; });
    const total = items.reduce((a, i) => a + i.w + 2, -2);
    let cx = Math.round(x - total / 2);
    const top = Math.round(y - 70);
    for (const { s, d, w } of items) {
      const blink = s.t < 0.6 ? 0.55 + 0.45 * Math.cos(s.t * 10) ** 2 : 1; // 만료 직전 부드럽게 깜빡
      ctx.globalAlpha = 0.85 * blink; ctx.fillStyle = 'rgba(18,16,28,0.85)'; ctx.fillRect(cx, top, w, 11);
      ctx.globalAlpha = blink; ctx.strokeStyle = d.color; ctx.lineWidth = 1; ctx.strokeRect(cx + 0.5, top + 0.5, w - 1, 10);
      ctx.fillStyle = d.color; ctx.fillText(d.name, cx + w / 2, top + 5.5);
      ctx.globalAlpha = 0.9; ctx.fillRect(cx + 1, top + 12, Math.max(0, (w - 2) * clamp(s.t / s.dur, 0, 1)), 1.5);
      cx += w + 2;
    }
    ctx.restore();
  }

  function drawUnit(ctx, u, b) {
    if (u.hidden || u.def.noDraw || u.syIn) return; // syIn: 백병원 안에 있음 (js/simyoung.js)
    if (u.def.spellCharge && !u.dead && u.mCharge > 0.02) { // 마법 충전 표시: 머리 위 도트 5칸
      const k = u.mCharge / u.def.spellCharge.cap, n = Math.ceil(k * 5), x0 = Math.round(u.x) - 12, y0 = Math.round(u.y) - 58, full = k >= 1 && Math.floor(b.time * 8) % 2;
      ctx.fillStyle = '#2a1a3a'; ctx.fillRect(x0 - 1, y0 - 1, 26, 5);
      for (let i = 0; i < 5; i++) { ctx.fillStyle = i < n ? (full ? '#ffffff' : i >= 3 ? '#ffd060' : '#ff9a3a') : '#4a3a5a'; ctx.fillRect(x0 + i * 5, y0, 4, 3); }
    }
    let fdef = u.fdef; // 오니화/변신 스프라이트
    const PZ = u.form ? u.form.poses : u.def.poses; // 상황별 스프라이트 (오리 등)
    if (PZ && !u.dead) { const k = u.air && u.air.fly ? 'fly' : u.poseT > 0 ? u.pose : u.flash > 0.05 ? 'hurt' : (u.zone && u.zone.splash && !u.air) ? 'swim' : null; if (k && PZ[k]) fdef = PZ[k]; }
    if (u.def.pickPose && PZ) { const k = u.def.pickPose(u, b); if (k && PZ[k]) fdef = PZ[k]; } // 캐릭터별 그림 고르기 (아오오니: 보는 방향·추적·내리치기, 화면 전용)
    const LIE = window.AOONI && AOONI.lieOf(u); // 아오오니 옷장에서 붙잡혔다 기절: 뒷모습을 옆으로 눕힘 (화면 전용)
    if (LIE) fdef = u.fdef; // 상황별 그림 대신 기본(변신 중이면 변신) 그림의 뒷모습
    let s = Sprites.get(fdef);
    const TB = u.air && u.air.tumble; // 공중에서 굴러감: 앞/뒷모습 번갈아
    const SPF = b.bey && !u.dead ? [[0, 1], [1, 1], [1, -1], [0, -1]][(Math.floor(b.time * 10) + u.team * 2 + (u.slot || 0)) % 4] : u.jkSpin != null && !u.dead ? [[0, 1], [1, 1], [1, -1], [0, -1]][Math.min(3, Math.floor(u.jkSpin * 4))] : u.slSpin != null && !u.dead ? [[0, 1], [1, 1], [1, -1], [0, -1]][Math.floor(u.slSpin) % 4] : null // 잭오랜턴 스텝: 같은 프레임 순환으로 한 바퀴 (u.jkSpin = 진행도 0..1) // 메탈 팽이: 앞·오른쪽 → 뒤·오른쪽 → 뒤·왼쪽 → 앞·왼쪽 프레임 순환 (10fps)
    const wantBack = LIE ? true : SPF ? !!SPF[0] : TB ? Math.floor(u.air.t * 10) % 2 === 1 : u.lookUp;
    if (s.back && wantBack) s = s.back; // 상대보다 아래에 있으면 뒷모습
    const sx = spriteSX(u.def, !!(s.back === undefined && wantBack && Sprites.get(fdef).back), SPF ? SPF[1] : u.facing);
    let alpha = 1;
    if (u.spirit) alpha = 0.5 + 0.08 * Math.sin(b.time * 6); // 혼령: 반투명
    if (u.buff('invis')) alpha = 0.35;
    if (u.dead) alpha = Math.max(0, 1 - u.deadT / 1.2);
    const F = u.fallen; // 크레바스 추락 애니메이션
    let fk = 1, fox = 0, foy = 0;
    if (F) {
      const n = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] }[F.side] || [0, 0]; // 'hole' = 제자리 추락
      const p = Math.min(1, u.deadT * 3); fox = n[0] * 20 * easeOut(p); foy = n[1] * 20 * easeOut(p);
      fk = Math.max(0, 1 - Math.max(0, u.deadT - 0.15) / 1.1); alpha = Math.min(1, fk * 1.4);
    }
    const z = b.airZ(u) + (u.jkLiftZ || 0), zk = 1 + b.airZ(u) / 110; // 공중 높이 (jkLiftZ: 잭오랜턴 띄워베기 — 그림 높이만, 크기는 그대로)
    const stone = !!u.status('petrify');
    const frozen = stone || u.blocked('blocksMove');
    const bob = stone ? 0 : u.moving ? Math.abs(Math.sin(u.walk)) * -2 : Math.sin(b.time * 3 + u.team) * 0.6;
    const jx = u.status('paralysis') && u.blocked('blocksAct') ? rand(-1, 1) : 0; // 마비 경련
    const rage = u.buff('rage');
    if (rage && !u.dead && !b._topPass) glowAt(ctx, u.x, u.y - 20, 30 + Math.sin(b.time * 8) * 3, '#ff6a4a', 0.35);
    const x = u.x + u.kx + fox, y = u.y + u.ky + foy;
    // 그림자 & 팀 링 (공중이면 그림자가 작아지고 분리됨)
    if (!F && !b._topPass) {
      const sk = Math.max(0.15, 1 - z / 70); // 높은 점프(>60px)에서도 음수 반경 방지
      ctx.globalAlpha = 0.35 * alpha * sk; ctx.fillStyle = '#000';
      const zs = u.size; ctx.beginPath(); ctx.ellipse(x, y + 2, 14 * sk * zs, 5 * sk * zs, 0, 0, 6.28); ctx.fill();
      ctx.globalAlpha = 0.75 * alpha * sk; ctx.strokeStyle = TEAM_COL[u.team]; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.ellipse(x, y + 2, 16 * sk * zs, 6 * sk * zs, 0, 0, 6.28); ctx.stroke();
    }
    if (!F && !u.dead && !b._topPass && !b._v3dStand) {
      const dodging = (u.action && u.action.type === 'arRoll') || u.jkSpin != null || (u.def.id === 'dio' && u.air && u.air.fling); // 회피 동작: 구르기·스텝·몽키 점프
      if (dodging && b.visualTime - (u._ghT ?? -9) >= 0.05) { u._ghT = b.visualTime; (b._ghosts || (b._ghosts = [])).push({ x, y: y - z, s, sx, zk, fr: 0, t: b.visualTime, col: u.team ? '#ffb0b0' : '#a8ccff' }); }
    }
    ctx.globalAlpha = alpha;
    ctx.save();
    const LG = lungeOff(u); // 박치기 등 몸 전체가 앞으로 쏠리는 근접 공격 연출
    ctx.translate(Math.round(x + jx + LG.x), Math.round(y + bob - z + LG.y)); if (LG.r) ctx.rotate(LG.r);
    if (zk !== 1) ctx.scale(zk, zk);
    if (u.shrinkK && u.shrinkK !== 1) ctx.scale(u.shrinkK, u.shrinkK); // 수축
    if (u.spinT > 0) ctx.scale(Math.cos(u.spinT * 14) || 0.05, 1); // 에너미 컨트롤러: 제자리 한 바퀴
    if (u.jkSpin != null && !u.dead && !b.bey) ctx.scale(0.45 + 0.55 * Math.abs(Math.sin(u.jkSpin * Math.PI * 4)), 1); // 잭오랜턴 스텝: 프레임이 바뀌는 순간 가장 얇게 (회전감)
    if (u.wiggle) ctx.rotate(Math.sin(b.time * 28) * 0.28); // 크레인에 매달림: 바둥바둥
    // 피격 반동은 스프라이트에만 적용: 발 위치와 충돌 범위는 그대로다.
    if (u.recoil && !stone && !F) {
      const r = u.recoil, p = r.t / r.dur;
      const k = Math.cos(p * Math.PI * 2.5) * (1 - p) * r.strength;
      ctx.translate(0, -20); ctx.scale(1 + k, 1 - k * 0.7);
      ctx.rotate(-r.dir * k * 0.45); ctx.translate(0, 20);
    }
    if (u._lean > 0 && !stone && !F && !u.dead) { const w = u._lean; ctx.rotate(-(u._leanDir || 1) * 0.18 * w); ctx.scale(1 + 0.06 * w, 1 - 0.08 * w); } // 피구 던지기 준비: 뒤로 젖히며 움츠림 (js/dodge.js, 그리기 전용)
    if (u.sq && !stone && !F && !u.dead) { // 튕김 스쿼시 & 스트레치: 부딪힌 방향으로 크게 눌렸다가 반대로 늘어나고 한 번 더 출렁이며 복귀 (발 기준, 화면 시간 0.22초)
      const p = (b.visualTime - u.sq.t) / 0.22;
      if (p >= 0 && p < 1) { const k = Math.cos(p * Math.PI * 2.5) * (1 - p) ** 1.3 * u.sq.k; if (u.sq.h) ctx.scale(1 - k, 1 + k); else ctx.scale(1 + k, 1 - k); }
      else u.sq = null;
    }
    if (u.action && u.action.chargeTell) {
      const k = 1 - clamp(u.action.t / 0.22, 0, 1);
      ctx.scale(1 + 0.08 * k, 1 - 0.08 * k); ctx.rotate(u.facing * 0.1 * k);
    }
    if (F) { ctx.translate(0, -18); ctx.scale(fk, fk); ctx.rotate(u.deadT * 7); ctx.translate(0, 18); }
    let rot = 0;
    if (u.swing > 0 && !frozen) rot = Math.sin((u.swing / 0.2) * Math.PI) * 0.25;
    if (u.dead && !F) rot = Math.min(1, u.deadT * 3) * 1.4;
    if (u.air && u.air.spin) rot = u.air.t * 16; // 튕겨나가며 회전
    if (TB) rot = 1.25 + Math.sin(u.air.t * 18) * 0.35; // 눕혀진 채 빙글빙글
    const kn = !u.dead && u.statuses.find(s => s.knock); // 넘어짐 (충격파 기절)
    if (kn) { const el = kn.dur - kn.t, up = kn.t; rot = (u.knockSide || 1) * sx * Math.PI / 2 * Math.min(1, el * 8, up * 6); ctx.translate(0, -2); }
    const SLL = u.slLie && !u.dead && !kn ? s.dh * 0.4 : 0; if (SLL) { rot = u.slLie * sx * Math.PI / 2; ctx.translate(0, -SLL); } // 슬래셔 광속돌진: 몸 가운데를 축으로 눕힘 (u.slLie = 머리 방향 ±1, js/slasher.js)
    if (LIE && !kn) { const st = LIE, el = st.dur - st.t, up = st.t; rot = st.aoLie * sx * Math.PI / 2 * Math.min(1, el * 8, up * 6); ctx.translate(0, -2); } // 옆으로 누움 (아오오니 반대쪽으로), 끝날 때 일어남
    const XF = LIE ? null : u.def.drawXform || (u.pose === 'slam' && u.poseT > 0 && window.AOONI ? AOONI.slamXf : null); // 흡수한 지면 내리치기(슈르프): 그림은 그대로, 아오오니 동작만
    ctx.scale(XF ? XF(ctx, u, b, sx) : sx, 1); // 캐릭터별 위치·변형 애니메이션 (화면 전용)
    ctx.rotate(rot); if (SLL) ctx.translate(0, SLL);
    const fr = u.moving && !stone ? Math.floor(u.walk * s.fps / 6) : 0;
    if (u.def.drawUnder && !u.dead) u.def.drawUnder(ctx, u, b, s); // 캐릭터별 몸 뒤 장식 (브로리 오라 등)
    const hamOn = u.def.hammer && !stageHolds(b, u); // 야구장 타석: 해머를 방망이처럼 손에 듦 (baseball.js drawBat)
    if (hamOn && u.lookUp) drawHammer(ctx, u, b);
    if (!u.dead) for (const st of u.statuses) { const d = STATUS_DEFS[st.id]; if (d && d.drawUnder) { ctx.save(); try { d.drawUnder(ctx, u, b, s, fr, alpha); } finally { ctx.restore(); } } } // 상태이상 몸 뒤 연출 (감전 섬광 등, 그리기 전용)
    Sprites.draw(ctx, s, fr, false);
    if (hamOn && !u.lookUp) drawHammer(ctx, u, b);
    for (const st of u.statuses) { // 상태이상 덧칠
      const d = STATUS_DEFS[st.id];
      if (d && d.tint) { ctx.globalAlpha = alpha * (d.tintA || 0.25) * (st.id === 'petrify' ? 1 : 0.8 + 0.2 * Math.sin(b.time * 5)); Sprites.drawTint(ctx, s, fr, d.tint); }
      if (d && d.drawOver && !u.dead) { ctx.save(); try { d.drawOver(ctx, u, b, s, fr, alpha); } finally { ctx.restore(); } } // 상태이상 몸 위 연출 (그리기 전용)
    }
    ctx.globalAlpha = alpha;
    if (u.flash > 0) { // 피격 플래시: 처음 ~2프레임은 선명한 흰색, 그 뒤 짧게 색 잔광 (약점 주황·저항 하늘·치명타 노랑·보호막 연하늘·보통 빨강)
      const k = Math.min(1, u.flash / 0.12);
      if (k > 0.7) { ctx.globalAlpha = alpha; Sprites.draw(ctx, s, fr, true); }
      else { ctx.globalAlpha = alpha * (k / 0.7) * 0.55; Sprites.drawTint(ctx, s, fr, (u.flashCol && b.time - (u.flashAt || 0) < 0.2) ? u.flashCol : '#ff5a5a'); }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
    if (!u.dead && u.buff('hexCurse')) drawHexagram(ctx, x, y - z, b.time);
    if (u.wSwing && !u.dead && !stone && !(b._flatSwing && swingPose(u))) drawWeaponSwing(ctx, u, x + jx + LG.x, y + bob - z - 20 * zk + LG.y); // _flatSwing: 직접 플레이는 바닥 쪽으로 눕혀 따로 그림 (js/direct.js)
    if (u.dead) return;
    if (u.buff('shield')) {
      const sh = u.buff('shield'), a = Math.min(1, sh.t * 2);
      ctx.globalAlpha = 0.18 * a; ctx.fillStyle = '#bfe3ff';
      ctx.beginPath(); ctx.ellipse(x, y - 20, 24, 28, 0, 0, 6.28); ctx.fill();
      ctx.globalAlpha = (0.5 + Math.sin(b.time * 6) * 0.15) * a; ctx.strokeStyle = '#d8efff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (u.buff('slow')) { ctx.fillStyle = '#9fd0ff'; ctx.globalAlpha = 0.6; ctx.fillRect(x - 10, y - 1, 20, 2); ctx.globalAlpha = 1; }
    drawStatusIcons(ctx, u, b, x, y);
    if (u.status('stun')) {
      for (let i = 0; i < 3; i++) {
        const a = b.time * 5 + i * 2.09;
        ctx.fillStyle = '#ffe27a'; ctx.fillRect(Math.round(x + Math.cos(a) * 10) - 1, Math.round(y - 54 + Math.sin(a) * 3) - 1, 3, 3);
      }
    }
    // 스킬 쿨다운 미니바
  }

  function drawTele(ctx, t) {
    const p = clamp(t.t / t.dur, 0, 1), ready = p * p;
    ctx.save();
    ctx.fillStyle = t.color; ctx.strokeStyle = t.color; ctx.lineJoin = 'round';
    if (t.type === 'circle') {
      ctx.translate(t.x, t.y); ctx.scale(1, 0.7);
      const r = Math.max(0.01, t.r), g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, 'transparent'); g.addColorStop(0.68, t.color); g.addColorStop(1, t.color);
      ctx.globalAlpha = 0.09 + ready * 0.1; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      // 바깥 경계는 고정, 내부 수렴 링과 시계 방향 게이지로 발동 시점을 표시.
      ctx.globalAlpha = 0.45; ctx.strokeStyle = '#101725'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.65; ctx.strokeStyle = t.color; ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 0.9; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.3 + ready * 0.35; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, 0, r * (1 - p * 0.76), 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 12; i++) {
        const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a), tick = i % 3 === 0 ? 8 : 4;
        ctx.globalAlpha = i / 12 <= p ? 0.9 : 0.25;
        ctx.beginPath(); ctx.moveTo(c * (r - tick), s * (r - tick)); ctx.lineTo(c * r, s * r); ctx.stroke();
      }
      ctx.strokeStyle = '#fff4d8'; ctx.globalAlpha = 0.5 + ready * 0.4;
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + p * 0.8, rr = r * 0.65;
        ctx.beginPath(); ctx.arc(0, 0, rr, a, a + 0.35); ctx.stroke();
      }
      ctx.lineWidth = 1.5; const cross = Math.min(8, r * 0.2);
      ctx.beginPath(); ctx.moveTo(-cross, 0); ctx.lineTo(cross, 0); ctx.moveTo(0, -cross); ctx.lineTo(0, cross); ctx.stroke();
    } else if (t.type === 'line') {
      const a = Math.atan2(t.y2 - t.y1, t.x2 - t.x1), L = Math.hypot(t.x2 - t.x1, t.y2 - t.y1);
      if (L < 0.01) { ctx.restore(); return; }
      ctx.translate(t.x1, t.y1); ctx.rotate(a);
      ctx.beginPath(); ctx.rect(0, -t.w / 2, L, t.w); ctx.clip();
      ctx.globalAlpha = 0.2; ctx.fillStyle = '#0c1424'; ctx.fillRect(0, -t.w / 2, L, t.w);
      const g = ctx.createLinearGradient(0, -t.w / 2, 0, t.w / 2);
      g.addColorStop(0, t.color); g.addColorStop(0.35, 'transparent'); g.addColorStop(0.65, 'transparent'); g.addColorStop(1, t.color);
      ctx.globalAlpha = 0.25 + ready * 0.2; ctx.fillStyle = g; ctx.fillRect(0, -t.w / 2, L, t.w);
      ctx.strokeStyle = t.color; ctx.globalAlpha = 0.8; ctx.lineWidth = 2;
      ctx.strokeRect(0, -t.w / 2, L, t.w);
      // 흐르는 화살표와 진행 띠는 예고 범위 안쪽에만 그린다.
      ctx.lineWidth = 1.5; ctx.globalAlpha = 0.45 + ready * 0.45;
      const wing = Math.min(5, t.w * 0.32);
      for (let i = 0; i < Math.ceil(L / 28); i++) {
        const x = (i * 28 + p * 56) % L;
        ctx.beginPath(); ctx.moveTo(x - wing, -wing); ctx.lineTo(x, 0); ctx.lineTo(x - wing, wing); ctx.stroke();
      }
      ctx.globalAlpha = 0.12 + ready * 0.12; ctx.fillStyle = t.color;
      ctx.fillRect(0, -t.w / 2, L * p, t.w);
      ctx.globalAlpha = 0.8; ctx.strokeStyle = '#fff5dc'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(L * p, -t.w / 2); ctx.lineTo(L * p, t.w / 2); ctx.stroke();
      ctx.globalAlpha = 0.4; ctx.setLineDash([3, 8]); ctx.lineDashOffset = -p * 22;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L, 0); ctx.stroke();
    } else if (t.type === 'fan') {
      ctx.translate(t.x, t.y); ctx.rotate(t.a);
      const r = Math.max(0.01, t.len), half = t.spread / 2;
      const sector = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, -half, half); ctx.closePath(); };
      sector(); ctx.globalAlpha = 0.13 + ready * 0.1; ctx.fill();
      ctx.globalAlpha = 0.8; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.save(); ctx.clip();
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, 'transparent'); g.addColorStop(0.75, 'transparent'); g.addColorStop(1, t.color);
      ctx.globalAlpha = 0.25; ctx.fillStyle = g; ctx.fillRect(-r, -r, r * 2, r * 2);
      ctx.lineWidth = 1; ctx.setLineDash([4, 6]); ctx.lineDashOffset = -p * 22;
      ctx.globalAlpha = 0.3;
      for (let i = 1; i < 4; i++) {
        const a = -half + t.spread * i / 4;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
      }
      ctx.setLineDash([]);
      for (let i = 0; i < 3; i++) {
        const q = (p * 1.4 + i / 3) % 1;
        ctx.globalAlpha = 0.45 * Math.sin(q * Math.PI); ctx.lineWidth = 1 + q;
        ctx.beginPath(); ctx.arc(0, 0, Math.max(0.01, r * q), -half, half); ctx.stroke();
      }
      ctx.restore(); ctx.strokeStyle = '#fff3d0'; ctx.globalAlpha = 0.85; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, r, -half, -half + t.spread * p); ctx.stroke();
    }
    ctx.restore();
  }

  // 전투 판정과 분리된 다층 파동: 원래 반경·수명·바닥 투영 비율을 유지한다.
  function drawWave(ctx, f, strong) {
    const p = clamp(f.t / f.dur, 0, 1), fade = (1 - p) ** 1.5;
    const r = Math.max(0.01, f.r0 + (f.r1 - f.r0) * easeOut(p));
    ctx.save(); ctx.translate(f.x, f.y); ctx.scale(1, strong ? 0.7 : 0.75);
    ctx.strokeStyle = f.color;
    if (strong) {
      // 넓은 압력 띠 + 가느다란 백색 선단. 중앙은 비워 유닛이 보이게 한다.
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, 'transparent'); g.addColorStop(0.68, 'transparent');
      g.addColorStop(0.88, f.color); g.addColorStop(1, 'transparent');
      ctx.globalAlpha = 0.24 * fade; ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = strong ? 2 : 1; i >= 0; i--) {
      const q = p - i * (strong ? 0.09 : 0.12);
      if (q < 0) continue;
      const rr = Math.max(0.01, f.r0 + (f.r1 - f.r0) * easeOut(q));
      ctx.globalAlpha = (i ? 0.2 : 0.65) * fade;
      ctx.lineWidth = i ? 1 : strong ? Math.max(1, f.w * (1 - p) * 0.6) : 1.8;
      ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalCompositeOperation = 'lighter'; ctx.strokeStyle = '#fff4df';
    ctx.globalAlpha = (strong ? 0.75 : 0.45) * fade; ctx.lineWidth = 1;
    const count = strong ? 8 : 4;
    for (let i = 0; i < count; i++) {
      const a = i * Math.PI * 2 / count + p * (strong ? 0.25 : 0.7);
      ctx.beginPath(); ctx.arc(0, 0, r, a, a + (strong ? 0.28 : 0.45)); ctx.stroke();
      if (strong && f.r1 >= 32) {
        const d = r + 2, len = Math.min(12, f.r1 * 0.12) * fade;
        ctx.globalAlpha = 0.5 * fade;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        ctx.lineTo(Math.cos(a) * (d + len), Math.sin(a) * (d + len)); ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 끝이 가늘어지는 칼날 리본. 절차적 도형으로 무기 궤적을 선명하게 그린다.
  function bladeRibbon(ctx, r, start, sweep, width, color, alpha) {
    const steps = 18, end = start + sweep;
    ctx.save(); ctx.globalAlpha = alpha; ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const a = start + sweep * i / steps;
      if (i) ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    for (let i = steps; i >= 0; i--) {
      const a = start + sweep * i / steps, rr = r - width * Math.sin(Math.PI * i / steps);
      ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#fff8e8'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, r, start + sweep * 0.3, end); ctx.stroke();
    // 칼끝에 작은 섬광을 두어 공격 방향을 강조한다.
    const x = Math.cos(end) * r, y = Math.sin(end) * r;
    ctx.fillStyle = '#fff8e8'; ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    ctx.restore();
  }

  function drawFx(ctx, f, layer) {
    if (window.BattleVFX && BattleVFX.drawFx(ctx, f, layer)) return;
    const p = f.t / f.dur;
    if (layer === 0 && f.type === 'chargeCue' && !f.u.dead && f.u.action && f.u.action.chargeTell) {
      ctx.save(); ctx.translate(f.u.x, f.u.y - 4); ctx.rotate(f.ang);
      ctx.strokeStyle = f.color; ctx.lineWidth = 2; ctx.globalAlpha = (1 - p) * 0.7;
      for (let i = -1; i <= 1; i++) {
        const x = -42 * (1 - p) - 8, y = i * 13;
        ctx.beginPath(); ctx.moveTo(x - 13, y); ctx.lineTo(x, y * 0.45); ctx.stroke();
      }
      ctx.restore();
    }
    if (layer === 0 && f.type === 'after') {
      const AP = f.def.afterPose && f.def.afterPose(f); // 캐릭터별 잔상 그림 (아오오니: 남길 때 보던 방향)
      let s = Sprites.get(AP ? AP.def : f.def); if (!AP && f.back && s.back) s = s.back;
      ctx.save(); ctx.globalAlpha = (f.a || 0.3) * (1 - p); ctx.translate(Math.round(f.x), Math.round(f.y)); ctx.scale(AP && AP.sx ? AP.sx : spriteSX(f.def, !!(!AP && f.back && s.back === undefined), f.facing), 1);
      Sprites.draw(ctx, s, 0, true); ctx.restore();
    }
    if (layer !== 1) return;
    if (f.t < 0) return;
    ctx.save();
    if (f.type === 'impact') {
      const k = easeOut(Math.min(1, p * 3)), r = (f.tier === 3 ? 60 : f.tier === 2 ? 29 : f.tier === 1 ? 23 : 13) * (0.5 + 0.5 * k);
      ctx.translate(f.x, f.y); ctx.rotate(f.ang);
      ctx.globalAlpha = (1 - p) ** 2; ctx.fillStyle = f.color;
      if (f.element === 'slash') {
        // 공격 방향으로 길게 뻗는 픽셀 칼자국.
        ctx.beginPath(); ctx.moveTo(-r * 1.5, -3); ctx.lineTo(r * 1.5, -1);
        ctx.lineTo(r * 0.5, 4); ctx.lineTo(-r, 2); ctx.closePath(); ctx.fill();
      } else {
        const points = f.tier ? 8 : 6;
        ctx.beginPath();
        for (let i = 0; i < points * 2; i++) {
          const a = i * Math.PI / points, rr = i % 2 ? r * 0.24 : r * (i % 4 ? 0.7 : 1);
          const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = '#fff8df'; ctx.fillRect(-r * 0.4, -2, r * 0.8, 4); ctx.fillRect(-2, -r * 0.35, 4, r * 0.7);
      ctx.strokeStyle = f.color; ctx.lineWidth = f.tier ? 2 : 1;
      for (let i = 0; i < (f.tier ? 7 : 4); i++) {
        const a = i * 2.399, d = r * (0.65 + p * 1.2);
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        ctx.lineTo(Math.cos(a) * (d + r * 0.35 * (1 - p)), Math.sin(a) * (d + r * 0.35 * (1 - p))); ctx.stroke();
      }
    } else if (f.type === 'wallDust') {
      ctx.translate(f.x, f.y - 8); ctx.rotate(f.ang + Math.PI);
      ctx.globalAlpha = 0.25 * (1 - p) ** 2; ctx.fillStyle = f.color;
      for (let i = -2; i <= 2; i++) {
        ctx.beginPath(); ctx.ellipse(8 + easeOut(p) * (20 + Math.abs(i) * 5), i * (5 + p * 17), 9 + p * 15, 6 + p * 8, 0, 0, Math.PI * 2); ctx.fill();
      }
    } else if (f.type === 'glow') {
      const k = easeOut(Math.min(1, p * 2));
      glowAt(ctx, f.x, f.y, f.r * (0.6 + 0.4 * k), f.color, 0.45 * (1 - p) * (1 - p));
    } else if (f.type === 'shock') {
      drawWave(ctx, f, true);
    } else if (f.type === 'streak') {
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      ctx.globalAlpha = 0.4 * (1 - p); ctx.strokeStyle = f.color; ctx.lineWidth = f.w * (1 - p * 0.6);
      ctx.beginPath(); ctx.moveTo(f.x1, f.y1); ctx.lineTo(f.x2, f.y2); ctx.stroke();
      ctx.globalAlpha = 0.5 * (1 - p); ctx.strokeStyle = '#ffffff'; ctx.lineWidth = Math.max(1, f.w * 0.25 * (1 - p));
      ctx.stroke();
    } else if (f.type === 'crescent') {
      const q = clamp(f.t / (f.dur - f.delay), 0, 1), k = easeOut(Math.min(1, q * 1.8));
      ctx.translate(f.x, f.y); ctx.rotate(f.ang); ctx.scale(1, 0.75);
      const r = f.r * (0.8 + 0.3 * k), sweep = 2.6 * k;
      bladeRibbon(ctx, r, -1.3, sweep, r * 0.22, f.color, 0.8 * (1 - q));
      ctx.strokeStyle = f.color; ctx.lineWidth = 1;
      for (let i = 1; i <= 2; i++) {
        ctx.globalAlpha = (0.3 / i) * (1 - q);
        ctx.beginPath(); ctx.arc(0, 0, r * (1 - i * 0.16), -1.3 - i * 0.12, -1.3 + sweep * 0.88); ctx.stroke();
      }
    } else if (f.type === 'bolt') {
      ctx.globalCompositeOperation = 'lighter'; ctx.lineJoin = 'round';
      const a = (1 - p) * (1 - p);
      for (const [w, al, c] of [[6, 0.25, f.color], [2, 0.9, '#ffffff']]) {
        ctx.globalAlpha = al * a; ctx.strokeStyle = c; ctx.lineWidth = w;
        ctx.beginPath(); f.pts.forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.stroke();
      }
      const e = f.pts[f.pts.length - 1]; glowAt(ctx, e[0], e[1], 22, f.color, 0.5 * a);
    } else if (f.type === 'slash') {
      const r = 14 * f.s, sweep = 2.4 * easeOut(Math.min(1, p * 1.6));
      ctx.translate(f.x, f.y); ctx.scale(f.dir > 0 ? 1 : -1, 0.85);
      bladeRibbon(ctx, r, -1.2, sweep, 5 * f.s, f.color, 0.9 * (1 - p));
      ctx.strokeStyle = f.color; ctx.lineWidth = 1; ctx.globalAlpha = 0.3 * (1 - p);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.72, -1.35, -1.2 + sweep * 0.8); ctx.stroke();
    } else if (f.type === 'ring') {
      drawWave(ctx, f, false);
    } else if (f.type === 'pillar') {
      const a = Math.sin(p * Math.PI);
      const g = ctx.createLinearGradient(0, f.y - 120, 0, f.y);
      g.addColorStop(0, 'rgba(255,241,168,0)'); g.addColorStop(1, 'rgba(255,241,168,0.3)');
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = a; ctx.fillStyle = g; ctx.fillRect(f.x - 20, f.y - 120, 40, 122);
      ctx.globalAlpha = a * 0.5; ctx.fillRect(f.x - 7, f.y - 120, 14, 122);
      glowAt(ctx, f.x, f.y - 10, 40, '#fff1a8', 0.4 * a);
    } else if (f.type === 'meteor') {
      const k = easeInOut(p), y = f.y - 160 * (1 - k) - 6, x = f.x + 40 * (1 - k);
      ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
      const tg = ctx.createLinearGradient(x + 40, y - 70, x, y);
      tg.addColorStop(0, 'rgba(255,150,80,0)'); tg.addColorStop(1, 'rgba(255,170,90,0.55)');
      ctx.strokeStyle = tg; ctx.lineWidth = 12; ctx.beginPath(); ctx.moveTo(x + 40, y - 70); ctx.lineTo(x, y); ctx.stroke();
      glowAt(ctx, x, y, 30, '#ff9a4a', 0.6);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1; ctx.fillStyle = '#ff9a5a'; ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.28); ctx.fill();
      ctx.fillStyle = '#ffd38a'; ctx.beginPath(); ctx.arc(x - 1, y - 1, 5, 0, 6.28); ctx.fill();
      ctx.fillStyle = '#fff4d8'; ctx.fillRect(x - 3, y - 3, 3, 3);
      // 그림자 (떨어지는 위치)
      ctx.globalAlpha = 0.25 * k; ctx.fillStyle = '#000'; ctx.beginPath(); ctx.ellipse(f.x, f.y, 14 * k, 5 * k, 0, 0, 6.28); ctx.fill();
    }
    ctx.restore();
  }

  // ── 근접 무기 스프라이트 (무기 공격 때만 휘두름, 충돌 기본 공격엔 없음). 오프스크린 캔버스에 1회 프리렌더
  //  모양: 손잡이(x=0) → 끝(+x) 방향, 세로 중앙 정렬. style: swing(호) / thrust(찌르기)
  const WEAPONS = {
    demonSword: { w: 36, h: 9, style: 'swing', trail: '#ff2a3a', draw(g) { R(g, 0, 3, 7, 3, '#2a1018'); R(g, 1, 4, 5, 1, '#5a1a28'); R(g, 7, 0, 2, 9, '#c8a040'); R(g, 9, 3, 24, 3, '#2a2030'); R(g, 9, 3, 24, 1, '#ff4a5a'); R(g, 9, 5, 24, 1, '#7a1020'); R(g, 33, 4, 2, 1, '#ff8090'); R(g, 11, 4, 18, 1, '#c0102a'); } }, // 루델리안 마검 (핏빛 칼날)
    sword: { w: 34, h: 9, style: 'swing', trail: '#bfe6ff', draw(g) { R(g, 0, 3, 7, 3, '#6a4528'); R(g, 1, 4, 5, 1, '#9a6a3a'); R(g, 7, 0, 2, 9, '#c8a050'); R(g, 9, 3, 22, 3, '#d8e2ec'); R(g, 9, 3, 22, 1, '#ffffff'); R(g, 9, 5, 22, 1, '#8aa0b8'); R(g, 31, 4, 2, 1, '#ffffff'); R(g, 10, 4, 18, 1, '#9fd8ff'); } },
    mace: { w: 28, h: 12, style: 'swing', trail: '#ffe7a0', draw(g) { R(g, 0, 5, 16, 2, '#5a4030'); R(g, 0, 5, 4, 2, '#2c2c34'); R(g, 15, 2, 9, 8, '#8a8f9c'); R(g, 16, 3, 7, 2, '#d0d6e0'); R(g, 18, 0, 3, 12, '#6a707c'); R(g, 24, 4, 3, 4, '#6a707c'); R(g, 19, 5, 2, 2, '#e8c050'); } },
    dagger: { w: 20, h: 7, style: 'swing', trail: '#c8a0ff', fast: true, draw(g) { R(g, 0, 2, 5, 3, '#2a2030'); R(g, 5, 0, 2, 7, '#5a5068'); R(g, 7, 2, 11, 3, '#b0b4cc'); R(g, 7, 2, 11, 1, '#e8eaff'); R(g, 18, 3, 2, 1, '#e8eaff'); R(g, 8, 4, 9, 1, '#6a50a0'); } },
    spear: { w: 60, h: 9, style: 'thrust', trail: '#e0f0ff', draw(g) { R(g, 0, 4, 46, 2, '#8a6038'); R(g, 0, 4, 46, 1, '#b08050'); R(g, 44, 2, 3, 6, '#c8a050'); R(g, 47, 2, 9, 5, '#d8e2ec'); R(g, 56, 3, 3, 3, '#d8e2ec'); R(g, 59, 4, 1, 1, '#ffffff'); R(g, 47, 2, 10, 1, '#ffffff'); R(g, 40, 6, 3, 3, '#c03030'); } },
    axe: { w: 36, h: 22, style: 'swing', trail: '#ff9070', heavy: true, draw(g) { R(g, 0, 10, 32, 3, '#5a3a24'); R(g, 0, 10, 32, 1, '#8a5a34'); R(g, 22, 1, 9, 20, '#7a7e8a'); R(g, 19, 3, 3, 16, '#7a7e8a'); R(g, 31, 4, 3, 14, '#5a5e6a'); R(g, 22, 1, 9, 2, '#d0d4de'); R(g, 18, 4, 1, 14, '#e8ecf4'); R(g, 32, 11, 4, 2, '#7a7e8a'); R(g, 25, 8, 3, 6, '#a02020'); } },
    wireHook: { w: 30, h: 9, style: 'swing', trail: '#ffb060', draw(g) { for (let i = 0; i < 22; i += 2) R(g, i, 4 + (i % 4 ? 0 : 1), 2, 1, '#ffcf8a'); R(g, 22, 2, 6, 3, '#c0c4cc'); R(g, 27, 3, 2, 5, '#c0c4cc'); R(g, 25, 6, 2, 2, '#e8ecf4'); R(g, 22, 2, 6, 1, '#ffffff'); R(g, 20, 3, 2, 3, '#ff7a30'); } },
    tachi: { w: 44, h: 9, style: 'swing', trail: '#ff6070', draw(g) { R(g, 0, 4, 9, 3, '#1e1418'); for (let i = 1; i < 9; i += 3) R(g, i, 4, 1, 3, '#a02030'); R(g, 9, 2, 2, 6, '#c8a050'); for (let i = 0; i < 31; i++) { const y = 3 - Math.round(Math.sin(i / 31 * 1.4) * 2.5); R(g, 11 + i, y + 1, 1, 2, '#d8dce8'); R(g, 11 + i, y + 1, 1, 1, '#ffffff'); R(g, 11 + i, y + 3, 1, 1, '#6a3040'); } } },
    toyHammer: { w: 26, h: 16, style: 'swing', trail: '#ffe060', draw(g) { R(g, 0, 7, 16, 2, '#e8c050'); R(g, 0, 7, 16, 1, '#fff0a0'); R(g, 14, 1, 11, 14, '#e83a3a'); R(g, 14, 1, 11, 3, '#ff8080'); R(g, 14, 1, 2, 14, '#f0f0f0'); R(g, 23, 1, 2, 14, '#f0f0f0'); R(g, 24, 12, 1, 3, '#a02020'); } },
    jackCane: { w: 40, h: 12, style: 'swing', trail: '#ff9a6a', arc: [1.15, -1.4], draw(g) { R(g, 0, 8, 33, 2, '#523952'); R(g, 0, 8, 33, 1, '#8e577e'); R(g, 0, 7, 3, 4, '#2c1e1d'); R(g, 26, 6, 3, 5, '#ae3525'); R(g, 26, 6, 3, 1, '#d8604a'); R(g, 32, 3, 3, 7, '#523952'); R(g, 33, 1, 5, 3, '#523952'); R(g, 33, 1, 4, 1, '#8e577e'); R(g, 37, 2, 3, 5, '#523952'); R(g, 36, 6, 2, 2, '#523952'); R(g, 38, 3, 1, 3, '#8e577e'); } }, // 잭오랜턴 지팡이 (아래 → 위로 올려 베기)
    scythe: { w: 42, h: 24, style: 'swing', trail: '#ff3a3a', heavy: true, draw(g) { R(g, 0, 19, 32, 2, '#2a1418'); R(g, 0, 19, 32, 1, '#5a2a30'); R(g, 0, 18, 3, 4, '#14080c'); R(g, 14, 18, 2, 4, '#a01820'); R(g, 30, 16, 5, 7, '#3a1a20'); R(g, 31, 17, 2, 2, '#ff3040'); for (let i = 0; i <= 26; i++) { const t = i / 26, x = Math.round(38 - 30 * t), y = Math.round(17 - 15 * Math.sin(t * Math.PI / 2)), th = Math.max(1, Math.round(5 * (1 - t))); R(g, x, y - th, 2, th, '#4a1418'); R(g, x, y, 2, 1, '#e03038'); if (th > 2) R(g, x, y - th, 2, 1, '#2a0a10'); if (i % 4 === 1) R(g, x, y - th - 1, 1, 1, '#ff4a2a'); } } }, // 슬래셔 검붉은 낫 (자루 → 끝에서 위·뒤로 휘는 날, 등에 불씨)
    // 달타냥 (js/dartagnan.js): 레이피어 = 가는 칼날 + 금빛 컵 가드 + 파란 리본 (찌르기), 화승총 = 나무 개머리 + 용두(불붙은 화승 심지) + 긴 총신 (style 'aim': 조준한 채 들고 있음, 쏠 때 반동)
    rapier: { w: 58, h: 12, style: 'thrust', trail: '#d8f0ff', draw(g) { R(g, 0, 5, 3, 3, '#c8a040'); R(g, 0, 5, 3, 1, '#ffe49a'); R(g, 3, 5, 5, 2, '#2a2040'); R(g, 4, 5, 1, 2, '#8a7a50'); R(g, 6, 5, 1, 2, '#8a7a50'); R(g, 8, 2, 2, 8, '#d8b050'); R(g, 8, 2, 2, 1, '#ffe49a'); R(g, 10, 3, 3, 6, '#b88c38'); R(g, 10, 3, 3, 1, '#ffe49a'); R(g, 5, 9, 6, 1, '#c8a040'); R(g, 5, 10, 2, 1, '#3a6ad8'); R(g, 13, 5, 42, 2, '#d8e2ec'); R(g, 13, 5, 42, 1, '#ffffff'); R(g, 13, 6, 42, 1, '#8aa0b8'); R(g, 55, 5, 2, 1, '#ffffff'); R(g, 57, 5, 1, 1, '#ffffff'); R(g, 14, 6, 14, 1, '#9fd8ff'); } },
    matchlock: { w: 46, h: 12, style: 'aim', trail: '#ffb060', sc: 0.9, draw(g) { R(g, 0, 4, 3, 6, '#3a2a20'); R(g, 3, 4, 8, 5, '#6a4528'); R(g, 3, 4, 8, 1, '#9a6a3a'); R(g, 11, 5, 6, 3, '#6a4528'); R(g, 11, 5, 6, 1, '#9a6a3a'); R(g, 15, 4, 7, 4, '#8a8f9c'); R(g, 15, 4, 7, 1, '#d0d6e0'); R(g, 17, 2, 2, 3, '#2c2c34'); R(g, 17, 1, 1, 1, '#ff8a2a'); R(g, 18, 0, 1, 1, '#ffe060'); R(g, 20, 5, 25, 2, '#4a4e5a'); R(g, 20, 5, 25, 1, '#8a90a0'); R(g, 20, 7, 25, 1, '#2a2c34'); R(g, 28, 4, 1, 4, '#c8a050'); R(g, 36, 4, 1, 4, '#c8a050'); R(g, 44, 4, 2, 4, '#2a2c34'); R(g, 17, 8, 26, 1, '#b08050'); } },
    rifleButt: { w: 38, h: 9, style: 'swing', trail: '#ffb0a0', heavy: true, draw(g) { R(g, 0, 3, 12, 2, '#3a3438'); R(g, 0, 3, 12, 1, '#6a6068'); R(g, 10, 5, 3, 3, '#2a2428'); R(g, 12, 2, 14, 4, '#b8242a'); R(g, 12, 2, 14, 1, '#e8545a'); R(g, 17, 6, 3, 3, '#7a1a1e'); R(g, 26, 2, 9, 6, '#a01e24'); R(g, 26, 2, 9, 1, '#d84a50'); R(g, 35, 1, 3, 8, '#5a1216'); R(g, 36, 2, 1, 6, '#c8b8b0'); } }, // 육군보병 개머리판 (끝 = 개머리)
    ninjato: { w: 36, h: 7, style: 'swing', trail: '#a8e0ff', draw(g) { R(g, 0, 2, 9, 3, '#20283a'); for (let i = 1; i < 9; i += 2) R(g, i, 2, 1, 3, '#4a6aa0'); R(g, 9, 0, 3, 7, '#30303a'); R(g, 12, 2, 22, 3, '#cfd8e4'); R(g, 12, 2, 22, 1, '#ffffff'); R(g, 34, 3, 2, 1, '#ffffff'); R(g, 13, 4, 20, 1, '#6aa8ff'); } },
    // 오리 박치기: 무기 없음 → 오리 몸 전체가 공격 방향으로 머리부터 들이받음(lungeOff) + 머리 앞 픽셀 충격 버스트
    duckHead: { w: 1, h: 1, style: 'lunge', lunge: 13, tilt: 0.32, burst: '#ffe060', beak: '#ff8a1a', draw() {} },
    // 이블린 하이힐 다리: 허벅지(+x 쪽으로) → 정강이 → 하이힐. 힐 끝(뒤꿈치)에 와이어 연결
    heelLeg: { w: 34, h: 14, style: 'swing', trail: '#ff6a5a', flip: true, sc: 1.15, oy: 10, arc: [1.25, -0.7], wire: '#ffcf8a', heelX: 24.5, heelY: 6, draw(g) {
      R(g, 0, 3, 5, 7, '#f4d8c8'); R(g, 0, 3, 5, 1, '#ffffff'); R(g, 0, 9, 5, 1, '#d8b0a0');       // 허벅지 맨살 (절대영역)
      R(g, 5, 3, 6, 7, '#2a2430'); R(g, 5, 3, 6, 1, '#6a5a7a'); R(g, 5, 4, 6, 1, '#3e3448');     // 스타킹 시작
      R(g, 9, 3, 2, 7, '#c02838');                                                               // 가터 (붉은 띠)
      R(g, 11, 4, 3, 5, '#2e2836');                                                              // 무릎
      R(g, 14, 5, 9, 4, '#2e2836'); R(g, 14, 5, 9, 1, '#5a4e68');                               // 정강이 (가늘어짐)
      R(g, 23, 5, 2, 3, '#2e2836');                                                              // 발목
      R(g, 25, 4, 6, 3, '#14101a'); R(g, 25, 4, 6, 1, '#b8a8c8'); R(g, 27, 5, 2, 1, '#ffffff'); R(g, 31, 5, 2, 2, '#14101a');  // 구두 (광택) + 뾰족한 앞코
      R(g, 26, 7, 7, 1, '#d02040');                                                              // 붉은 밑창
      R(g, 24, 7, 1, 6, '#14101a'); R(g, 25, 7, 1, 2, '#14101a'); R(g, 24, 12, 1, 1, '#d02040'); // 가는 힐 굽 + 붉은 끝
    } },
    kiFistG: { w: 22, h: 16, style: 'thrust', trail: '#9aff80', fist: '#7aff5a', draw(g) { fist(g, '#c88a5a', '#7aff5a'); } },
    kiFistP: { w: 22, h: 16, style: 'thrust', trail: '#c8a0ff', fist: '#b080ff', draw(g) { fist(g, '#b08060', '#b080ff'); } },
  };
  function R(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
  function fist(g, skin, ki) { R(g, 0, 5, 9, 6, '#3a3040'); R(g, 9, 3, 10, 10, skin); R(g, 18, 4, 2, 8, skin); for (let i = 0; i < 4; i++) R(g, 18, 4 + i * 2, 2, 1, '#7a5038'); R(g, 10, 3, 8, 2, '#f0c8a0'); R(g, 20, 6, 2, 4, ki); }
  const weaponCache = {};
  function weaponCanvas(k) {
    if (weaponCache[k]) return weaponCache[k];
    const W = WEAPONS[k], c = document.createElement('canvas'); c.width = W.w + 2; c.height = W.h + 2;
    const g = c.getContext('2d'); g.translate(1, 1); W.draw(g);
    // 1px 외곽선 (픽셀 아트 가독성)
    const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const og = o.getContext('2d');
    og.globalAlpha = 0.55; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) og.drawImage(c, dx, dy);
    og.globalCompositeOperation = 'source-in'; og.globalAlpha = 1; og.fillStyle = '#14101a'; og.fillRect(0, 0, o.width, o.height);
    og.globalCompositeOperation = 'source-over'; og.drawImage(c, 0, 0);
    return (weaponCache[k] = o);
  }
  // 무기 휘두르기 그리기: 월드 좌표 (x, y = 손 높이). u.wSwing = { t, dur, ang, k }
  function lungeOff(u) {
    const S = u.wSwing, W = S && WEAPONS[S.k];
    if (!W || !W.lunge) return { x: 0, y: 0, r: 0 };
    const p = clamp(S.t / S.dur, 0, 1), k = Math.sin(Math.PI * Math.min(1, p * 1.5)) * (p < 0.67 ? 1 : 1 - (p - 0.67) * 3);
    return { x: Math.cos(S.ang) * W.lunge * k, y: Math.sin(S.ang) * W.lunge * k * 0.6, r: (Math.cos(S.ang) >= 0 ? 1 : -1) * W.tilt * k };
  }
  function drawLunge(ctx, u, x, y, S, W, p) { // 박치기: 뒤쪽 속도선 + 머리(부리) 앞 충격 버스트
    const f = Math.cos(S.ang) >= 0 ? 1 : -1, ca = Math.cos(S.ang), sa = Math.sin(S.ang);
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    if (p < 0.55) { ctx.globalAlpha = 0.7 * (1 - p / 0.55); ctx.fillStyle = '#fff6c0';
      for (let i = 0; i < 4; i++) { const yy = -14 + i * 7, len = 8 + (i % 2) * 5; ctx.fillRect(Math.round(-f * (14 + i * 2) - (f > 0 ? len : 0)), Math.round(yy), len, 2); } }
    if (p > 0.2 && p < 0.65) {
      const q = (p - 0.2) / 0.45, bx = Math.round(ca * 30 + f * 2), by = Math.round(sa * 14 - 8), rr = 4 + q * 13;
      ctx.globalAlpha = 1 - q * 0.8;
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + 0.39; const sz = i % 2 ? 3 : 4; ctx.fillStyle = i % 2 ? '#ffffff' : W.burst; ctx.fillRect(Math.round(bx + Math.cos(a) * rr) - 1, Math.round(by + Math.sin(a) * rr) - 1, sz, sz); }
      ctx.fillStyle = W.beak; ctx.fillRect(bx - 3, by - 1, 6, 2); ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 1, by - 3, 2, 6);
      if (q < 0.45) { ctx.globalAlpha = 0.7; ctx.fillStyle = '#ffffff'; ctx.fillRect(bx - 6, by - 4, 12, 8); ctx.fillRect(bx - 4, by - 6, 8, 12); ctx.fillStyle = W.beak; ctx.fillRect(bx - 3, by - 3, 6, 6); }
    }
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // 조준 무기(style 'aim', 화승총): 쏘는 방향(S.ang)으로 들고 있음. 쏜 직후(S.t < 0.12초)엔 반동으로 뒤로 밀렸다 돌아옴. S.t 는 쏜 뒤 지난 시간 (js/dartagnan.js 가 매 프레임 갱신)
  const aimOff = S => 9 - 6 * Math.max(0, 1 - S.t / 0.12);
  function drawAimWeapon(ctx, u, x, y, S, W) {
    const img = weaponCanvas(S.k), sc = W.sc || 1, side = Math.cos(S.ang) >= 0 ? 1 : -1;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.rotate(S.ang); if (side < 0) ctx.scale(1, -1); ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, aimOff(S), -img.height * sc / 2, img.width * sc, img.height * sc); ctx.restore();
  }
  // 직접 플레이 모드용: 휘두르기 자세 값만 계산 (drawWeaponSwing 과 같은 식, 그리기·상태 변경 없음). 박치기(lunge)는 null
  function swingPose(u) {
    const S = u && u.wSwing, W = S && WEAPONS[S.k]; if (!W || W.style === 'lunge') return null;
    if (W.style === 'aim') { const side = Math.cos(S.ang) >= 0 ? 1 : -1, sc = W.sc || 1; return { img: weaponCanvas(S.k), p: 0, len: W.w * sc, sc, off: aimOff(S), th: S.ang, aS: null, ang: S.ang, side, fade: 1, thrust: false, aim: true, flip: side < 0, trail: W.trail || '#ffffff', heavy: false, fist: null }; }
    const p = clamp(S.t / S.dur, 0, 1), reach = Math.max(20, u.reach || 40), len = W.sc ? W.w * W.sc : clamp(reach * 0.8, 16, 70), sc = len / W.w;
    const side = Math.cos(S.ang) >= 0 ? 1 : -1, fade = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
    let th = S.ang, off = 6, aS = null;
    if (W.style === 'thrust') off = 4 + Math.sin(Math.PI * Math.min(1, p * 1.4)) * reach * 0.35;
    else { const a0 = W.arc ? W.arc[0] : -1.35, a1 = W.arc ? W.arc[1] : 1.1, e = easeOut(Math.min(1, p * (W.fast ? 2.2 : W.heavy ? 1.3 : 1.7))); th = S.ang + side * (a0 + (a1 - a0) * e); aS = S.ang + side * a0; }
    return { img: weaponCanvas(S.k), p, len, sc, off, th, aS, ang: S.ang, side, fade, thrust: W.style === 'thrust', flip: side < 0 && (W.style === 'swing' || !!W.flip), trail: W.trail || '#ffffff', heavy: !!W.heavy, fist: W.fist || null };
  }
  function drawWeaponSwing(ctx, u, x, y) {
    const S = u.wSwing, W = WEAPONS[S.k]; if (!W) return;
    if (W.style === 'lunge') return drawLunge(ctx, u, x, y, S, W, clamp(S.t / S.dur, 0, 1));
    if (W.oy) y += W.oy;
    if (W.style === 'aim') return drawAimWeapon(ctx, u, x, y, S, W);
    const p = clamp(S.t / S.dur, 0, 1), img = weaponCanvas(S.k);
    const reach = Math.max(20, u.reach || 40), len = W.sc ? W.w * W.sc : clamp(reach * 0.8, 16, 70), sc = len / W.w; // W.sc: 고정 크기 (몸의 일부라 사거리로 늘리지 않음)
    const side = Math.cos(S.ang) >= 0 ? 1 : -1; // 위 → 아래로 내려치기 (보는 방향 기준)
    const fade = p < 0.75 ? 1 : 1 - (p - 0.75) / 0.25;
    ctx.save(); ctx.translate(Math.round(x), Math.round(y));
    const flipW = side < 0 && (W.style === 'swing' || W.flip);
    const ghost = (gth, goff, ga) => { ctx.save(); ctx.globalAlpha = ga; ctx.rotate(gth); if (flipW) ctx.scale(1, -1); ctx.imageSmoothingEnabled = false; ctx.drawImage(img, goff, -img.height * sc / 2, img.width * sc, img.height * sc); ctx.restore(); };
    let th = S.ang, off = 6;
    if (W.style === 'thrust') {
      const offAt = q => 4 + Math.sin(Math.PI * Math.min(1, Math.max(0, q) * 1.4)) * reach * 0.35;
      off = offAt(p);
      if (p > 0.04 && p < 0.5) { ghost(th, offAt(p - 0.16), 0.16 * fade); ghost(th, offAt(p - 0.08), 0.3 * fade); } // 찌르기 잔상: 뒤따라오는 무기 2장
    }
    else {
      const a0 = W.arc ? W.arc[0] : -1.35, a1 = W.arc ? W.arc[1] : 1.1, spd = W.fast ? 2.2 : W.heavy ? 1.3 : 1.7, e = easeOut(Math.min(1, p * spd));
      th = S.ang + side * (a0 + (a1 - a0) * e);
      const thAt = q => S.ang + side * (a0 + (a1 - a0) * easeOut(Math.min(1, Math.max(0, q) * spd)));
      if (p < 0.6) { // 스미어: 지나온 호를 초승달 면으로 채워 속도감 (빠를수록 넓게) + 뒤따르는 무기 잔상 2장
        const k = 1 - p / 0.6, thP = thAt(p - 0.14), sa = Math.min(thP, th), ea = Math.max(thP, th);
        if (ea - sa > 0.08) {
          const rO = off + len, rI = off + len * (W.heavy ? 0.3 : 0.5);
          ctx.globalAlpha = 0.32 * fade * k; ctx.fillStyle = W.trail;
          ctx.beginPath(); ctx.arc(0, 0, rO, sa, ea); ctx.arc(0, 0, rI, ea, sa, true); ctx.closePath(); ctx.fill();
        }
        ghost(thAt(p - 0.12), off, 0.14 * fade * k); ghost(thAt(p - 0.06), off, 0.28 * fade * k);
      }
      // 호 궤적 (무기 끝 반경)
      const r = off + len, aS = S.ang + side * a0, aE = th;
      ctx.globalAlpha = 0.55 * fade; ctx.strokeStyle = W.trail; ctx.lineWidth = W.heavy ? 6 : 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(0, 0, r - 2, Math.min(aS, aE), Math.max(aS, aE)); ctx.stroke();
      ctx.globalAlpha = 0.9 * fade; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(0, 0, r, Math.min(aS, aE), Math.max(aS, aE)); ctx.stroke();
    }
    if (W.style === 'thrust' && p < 0.8) { // 찌르기 잔상 선
      ctx.globalAlpha = 0.5 * fade; ctx.strokeStyle = W.trail; ctx.lineWidth = W.fist ? 4 : 3;
      ctx.beginPath(); ctx.moveTo(Math.cos(th) * 4, Math.sin(th) * 4); ctx.lineTo(Math.cos(th) * (off + len * 0.9), Math.sin(th) * (off + len * 0.9)); ctx.stroke();
    }
    if (W.wire) { // 힐 끝(뒤꿈치) 위치를 기록 → 와이어가 그 궤적을 따라 끌려옴
      const hx = off + ((W.heelX || 25) + 1) * sc, hy = (side < 0 ? -1 : 1) * (W.heelY || 5) * sc, c = Math.cos(th), s2 = Math.sin(th);
      const tip = [Math.round(hx * c - hy * s2), Math.round(hx * s2 + hy * c)];
      (S.pts || (S.pts = [])).push(tip); if (S.pts.length > 14) S.pts.shift();
      const back = [Math.round(-Math.cos(S.ang) * 18), Math.round(-Math.sin(S.ang) * 18 - 6)]; // 와이어 끝: 몸 뒤쪽
      ctx.globalAlpha = 0.95 * fade; ctx.fillStyle = W.wire;
      const pts = [back, ...S.pts];
      for (let i = 0; i < pts.length - 1; i++) { // 픽셀 와이어 (1px 점 이어 찍기, 살짝 출렁임)
        const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 2));
        for (let j = 0; j < n; j++) { const k = j / n, sag = Math.sin((i + k) * 1.3 + p * 9) * (i === 0 ? 3 : 1); ctx.fillRect(Math.round(x0 + (x1 - x0) * k), Math.round(y0 + (y1 - y0) * k + sag), 2, 1); }
      }
      ctx.fillStyle = '#ffffff'; ctx.fillRect(tip[0] - 1, tip[1] - 1, 2, 2); // 연결점 반짝임
    }
    if (W.fist) glowAt(ctx, Math.cos(th) * (off + len * 0.85), Math.sin(th) * (off + len * 0.85), 10 * Math.max(sc, 0.8), W.fist, 0.6 * fade); // 기 오라
    ctx.globalAlpha = fade; ctx.rotate(th);
    if (flipW) ctx.scale(1, -1); // 왼쪽 향함: 날/머리 방향 유지
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, off, -img.height * sc / 2, img.width * sc, img.height * sc);
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // 육망성의 저주: 발밑에 회전하는 붉은 육망성
  function drawHexagram(ctx, x, y, t) {
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.scale(1, 0.45); ctx.rotate(t * 1.2);
    ctx.globalAlpha = 0.55 + 0.2 * Math.sin(t * 6); ctx.strokeStyle = '#ff4a7a'; ctx.lineWidth = 2;
    for (const o of [0, Math.PI]) { ctx.beginPath(); for (let i = 0; i < 3; i++) { const a = o + i * (Math.PI * 2) / 3 - Math.PI / 2; i ? ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20) : ctx.moveTo(Math.cos(a) * 20, Math.sin(a) * 20); } ctx.closePath(); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(0, 0, 22, 0, (Math.PI * 2)); ctx.lineWidth = 1; ctx.stroke();
    ctx.restore(); ctx.globalAlpha = 1;
  }
  // 로켓 해머 (스프라이트에 없음 → 절차적으로 그림). 손 위치 기준 회전
  function drawHammer(ctx, u, b) {
    const f = u.facing, sw = u.hamSwing > 0 ? 1 - u.hamSwing / 0.4 : u.swing > 0 ? 1 - u.swing / 0.2 : -1;
    let th = -2.0 + Math.sin(b.time * 2 + u.team) * 0.05; // 기본: 어깨에 걸침
    if (sw >= 0) th = -2.4 + easeOut(Math.min(1, sw * 1.6)) * 3.4; // 휘두르기: 뒤→앞 아래
    if (u.action && u.action.type === 'charge') th = 0.25;
    if (u.action && u.action.type === 'wind') th = -2.6;
    ctx.save();
    const hk = u.def.hammerScale || u.def.size || 1;
    const psx = spriteSX(u.def, !!u.lookUp, u.facing); // 부모 변환의 좌우 배율 보정 → 월드 기준 u.facing 쪽
    ctx.scale(f * psx * hk, hk); ctx.translate(15, -26);
    if (sw >= 0) bladeRibbon(ctx, 36, th - 0.85, 0.85, 5, '#ffc57b', 0.3 * Math.sin(Math.PI * clamp(sw, 0, 1)));
    ctx.rotate(th + Math.PI / 2);
    hammerBody(ctx, b, u.hamSwing > 0 || (u.action && u.action.type === 'charge'));
    ctx.restore();
  }
  // 로켓 해머 몸체 (손 위치 = 원점, 머리 = -y 쪽). jetOn: 추진 불꽃
  function hammerBody(ctx, b, jetOn) {
    // 자루의 금속 모서리, 가죽 그립과 고정 링.
    ctx.fillStyle = '#24232d'; ctx.fillRect(-2.5, -30, 5, 35);
    ctx.fillStyle = '#646371'; ctx.fillRect(-1, -28, 2, 24);
    ctx.fillStyle = '#c8a050'; ctx.fillRect(-3, -8, 6, 3); ctx.fillRect(-3, 1, 6, 3);
    ctx.fillStyle = '#372d32'; ctx.fillRect(-2, -4, 4, 5);
    ctx.fillStyle = '#b09a7c'; for (let i = 0; i < 3; i++) ctx.fillRect(-2, -3 + i * 2, 3, 1);
    // 해머 헤드의 외곽, 밝은 상판과 어두운 측면.
    ctx.fillStyle = '#252735'; ctx.beginPath(); ctx.moveTo(-11, -42); ctx.lineTo(9, -42);
    ctx.lineTo(13, -38); ctx.lineTo(13, -29); ctx.lineTo(9, -26); ctx.lineTo(-11, -28); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#767d8c'; ctx.fillRect(-9, -39, 19, 9);
    ctx.fillStyle = '#b5c2cf'; ctx.fillRect(-9, -41, 17, 3);
    ctx.fillStyle = '#434b5e'; ctx.fillRect(9, -37, 3, 8);
    ctx.fillStyle = '#dce7ed'; ctx.fillRect(10, -37, 1, 6); ctx.fillRect(-8, -40, 14, 1);
    ctx.fillStyle = '#cc9e44'; ctx.fillRect(-3, -41, 5, 14);
    ctx.fillStyle = '#ffe09a'; ctx.fillRect(-2, -40, 1, 12);
    ctx.fillStyle = '#242a38'; ctx.fillRect(-7, -36, 3, 2); ctx.fillRect(4, -36, 3, 2);
    ctx.fillStyle = '#d5e3eb'; ctx.fillRect(-8, -38, 1, 1); ctx.fillRect(7, -31, 1, 1);
    // 냉각 핀과 추진 노즐. 불꽃 길이만 바꾸고 무기 크기는 유지한다.
    ctx.fillStyle = '#202431'; ctx.fillRect(-14, -39, 4, 10);
    ctx.fillStyle = '#788497'; for (let i = 0; i < 3; i++) ctx.fillRect(-14, -38 + i * 3, 3, 1);
    if (jetOn) {
      const jet = 9 + Math.sin(b.time * 55) * 3;
      glowAt(ctx, -15, -34, 13, '#ff9c48', 0.5);
      ctx.fillStyle = '#ef7139'; ctx.beginPath(); ctx.moveTo(-14, -38); ctx.lineTo(-14 - jet, -37);
      ctx.lineTo(-19 - jet, -34); ctx.lineTo(-14 - jet, -32); ctx.lineTo(-14, -30); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffcd73'; ctx.beginPath(); ctx.moveTo(-14, -37); ctx.lineTo(-18 - jet * 0.7, -34); ctx.lineTo(-14, -31); ctx.fill();
      ctx.fillStyle = '#fff5ce'; ctx.fillRect(-18, -36, 4, 4);
    }
  }
  // ── 손에 든 근접 무기 (그리기 전용, 시뮬 상태·난수 안 건드림): 야구장 타석에서 방망이 대신 휘두름
  //  근접 무기 스프라이트(WEAPONS)나 절차적 로켓 해머가 있으면 그 무기, 없으면 null → 호출 쪽이 방망이를 그림
  //  오리 박치기(머리)는 제외 → 방망이. 이블린 하이힐 다리·브로리/파라가스 기 주먹은 그대로 휘두름 (재미)
  const NO_HOLD = new Set(['duckHead']), BODY_HOLD = new Set(['heelLeg', 'kiFistG', 'kiFistP']);
  function heldWeapon(u) {
    if (!u || !u.def) return null;
    if (u.def.hammer) { const hk = u.def.hammerScale || u.def.size || 1; return { k: 'hammer', hk, len: 40 * hk, trail: '#ffc57b', dx: 7 * hk, dy: -22 * hk }; }
    const k = u.def.weapon || WEAPON_KEY[u.def.id], W = k && WEAPONS[k];
    if (!W || NO_HOLD.has(k) || W.style === 'lunge') return null;
    if (u.mc && u.mc.axe && u.mc.axe.state !== 'hand') return null; // 미츄헨: 도끼를 던져서 손에 없음 → 방망이
    const reach = Math.max(20, u.reach || 40), len = W.sc ? W.w * W.sc : clamp(reach * 0.8, 16, 70), sc = len / W.w; // 전투 때와 같은 크기 (drawWeaponSwing 과 같은 계산)
    return { k, len, sc, trail: W.trail || '#ffffff', dx: 7, dy: -22, body: BODY_HOLD.has(k) }; // body: 몸으로 치는 캐릭터 → 휘두를 때만 보임
  }
  // (x, y) = 손 위치, th = 무기가 향하는 각도 (방망이와 같은 기준: +x 가 0, 시계 방향 +), swing: 휘두르는 중
  function drawHeldWeapon(ctx, u, b, H, x, y, th, swing) {
    ctx.save(); ctx.translate(Math.round(x), Math.round(y)); ctx.imageSmoothingEnabled = false;
    if (H.k === 'hammer') { ctx.scale(H.hk, H.hk); ctx.rotate(th + Math.PI / 2); hammerBody(ctx, b, !!swing); }
    else { const img = weaponCanvas(H.k), g = 3 * H.sc; ctx.rotate(th); ctx.drawImage(img, -g, -img.height * H.sc / 2, img.width * H.sc, img.height * H.sc); } // 손잡이 끝을 쥠
    ctx.restore();
  }
  const stageHolds = (b, u) => { for (const h of STAGE_HOOKS) if (h.holdsWeapon && h.holdsWeapon(b, u)) return true; return false; };
  function drawBarrier(ctx, u, b) {
    const B = u.barrier; if (!B) return;
    const g = b.barrierGeom(u), gy = g.cy + 18, H = 44;
    const x1 = g.cx - g.tx * g.hw, y1 = gy - g.ty * g.hw * 0.9, x2 = g.cx + g.tx * g.hw, y2 = gy + g.ty * g.hw * 0.9;
    const fade = Math.min(1, B.t * 3), dmg = 1 - B.hp / B.max;
    ctx.save();
    ctx.globalAlpha = (0.22 + B.hitT * 1.5) * fade; ctx.fillStyle = '#7fc0ff';
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - H); ctx.lineTo(x1, y1 - H); ctx.closePath(); ctx.fill();
    ctx.globalAlpha = 0.18 * fade; ctx.strokeStyle = '#d8f0ff'; ctx.lineWidth = 1; // 육각 무늬
    for (let k = 1; k < 6; k++) { const t = k / 6, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - H); ctx.stroke(); }
    for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x1, y1 - H * k / 4); ctx.lineTo(x2, y2 - H * k / 4); ctx.stroke(); }
    ctx.globalAlpha = 0.8 * fade; ctx.strokeStyle = '#bfe3ff'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - H); ctx.lineTo(x1, y1 - H); ctx.closePath(); ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1; ctx.globalAlpha = 0.7 * fade; // 균열
    for (let k = 0; k < Math.floor(dmg * 6); k++) {
      const t = ((k * 37) % 10) / 10 * 0.8 + 0.1, x = x1 + (x2 - x1) * t, y = y1 + (y2 - y1) * t - H * (((k * 53) % 10) / 12 + 0.1);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 5, y - 4); ctx.lineTo(x + 3, y - 9); ctx.moveTo(x, y); ctx.lineTo(x - 5, y + 3); ctx.stroke();
    }
    // 내구도 바
    const bx = g.cx - 16, by = Math.min(y1, y2) - H - 7;
    ctx.globalAlpha = fade; ctx.fillStyle = 'rgba(10,14,24,0.8)'; ctx.fillRect(bx - 1, by - 1, 34, 4);
    ctx.fillStyle = '#8fd0ff'; ctx.fillRect(bx, by, 32 * Math.max(0, B.hp / B.max), 2);
    ctx.restore();
  }
  // 와이어 연결 (u 손 → 대상), n 가닥
  function drawWireFx(ctx, f, b) {
    const p = f.t / f.dur, u = f.u, t = f.tgt, a = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
    ctx.save(); ctx.lineCap = 'round';
    for (let i = 0; i < f.n; i++) {
      const off = (i - (f.n - 1) / 2) * 10, sx = u.x + u.facing * 6, sy = u.y - 22, ex = t.x, ey = t.y - 18 - b.airZ(t);
      const mx = (sx + ex) / 2 - (ey - sy) * 0.002 * off * 10, my = (sy + ey) / 2 + off + Math.sin(b.time * 30 + i) * 2;
      ctx.globalAlpha = 0.3 * a; ctx.strokeStyle = '#ff9a4a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
      ctx.globalAlpha = 0.9 * a; ctx.strokeStyle = '#fff0d0'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
    }
    ctx.restore();
  }
  // 교살: 대상 주위를 조여드는 와이어 고리
  function drawGarrote(ctx, f, b) {
    const p = f.t / f.dur, t = f.tgt, x = t.x, y = t.y - 18 - b.airZ(t), n = f.big ? 4 : 2;
    const a = p < 0.8 ? 1 : 1 - (p - 0.8) / 0.2;
    ctx.save();
    for (let i = 0; i < n; i++) {
      const r = (f.big ? 34 : 24) * (1 - 0.55 * easeOut(Math.min(1, p * 1.6))) + i * 3, rot = b.time * (i % 2 ? -5 : 5) + i;
      ctx.globalAlpha = 0.35 * a; ctx.strokeStyle = '#ff8a3a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(x, y + (i - n / 2) * 5, r, r * 0.45, rot * 0.1, 0, 6.28); ctx.stroke();
      ctx.globalAlpha = 0.9 * a; ctx.strokeStyle = '#ffe8c0'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(x, y + (i - n / 2) * 5, r, r * 0.45, rot * 0.1, 0, 6.28); ctx.stroke();
    }
    if (f.big) glowAt(ctx, x, y, 30 + 20 * p, '#ff8a3a', 0.25 * a);
    ctx.restore();
  }
  function drawCounter(ctx, u, b) { // 반격 자세: 몸 주위를 도는 실
    const k = u.counter.t / u.counter.max;
    ctx.save(); ctx.globalAlpha = 0.6 * Math.min(1, k * 3); ctx.strokeStyle = '#ffd8a0'; ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) { const r = 20 + i * 3, s = b.time * 6 + i * 2.1; ctx.beginPath(); ctx.ellipse(u.x, u.y - 18, r, r * 0.4, 0, s, s + 2.2); ctx.stroke(); }
    ctx.restore();
  }
  function drawPips(ctx, u, b) { // 표식 등 'pips' 자원: 머리 위 작은 아이콘
    const D = u.def.resources; if (!D || u.dead) return;
    const s = Sprites.get(u.def);
    for (const k in D) {
      if (D[k].display !== 'pips') continue;
      const n = D[k].max, v = u.res[k] || 0, y = u.y - s.dh + s.foot - 8 - b.airZ(u);
      for (let i = 0; i < n; i++) {
        const x = u.x + (i - (n - 1) / 2) * 8;
        ctx.fillStyle = 'rgba(15,12,20,0.75)'; ctx.beginPath(); ctx.moveTo(x, y - 4); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 4); ctx.lineTo(x - 4, y); ctx.fill();
        if (i < v) { ctx.fillStyle = D[k].color; ctx.beginPath(); ctx.moveTo(x, y - 3); ctx.lineTo(x + 3, y); ctx.lineTo(x, y + 3); ctx.lineTo(x - 3, y); ctx.fill(); if (v >= n) glowAt(ctx, x, y, 6, D[k].color, 0.3); }
      }
    }
  }
  function drawCrack(ctx, f) {
    const p = f.t / f.dur, n = f.pts.length, show = Math.max(2, Math.ceil(n * Math.min(1, f.t / 0.2)));
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const a = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3;
    ctx.globalAlpha = 0.5 * a; ctx.strokeStyle = '#ffb36b'; ctx.lineWidth = 5 * (1 - p) + 1;
    ctx.beginPath(); for (let i = 0; i < show; i++) i ? ctx.lineTo(f.pts[i][0], f.pts[i][1]) : ctx.moveTo(f.pts[i][0], f.pts[i][1]); ctx.stroke();
    ctx.globalAlpha = 0.85 * a; ctx.strokeStyle = '#2a1e18'; ctx.lineWidth = 2;
    ctx.beginPath(); for (let i = 0; i < show; i++) i ? ctx.lineTo(f.pts[i][0], f.pts[i][1]) : ctx.moveTo(f.pts[i][0], f.pts[i][1]); ctx.stroke();
    ctx.restore();
  }
  function projectileTail(ctx, color, length, width) {
    const g = ctx.createLinearGradient(-length, 0, 3, 0);
    g.addColorStop(0, 'transparent'); g.addColorStop(1, color);
    ctx.save(); ctx.globalAlpha = 0.45; ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(3, -width);
    ctx.quadraticCurveTo(-length * 0.35, -width * 0.6, -length, 0);
    ctx.quadraticCurveTo(-length * 0.35, width * 0.6, 3, width); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawProj(ctx, p) {
    ctx.save();
    if (p.draw) { p.draw(ctx, p, glowAt); ctx.restore(); return; } // 커스텀 투사체 (브로리 기탄 등)
    if (p.kind === 'wire') { // 와이어: 손에서 끝까지 이어진 실
      const f = p.from || p.src; ctx.restore(); ctx.save();
      if (f) { ctx.globalAlpha = 0.35; ctx.strokeStyle = '#ffb070'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(f.x + f.facing * 6, f.y - 22); ctx.lineTo(p.x, p.y); ctx.stroke();
        ctx.globalAlpha = 1; ctx.strokeStyle = '#fff0d0'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(f.x + f.facing * 6, f.y - 22); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      glowAt(ctx, p.x, p.y, 8, '#ffb070', 0.5);
      ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
      ctx.strokeStyle = '#fff4e0'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(3, 0); ctx.lineTo(0, 3); ctx.stroke();
      ctx.fillStyle = '#ffbb72'; ctx.fillRect(-2, -1, 3, 2);
    } else if (p.kind === 'flame') { // 화염 강타: 세로로 선 백열 화염의 막
      const a = Math.atan2(p.vy, p.vx);
      glowAt(ctx, p.x, p.y, 35, '#ff991d', 0.5);
      ctx.translate(p.x, p.y); ctx.rotate(a);
      const phase = p.life * 24, flutter = Math.sin(phase) * 1.8;
      // 진행 방향 뒤에 짧은 열기 잔상을 두고 화염의 자세는 유지한다.
      const wake = ctx.createLinearGradient(-36, 0, 8, 0);
      wake.addColorStop(0, 'transparent'); wake.addColorStop(1, '#ffb526');
      ctx.globalAlpha = 0.22; ctx.fillStyle = wake;
      ctx.beginPath(); ctx.moveTo(5, -28); ctx.quadraticCurveTo(-24, -21, -36, 0);
      ctx.quadraticCurveTo(-25, 20, 3, 29); ctx.closePath(); ctx.fill();
      ctx.save(); ctx.transform(1, 0, -0.18, 1, 0, 0);
      // 위아래가 뾰족하고 앞쪽이 백열하는 한 장의 화염.
      ctx.globalAlpha = 0.95; ctx.fillStyle = '#ff6c13';
      ctx.beginPath(); ctx.moveTo(-3, -40);
      ctx.bezierCurveTo(8, -30, 16, -16, 14, -2);
      ctx.bezierCurveTo(16, 12, 9, 29, -3, 40);
      ctx.lineTo(-6, 29); ctx.quadraticCurveTo(-16 + flutter, 26, -12, 13);
      ctx.lineTo(-19, 18); ctx.quadraticCurveTo(-13, 3, -16 + flutter, -3);
      ctx.lineTo(-21, 3); ctx.quadraticCurveTo(-16, -13, -11, -19);
      ctx.lineTo(-15, -26); ctx.lineTo(-7, -24); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffc522';
      ctx.beginPath(); ctx.moveTo(-2, -36);
      ctx.bezierCurveTo(8, -24, 13, -12, 11, 0);
      ctx.bezierCurveTo(12, 13, 5, 28, -3, 35);
      ctx.quadraticCurveTo(-6, 20, -3, 11); ctx.lineTo(-8, 16);
      ctx.quadraticCurveTo(-3, -1, -7, -8); ctx.lineTo(-4, -18); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff38b';
      ctx.beginPath(); ctx.moveTo(-1, -33); ctx.bezierCurveTo(7, -22, 10, -11, 8, 1);
      ctx.bezierCurveTo(10, 13, 3, 27, -2, 32); ctx.lineTo(0, 14);
      ctx.quadraticCurveTo(-4, 4, 0, -5); ctx.lineTo(-3, -13); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffffdf'; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.95;
      ctx.beginPath(); ctx.moveTo(0, -29); ctx.bezierCurveTo(9, -17, 10, -6, 8, 4);
      ctx.bezierCurveTo(9, 14, 3, 25, -1, 30); ctx.stroke();
      // 화염 내부를 따라 흐르는 가느다란 주황색 결.
      ctx.strokeStyle = '#ffaf1a'; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.75;
      for (let i = 0; i < 3; i++) {
        const q = ((p.life * 1.8 + i / 3) % 1 + 1) % 1, y = -24 + q * 48;
        ctx.beginPath(); ctx.moveTo(-4, y - 5); ctx.quadraticCurveTo(2, y - 2, 1, y + 5); ctx.stroke();
      }
      ctx.restore();
      for (let i = 0; i < 5; i++) {
        const q = ((p.life * 2 + i * 0.217) % 1 + 1) % 1;
        const x = -9 - q * 26, y = Math.sin(i * 2.1 + phase * 0.1) * (13 + q * 12);
        ctx.globalAlpha = (1 - q) * 0.8; ctx.fillStyle = '#ffe27a'; ctx.fillRect(x, y, 1.5, 1.5);
      }
    } else if (p.kind === 'arrow' || p.kind === 'arrowG') {
      const poison = p.kind === 'arrowG';
      if (poison) glowAt(ctx, p.x, p.y, 12, '#a8f07a', 0.45);
      ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
      projectileTail(ctx, poison ? '#b8ef86' : '#c0d7e3', poison ? 30 : 22, poison ? 2 : 0.8);
      ctx.fillStyle = '#513d32'; ctx.fillRect(-13, -1.5, 17, 3);
      ctx.fillStyle = poison ? '#bbdd81' : '#c9a26a'; ctx.fillRect(-12, -1, 15, 1.5);
      ctx.fillStyle = '#f6edc9'; ctx.fillRect(-11, -1, 11, 0.5);
      // 목재 축·깃털·소켓·금속 화살촉을 각각 분리해 표현.
      for (const side of [-1, 1]) {
        ctx.fillStyle = poison ? '#9ecf73' : '#d8e0dd';
        ctx.beginPath(); ctx.moveTo(-13, 0); ctx.lineTo(-15, side * 4);
        ctx.lineTo(-9, side * 3); ctx.lineTo(-6, 0); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = poison ? '#e2ffb8' : '#fcf9e6'; ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(-13, side * 2); ctx.lineTo(-8, side); ctx.stroke();
      }
      ctx.fillStyle = '#707b88'; ctx.fillRect(0, -1.5, 3, 3);
      ctx.fillStyle = poison ? '#d8ffa0' : '#e2edf5';
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(1, -3); ctx.lineTo(2, 0); ctx.lineTo(1, 3); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(2, -2); ctx.lineTo(7, 0); ctx.stroke();
    } else {
      const holy = p.kind === 'holy', color = projectileColor(p), spin = p.life * 9;
      glowAt(ctx, p.x, p.y, 17, color, 0.45);
      ctx.translate(p.x, p.y); ctx.rotate(Math.atan2(p.vy, p.vx));
      projectileTail(ctx, color, holy ? 30 : 26, 5);
      ctx.fillStyle = color; ctx.globalAlpha = 0.55;
      ctx.beginPath(); ctx.ellipse(-1, 0, 7, 5.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color; ctx.globalAlpha = 0.8; ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        const a = spin + i * Math.PI;
        ctx.beginPath(); ctx.ellipse(0, 0, 8.5, 6.5, 0, a, a + 1.9); ctx.stroke();
        const x = Math.cos(a) * 8.5, y = Math.sin(a) * 6.5;
        ctx.fillStyle = '#fff4d8'; ctx.fillRect(x - 1, y - 1, 2, 2);
      }
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff7df';
      if (holy) {
        ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(0, -4); ctx.lineTo(-4, 0); ctx.lineTo(0, 4); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 0.65; ctx.fillRect(-7, -0.5, 15, 1); ctx.fillRect(-0.5, -8, 1, 16);
      } else {
        ctx.beginPath(); ctx.arc(1, 0, 3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.fillRect(1, -1, 2, 2);
      }
    }
    ctx.restore();
  }

  // 직접 플레이 모드 바닥 그림자 (3D 화면은 캐릭터를 세운 그림으로 따로 그리므로 바닥에는 그림자·팀 링만, js/direct.js)
  function shadow3(ctx, u, b) {
    if (u.hidden || u.def.noDraw || u.fallen || u.syIn) return;
    const z = b.airZ(u) + (u.jkLiftZ || 0), sk = Math.max(0.15, 1 - z / 70), zs = u.size, x = u.x + u.kx, y = u.y + u.ky;
    const alpha = u.dead ? Math.max(0, 1 - u.deadT / 1.2) : u.buff('invis') ? 0.35 : u.spirit ? 0.5 : 1;
    ctx.globalAlpha = 0.35 * alpha * sk; ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.ellipse(x, y + 2, 14 * sk * zs, 5 * sk * zs, 0, 0, 6.28); ctx.fill();
    ctx.globalAlpha = 0.75 * alpha * sk; ctx.strokeStyle = TEAM_COL[u.team]; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(x, y + 2, 16 * sk * zs, 6 * sk * zs, 0, 0, 6.28); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  // o.v3d: 직접 플레이 모드의 바닥 그림 (js/direct.js 가 원근으로 눕혀 그림). 캐릭터·기본 건물·글자·K.O.·줌/흔들림은 빼고 그림 (3D 쪽에서 따로)
  let vigC = null, tenseC = null;
  function drawWallHits(ctx, b) { // 벽 반응: 부딪힌 벽 칸이 0.3초 번쩍 + 부스러기 3개가 떨어짐 (화면 전용)
    const W = b._wallHits; if (!W || !W.length) return;
    for (let i = W.length - 1; i >= 0; i--) if (b.visualTime - W[i].t > 0.3) W.splice(i, 1);
    ctx.save();
    for (const w of W) {
      const p = (b.visualTime - w.t) / 0.3, hz = w.side === 'top' || w.side === 'bottom';
      const cx = hz ? clamp(w.x, AR.x + 14, AR.x + AR.w - 14) : (w.side === 'left' ? AR.x - 3 : AR.x + AR.w + 3);
      const cy = hz ? (w.side === 'top' ? AR.y - 3 : AR.y + AR.h + 3) : clamp(w.y, AR.y + 14, AR.y + AR.h - 14), L = 30 * (1 - p * 0.3);
      ctx.globalAlpha = 0.85 * (1 - p); ctx.fillStyle = '#f4ecd8';
      if (hz) ctx.fillRect(Math.round(cx - L / 2), Math.round(cy - 2), Math.round(L), 4); else ctx.fillRect(Math.round(cx - 2), Math.round(cy - L / 2), 4, Math.round(L));
      ctx.fillStyle = '#b8b0a0'; const n = w.side === 'top' ? [0, 1] : w.side === 'bottom' ? [0, -1] : w.side === 'left' ? [1, 0] : [-1, 0];
      for (let k = -1; k <= 1; k++) { const ox = hz ? k * 8 : n[0] * (4 + 10 * p), oy = hz ? n[1] * (4 + 10 * p) + 14 * p * p : k * 8 + 14 * p * p; ctx.fillRect(Math.round(cx + ox), Math.round(cy + oy), 2, 2); }
    }
    ctx.restore();
  }
  function tenseVig() { // 접전 붉은 가장자리 (경기장 크기, 한 번 만들어 재사용)
    if (tenseC) return tenseC;
    const c = document.createElement('canvas'); c.width = AR.w; c.height = AR.h; const x = c.getContext('2d');
    if (x && x.createRadialGradient) {
      const cx = AR.w / 2, cy = AR.h / 2, R = Math.hypot(cx, cy);
      x.translate(cx, cy); x.scale(1, AR.h / AR.w); x.translate(-cx, -cy);
      const g = x.createRadialGradient(cx, cy, R * 0.55, cx, cy, R * 0.95);
      g.addColorStop(0, 'rgba(255,40,50,0)'); g.addColorStop(1, 'rgba(255,40,50,0.32)');
      x.fillStyle = g; x.fillRect(-AR.w, -AR.h, AR.w * 3, AR.h * 3);
    }
    return (tenseC = c);
  }
  function vignette() { // 경기장 크기 비네팅 (한 번 만들어 재사용): 가운데 55% 는 그대로, 가장자리로 갈수록 최대 38% 어둡게
    if (vigC) return vigC;
    const c = document.createElement('canvas'); c.width = AR.w; c.height = AR.h; const x = c.getContext('2d');
    if (x && x.createRadialGradient) {
      const cx = AR.w / 2, cy = AR.h / 2, R = Math.hypot(cx, cy);
      x.translate(cx, cy); x.scale(1, AR.h / AR.w); x.translate(-cx, -cy); // 경기장 비율에 맞춘 타원
      const g = x.createRadialGradient(cx, cy, R * 0.42, cx, cy, R * 0.92);
      g.addColorStop(0, 'rgba(6,7,14,0)'); g.addColorStop(0.6, 'rgba(6,7,14,0.16)'); g.addColorStop(1, 'rgba(6,7,14,0.38)');
      x.fillStyle = g; x.fillRect(-AR.w, -AR.h, AR.w * 3, AR.h * 3);
    }
    return (vigC = c);
  }
  function draw(ctx, b, o) {
    const V = !!(o && o.v3d), LC = V && o.lift ? o.lift : ctx;
    // RT(k): 직접 플레이가 그림 단위(k = 이펙트·훅)마다 그릴 곳을 고름 (큰 이펙트 → 바닥에 눕힘, js/direct.js). b._v3dStand: 훅이 세울 물체를 넣는 목록 ({ x, y, w?, h?, draw })
    const RT = V && o.route ? o.route : () => LC;
    if (b) b._v3dStand = V && o.stand ? o.stand : null; // LC: 직접 플레이에서 세워 그릴 것(물체·기믹·위층 이펙트·입자)을 따로 받는 그림 (js/direct.js 가 덩어리별로 세움)
    if (b && window.BattleVFX) BattleVFX.begin(b);
    const sid = b ? b.stageId : 'arena';
    if (!floors[sid]) floors[sid] = makeFloor(sid);
    ctx.imageSmoothingEnabled = false;
    if (!b) { ctx.drawImage(floors[sid], 0, 0); return; }
    const FL = V ? (floorsRaw[sid] || (floorsRaw[sid] = makeFloor(sid, true))) : floors[sid]; // 3D 는 경기장 둘레를 거울상으로 이어 채운 바닥
    const fb = V && o.floorBase && !b.cam ? o.floorBase(FL) : false; // 직접 플레이: 바닥 바탕(채우기+바닥 그림)을 미리 그려 둔 캔버스로 한 번에 (js/direct.js)
    if (!fb) { ctx.fillStyle = '#14121c'; ctx.fillRect(0, 0, W, H); }
    ctx.save(); // 공용 카메라: 바닥/스테이지/유닛/이펙트 모두 동일 변환 (UI는 DOM)
    if (b.zoom && !V) { // 짧은 줌 펄스
      const z = b.zoom, k = 1 + z.k * Math.sin(Math.PI * Math.min(1, z.t / z.dur));
      ctx.translate(z.x, z.y); ctx.scale(k, k); ctx.translate(-z.x, -z.y);
    }
    b._shk = [0, 0]; if (b.shakeT > 0 && !V) { const k = b.shakeT / 0.18 * b.shakeA; b._shk = [Math.round(rand(-k, k)), Math.round(rand(-k, k))]; ctx.translate(b._shk[0], b._shk[1]); }
    if (b.cam) { ctx.scale(b.cam.k, b.cam.k); ctx.translate(-b.cam.x, -b.cam.y); } // 탈출맵 카메라 (js/escape.js, 일반 전투엔 없음)
    if (!b.cam && !fb) ctx.drawImage(FL, 0, 0);
    for (const h of STAGE_HOOKS) h.drawField && h.drawField(ctx, b); // t420u: 카메라 스테이지(야구장·피구대전·탈출맵)가 drawUnder 에서 다시 그리던 바닥 그림을 먼저 — 그 위에 바닥 효과(고인 물·X발판), 그 위에 나머지 drawUnder
    for (const h of STAGE_HOOKS) h.drawUnder && h.drawUnder(ctx, b);
    if (!V && !b.cam) ctx.drawImage(vignette(), AR.x, AR.y); // 경기장 대비: 바닥 가장자리만 어둡게 (캐릭터·이펙트는 이 위에 그려짐)
    if (!V && !b.cam) drawWallHits(ctx, b); // 벽 반응
    for (const f of b.fx) drawFx(ctx, f, 0);
    for (const f of b.visualFx) drawFx(ctx, f, 0);
    drawWater(ctx, b);
    if (b.stage.circle && !b.stage.circle.hidden) { const C = b.stage.circle, R = b.circleR(); if (!(V && o.capsule && o.capsule(ctx, C, R, C.r0, capsuleBody))) capsuleBody(ctx, C, R, C.r0); capsuleRing(ctx, C, R, b.circleR(b.time + 3), b.time); } // o.capsule: 직접 플레이 캐시
    if (b.balls.length && !(V && o.stand)) drawBalls(ctx, b.balls); // 직접 플레이: 공은 3D 로 따로
    if (b.iceSegs.length) drawIceWalls(ctx, b);
    if (b.stage.pads) drawPads(ctx, b, b.time);
    for (const bl of b.buildings) if (bl.dead) drawRubble(ctx, bl);
    for (const f of b.fx) if (f.type === 'crack') drawCrack(ctx, f);
    for (const f of b.fx) if (f.type === 'ripple') {
      const p = clamp(f.t / f.dur, 0, 1), start = f.big ? 6 : 4, reach = f.big ? 22 : 12;
      ctx.save(); ctx.translate(f.x, f.y); ctx.scale(1, 0.4);
      ctx.strokeStyle = '#b5e9ff'; ctx.lineWidth = 1;
      for (let i = 0; i < 2; i++) {
        const q = p - i * 0.16; if (q < 0) continue;
        ctx.globalAlpha = (i ? 0.22 : 0.5) * (1 - p);
        ctx.beginPath(); ctx.arc(0, 0, start + reach * easeOut(q), 0, Math.PI * 2); ctx.stroke();
      }
      ctx.strokeStyle = '#f0fcff'; ctx.globalAlpha = 0.65 * (1 - p) ** 2;
      const r = start + reach * easeOut(p);
      for (let i = 0; i < 3; i++) {
        const a = i * Math.PI * 2 / 3 + p * 0.4;
        ctx.beginPath(); ctx.arc(0, 0, r, a, a + 0.5); ctx.stroke();
      }
      ctx.restore();
    }
    if (window.BattleVFX) BattleVFX.drawExtras(ctx, b, 0);
    for (const t of b.tele) drawTele(ctx, t);
    if (b.finisher && b.finisher.t < b.finisher.dur && !V) {
      const f = b.finisher, p = f.t / f.dur;
      ctx.save(); ctx.fillStyle = '#090b18'; ctx.globalAlpha = 0.45 * Math.sin(Math.PI * p) ** 0.5;
      ctx.fillRect(0, 0, W, H); ctx.restore();
      if (f.winner) glowAt(ctx, f.winner.x, f.winner.y - 20, 65, '#ffe3a0', 0.6 * Math.sin(Math.PI * p));
    }
    if (!V && b._ghosts) { // 회피 잔상: 팀 색 실루엣이 0.28초에 걸쳐 사라짐 (캐릭터 아래 층)
      b._ghosts = b._ghosts.filter(g => b.visualTime - g.t < 0.28);
      for (const g of b._ghosts) { ctx.save(); ctx.globalAlpha = 0.5 * (1 - (b.visualTime - g.t) / 0.28); ctx.translate(Math.round(g.x), Math.round(g.y)); ctx.scale(g.sx * g.zk, g.zk); Sprites.drawTint(ctx, g.s, g.fr, g.col); ctx.restore(); }
      ctx.globalAlpha = 1;
    }
    // 유닛과 건물을 y 순서로 그림
    if (V) for (const u of b.u) shadow3(ctx, u, b);
    const list = [...(V ? [] : b.u.map(u => ({ y: u.y, u }))), ...b.buildings.filter(x => !x.dead && !(V && !x.draw)).map(bl => ({ y: bl.y + bl.h, bl })), ...STAGE_HOOKS.flatMap(h => h.sortItems ? h.sortItems(b) : [])].sort((a, c) => a.y - c.y); // sortItems: 스테이지 물체(인형 등) y 정렬
    for (const it of list) {
      if (it.u) { drawUnit(ctx, it.u, b); if (!it.u.aoHid) drawO2(ctx, it.u, it.u.x + it.u.kx, it.u.y + it.u.ky); } // aoHid: 아오오니 옷장·문 숨김 중엔 산소 게이지도 숨김
      else if (V && o.stand && (it.bl || it.x != null)) o.stand.push(it.bl ? { x: it.bl.x + it.bl.w / 2, y: it.bl.y + it.bl.h, w: it.bl.w, draw: c => it.bl.draw ? drawBuilding(c, it.bl) : 0 } : { x: it.x, y: it.y, h: it.h, hl: it.hl, draw: it.draw }); // 직접 플레이: 물체마다 세워 그림 (x 가 있는 sortItems · 특수 건물)
      else if (it.draw) it.draw(LC);
      else drawBuilding(LC, it.bl);
    }
    LC.globalAlpha = 1;
    for (const h of STAGE_HOOKS) if (h.drawOver) { const c = RT(h); h.drawOver(c, b); c.globalAlpha = 1; }
    if (V && o.route) o.route(null);
    LC.globalAlpha = 1;
    if (!V) for (const u of b.u) drawBarrier(ctx, u, b);
    for (const f of b.fx) { if (f.type === 'wire') drawWireFx(ctx, f, b); else if (f.type === 'garrote') drawGarrote(ctx, f, b); }
    if (!V) for (const u of b.u) { if (u.counter) drawCounter(ctx, u, b); drawPips(ctx, u, b); }
    for (const p of b.proj) if (!(V && o.noProj && p.kind !== 'wire')) drawProj(ctx, p); // noProj: 투사체는 direct.js 가 공중에 세워 그림
    { const ctx = LC; // 위층 이펙트·입자 (직접 플레이에선 세워 그릴 그림으로)
    for (const f of b.fx) drawFx(RT(f), f, 1);
    for (const f of b.visualFx) drawFx(RT(f), f, 1);
    if (window.BattleVFX) BattleVFX.drawExtras(RT('vfxExtras'), b, 1);
    if (V && o.route) o.route(null);
    for (const p of b.parts) {
      if (window.BattleVFX && BattleVFX.particle(ctx, p)) continue;
      const a = clamp(p.life / p.max, 0, 1);
      if (p.soft) { ctx.globalAlpha = a * 0.5; ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - a * 0.6), 0, 6.28); ctx.fill(); continue; }
      if (p.glow) glowAt(ctx, p.x, p.y, p.size * 3, p.color, a * 0.25);
      ctx.globalAlpha = a; ctx.fillStyle = p.color;
      if (p.line) {
        ctx.strokeStyle = p.color; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 0.04, p.y - p.vy * 0.04); ctx.stroke();
      } else ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), Math.ceil(p.size), Math.ceil(p.size));
    }
    ctx.globalAlpha = 1;
    for (const h of STAGE_HOOKS) if (h.drawTop) { const c = RT(h); h.drawTop(c, b); c.globalAlpha = 1; } // 최상단 레이어 (아이돌 무대 관객/중계 화면 등; 글자 HUD 아래)
    if (V && o.route) o.route(null);
    ctx.globalAlpha = 1; }
    b._v3dStand = null;
    if (V) { ctx.restore(); return; } // 글자·말풍선·K.O. 는 3D 화면에서 세워서 그림
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of b.texts) if (t.bubble) { // 말풍선 (캐릭터를 따라감, 화면 안으로 보정)
      const p = t.t / t.dur, u = t.u;
      ctx.globalAlpha = p < 0.08 ? p / 0.08 : p > 0.8 ? 1 - (p - 0.8) / 0.2 : 1;
      ctx.font = `bold ${t.size}px "Galmuri11", "Malgun Gothic", sans-serif`;
      const w = ctx.measureText(t.txt).width + 10, h = 14;
      const bx = clamp(u.x - w / 2, AR.x + 2, AR.x + AR.w - 2 - w), by = Math.max(AR.y + 2, u.y - 64 - u.pad * 2.2 - b.airZ(u) - h);
      ctx.fillStyle = 'rgba(20,18,30,0.82)'; ctx.strokeStyle = 'rgba(255,240,200,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, by, w, h, 4) : ctx.rect(bx, by, w, h); ctx.fill(); ctx.stroke();
      const tx = clamp(u.x, bx + 6, bx + w - 6); ctx.beginPath(); ctx.moveTo(tx - 3, by + h); ctx.lineTo(tx, by + h + 4); ctx.lineTo(tx + 3, by + h); ctx.fill();
      ctx.fillStyle = t.color; ctx.textAlign = 'center'; ctx.fillText(t.txt, bx + w / 2, by + h / 2 + 0.5);
    }
    ctx.globalAlpha = 1;
    for (const t of b.texts) {
      if (t.bubble) continue;
      const { pop, alpha, rise } = numAnim(t);
      ctx.globalAlpha = alpha;
      ctx.font = `bold ${Math.round(t.size * pop)}px "Galmuri11", "Malgun Gothic", sans-serif`;
      const y = t.y - (t.impact ? 26 : 18) * rise, x = t.x + (t.dx || 0) * rise;
      ctx.lineWidth = t.impact ? 4 : 3; ctx.strokeStyle = 'rgba(20,18,30,0.85)'; ctx.strokeText(t.txt, x, y);
      ctx.fillStyle = t.color; ctx.fillText(t.txt, x, y);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // 접전 긴장감: 양 팀 체력이 모두 30% 이하면 경기장 가장자리가 옅게 붉어지며 천천히 맥박 (0.6초에 걸쳐 들어옴, 화면 전용)
    if (!V && !b.cam && !b.over && !b.escape) {
      const fr = [0, 1].map(t => { const m = b.u.filter(u => u.team === t && !u.summon); const mx = m.reduce((a, u) => a + u.maxHp, 0) || 1; return m.reduce((a, u) => a + Math.max(0, u.hp), 0) / mx; });
      if (fr[0] <= 0.3 && fr[1] <= 0.3) { if (b._tenseAt == null) b._tenseAt = b.visualTime; const k = Math.min(1, (b.visualTime - b._tenseAt) / 0.6); ctx.save(); ctx.globalAlpha = k * (0.55 + 0.35 * Math.sin(b.visualTime * 4)); ctx.drawImage(tenseVig(), AR.x, AR.y); ctx.restore(); }
      else b._tenseAt = null;
    }
    // 카메라 흔들림에서 분리된 결정타 타이틀. HUD를 가리지 않는다.
    drawKO(ctx, b, AR.y + 48);
  }
  function drawKO(ctx, b, ty) {
    if (b.finisher && b.finisher.t < b.finisher.dur) {
      const f = b.finisher, p = f.t / f.dur;
      ctx.save(); ctx.globalAlpha = Math.min(1, f.t / 0.09, (f.dur - f.t) / 0.22);
      ctx.translate(W / 2, ty); ctx.scale(1 + 0.22 * (1 - easeOut(Math.min(1, p * 5))), 1);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = '900 italic 32px "Malgun Gothic", sans-serif';
      ctx.strokeStyle = '#171321'; ctx.lineWidth = 6; ctx.strokeText('K.O.', 0, 0);
      ctx.fillStyle = '#ffe3a0'; ctx.fillText('K.O.', 0, 0);
      ctx.fillStyle = '#ffe3a0'; ctx.fillRect(-56, 24, 112 * easeOut(Math.min(1, p * 4)), 2);
      ctx.restore();
    }
  }
  // 상단 UI(DOM) 위 오버레이: 상단 UI 영역에 걸친 캐릭터 스프라이트만 한 번 더 그림 (UI 영역으로 클립 → 같은 자리 픽셀만 덮어 이중으로 보이지 않음, 그림자 제외)
  function drawTopUnits(c2, b, res, hudH) {
    c2.setTransform(1, 0, 0, 1, 0, 0); c2.clearRect(0, 0, c2.canvas.width, c2.canvas.height);
    if (!b || !hudH || b.cam) return;
    const L = b.u.filter(u => !u.hidden && !(window.topHideUnit && window.topHideUnit(b, u)) && (u.y + u.ky - b.airZ(u)) - 90 * (u.size || 1) * (1 + b.airZ(u) / 110) < hudH + 6);
    const HK = STAGE_HOOKS.filter(h => h.drawAboveUI); // 듀얼 몬스터 등 (몸체 스프라이트만)
    if (!L.length && !HK.length) return;
    c2.setTransform(res, 0, 0, res, 0, 0); c2.imageSmoothingEnabled = false;
    c2.save(); c2.beginPath(); c2.rect(0, 0, W, hudH); c2.clip();
    if (b.zoom) { const z = b.zoom, k = 1 + z.k * Math.sin(Math.PI * Math.min(1, z.t / z.dur)); c2.translate(z.x, z.y); c2.scale(k, k); c2.translate(-z.x, -z.y); }
    if (b._shk) c2.translate(b._shk[0], b._shk[1]);
    b._topPass = true;
    const TS = b.gTS && b.gTS.foe && b.gTS.foe.status('gStop') ? b.gTS : null; // 시간 정지 회색조
    try { for (const u of L.sort((a, c) => a.y - c.y)) { c2.filter = TS && u !== TS.owner ? 'grayscale(1)' : 'none'; drawUnit(c2, u, b); c2.globalAlpha = 1; } c2.filter = TS ? 'grayscale(1)' : 'none'; for (const h of HK) { h.drawAboveUI(c2, b); c2.globalAlpha = 1; } } finally { b._topPass = false; c2.restore(); }
  }
  const BLD_COL = b => { const s = b.style % 3; return { wall: WALL[s], roof: ROOF[s] }; }; // 직접 플레이 3D 건물 상자 색
  return { draw, thumb, glowAt, drawTopUnits, drawUnit, heldWeapon, drawHeldWeapon, drawBarrier, drawCounter, drawPips, drawO2, drawKO, BLD_COL, drawProj, swingPose, drawFx };
})();

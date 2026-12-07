/* 공통 전투 효과음 — 스매시 스타일.
   1) assets/sfx/*.ogg (Kenney CC0) 샘플을 decodeAudioData로 미리 캐시
   2) WebAudio 바디 레이어(서브 쿵 + 노이즈만, 비프/톤 없음) — 샘플이 없거나 실패하면 단독 폴백
   마스터: 컴프레서 + 가벼운 컨볼버 리버브. API: Sfx.play(name, opts?), Sfx.toggle(v), Sfx.enabled, Sfx.volume(v) */
const Sfx = (() => {
  let ctx = null, master = null, comp = null, dry = null, verb = null, noiseBuf = null, on = true, voices = 0, vol = 0.5;
  const last = new Map();
  const GAP = { bump: 90, bumpHard: 120, wall: 70, melee: 45, shot: 60, projHit: 45, big: 90, whiff: 90, crit: 70, status: 140, stun: 200, buff: 200,
    ko: 500, ui: 35, start: 400, dash: 120, jump: 150, land: 150, splash: 200, boom: 120 };
  const MAX = 8;
  const BASE = 'assets/sfx/';
  const verU = u => typeof assetV === 'function' ? assetV(u) : u; // ?v=버전 (캐시 무효화)
  // 이벤트 → 샘플 후보 (랜덤 선택), 게인
  // 이벤트 → 샘플 후보 [이름들, 게인, 재생속도]. 전부 실제 녹음(어쿠스틱) 소스.
  const SAMPLES = {
    melee: [['impactPunch_medium_000', 'impactPunch_medium_001', 'impactPunch_medium_002'], 0.9],
    big: [['impactPunch_heavy_000', 'impactPunch_heavy_001', 'impactPunch_heavy_002'], 1.0, 0.85],
    crit: [['impactPunch_heavy_001', 'impactPunch_heavy_002'], 0.9],
    projHit: [['impactSoft_medium_000', 'impactPlate_light_000'], 0.8],
    bump: [['wall_user'], 0.8],
    bumpHard: [['wall_user'], 1.0],
    wall: [['wall_user'], 1.0],
    shot: [['knifeSlice2'], 0.6],
    whiff: [['knifeSlice'], 0.6],
    status: [['impactWood_light_000'], 0.6],
    stun: [['impactBell_heavy_000'], 0.4],
    buff: [['handleCoins'], 0.6],
    ui: [['metalClick'], 0.6],
    start: [['metalPot1'], 0.7],
    ko: [['impactPunch_heavy_000'], 1.0, 0.75],
    dash: [['cloth1'], 0.8],
    jump: [['cloth2'], 0.7],
    land: [['footstep_concrete_000', 'impactSoft_heavy_000'], 0.8],
    splash: [['footstep_snow_000'], 0.9, 0.8],
    boom: [['impactMining_000'], 1.0, 0.6],
  };
  // 활성 이벤트 화이트리스트: 나머지는 무음(no-op). 다시 켜려면 여기에 추가.
  const ENABLED = new Set(['wall', 'bump', 'bumpHard']);
  const RAW = new Set(['wall', 'bump', 'bumpHard']); // 사용자 음원 그대로, 레이어/리버브 없음
  // 이 이벤트들은 샘플만 (합성 레이어 없음)
  const PURE = new Set(['wall', 'ui', 'buff', 'status', 'stun', 'start', 'shot', 'whiff', 'jump', 'dash']);
  // 속성 플레이버 (실제 녹음 레이어)
  const ELEM = { fire: ['cloth4', 0.5], ice: ['impactGlass_light_000', 0.5], dark: ['impactMetal_heavy_000', 0.35, 0.7],
    elec: ['metalLatch', 0.5], light: ['impactGlass_medium_000', 0.35, 1.2], slash: ['drawKnife1', 0.4], blunt: ['impactPlate_light_000', 0.3] };
  const KO_STING = [['impactBell_heavy_002', 0.5, 0.25], ['metalPot2', 0.5, 0.35]];
  const crit_RING = ['impactMetal_light_000', 0.45];
  // ---- 캐릭터 효과음 (js/sfxchar.js 내장 mp3) ----
  // CHAR[캐릭터 id][이벤트] = 샘플 이름들 (여럿이면 차례로 번갈아 재생 — 난수 미사용). 이벤트: basic(기본 공격), 스킬 id(시전 순간), 그 밖은 코드의 charSfx 호출 지점
  const CHAR = {
    swordsman: { basic: ['c_sw_slash'], dashSlash: ['c_sw_dash'], dashSlashHit: ['c_sw_slash'] },
    archer: { basic: ['c_ar_shoot'], volley: ['c_ar_shoot'], volleyFly: ['c_ar_fly'], backStep: ['c_ar_sand'] },
    mage: { teleport: ['c_mg_tele'], meteor: ['c_mg_meteor'] },
    tank: { basic: ['c_tk_swing'], ironWall: ['c_tk_shield'] },
    assassin: { basic: ['c_as_dagger'], shadowStrike: ['c_as_shadow1', 'c_as_shadow2'] },
    lancer: { basic: ['c_ln_thrust'], lanceCharge: ['c_ln_dash'], lanceHit: ['c_ln_thrust'] },
    priest: { holyLight: ['c_pr_holy'] },
    berserker: { basic: ['c_bs_swing'], rage: ['c_bs_rage'] },
    reinhardt: { basic: ['c_rh_hammer'], rCharge: ['c_rh_cstart'], charging: ['c_rh_cloop'], chargeImpact: ['c_rh_cbang'], fireStrike: ['c_rh_fire'] },
    evelyn: { basic: ['c_ev_kick'], garrote: ['c_ev_garrote'], wireSnatch: ['c_ev_wire'], burst: ['c_ev_boom'] },
    kidomusha: { basic: ['c_kd_blade'], ghostHit: ['c_kd_ghost1', 'c_kd_ghost2', 'c_kd_ghost3', 'c_kd_ghost4'], oni: ['c_kd_oni'], spirit: ['c_kd_spirit'] },
    duck: { quack: ['c_dk_quack'], peckHit: ['c_dk_peck'], flap: ['c_dk_flap'] }, // 꽥꽥!·쪼기(쪼기 시작 순간)·푸드덕!
    galford: { basic: ['c_gf_slash'], galMegaSlash: ['c_gf_slash'], galGrab: ['c_gf_grab'], galClone: ['c_gf_clone'], galLand: ['c_gf_land'], plasmaDog: ['c_gf_bark'], dogDrop: ['c_gf_bark'], galShockFire: ['c_gf_shock'] }, // 회익베기(기본 공격·메가 연속 베기)·잡기 성공·분신술·동반 낙하 착지·멍!(포피 스킬 시전)·전기 투사체(발사 순간)
    blade: { bladeThrow: ['c_bl_throw'] }, // 블레이드 투척: 표식 후 칼날 8개 연속 투척 (한 개마다)
    yugi: { draw: ['c_yg_draw'] }, kaiba: { draw: ['c_yg_draw'] }, ghoul: { draw: ['c_yg_draw'] }, // 카이바·구울즈도 같은 카드 엔진 드로우 소리
    // 드로우 (카드 뽑는 순간, 효과 드로우 포함)
    rudelian: { basic: ['c_rd_slash'], hellInferno: ['c_rd_inferno'], darkParallel: ['c_rd_dark'], hellFire: ['c_rd_fire'], deepBloodEye: ['c_rd_eye'] }, // 치잉베기 = 마검 기본 공격
    schurf: { absorb: ['c_sc_absorb'], dustTornado: ['c_sc_tornado'], schTransform: ['c_sc_trans'], dragonBreath: ['c_sc_dragon'] }, // 드래곤불뿜기: 최후의 변신 → 드래곤 불길 시작 순간 1회 (원본 12초)
    lamia: { lmArm: ['c_lm_plant'], lmSpreadFire: ['c_lm_calc'], lmCircleFire: ['c_lm_circle'], lmFreezeHit: ['c_lm_freeze'], lmSlap: ['c_lm_slap'], lmGrab: ['c_lm_laugh'] }, // 절대계산설치(팔 설치)·절대계산(산개 광선 발사)·광역광선(서클 발사)·얼어붙는 듯한 땅(빙결 착탄)·찰싹(뺨)·후훗..음 흐(스탠드가 붙잡아 '후후훗')
    mystic: { mysticBall: ['c_my_ball'], controlWall: ['c_my_ctlwall'], positioning: ['c_my_posset'], posReturn: ['c_my_posret'], accelerate: ['c_my_accel'], replace: ['c_my_replace'], seal: ['c_my_seal'] },
    // 라미아 이후 캐릭터: ElevenLabs 생성 소리 (js/sfxchar2.js, tools/build_sfx_new.cjs).
    michuhen: { basic: ['c_mc_basic'], mcQuick: ['c_mc_quick'], mcDump: ['c_mc_dump'], mcRicochet: ['c_mc_ricochet'], mcThrow: ['c_mc_throw'], mcRecall: ['c_mc_recall'], mcReload: ['c_mc_reload'] },
    berzebut: { basic: ['c_bz_basic'], bzScythe: ['c_bz_scythe'], bzSlam: ['c_bz_slam'], bzHole: ['c_bz_hole'], bzSplit: ['c_bz_split'], bzRose: ['c_bz_rose'], bzThorns: ['c_bz_thorns'] },
    sans: { basic: ['c_sn_basic'], snBones: ['c_sn_bones'], snBlue: ['c_sn_blue'], snGaster: ['c_sn_gaster'], snGravity: ['c_sn_gravity'], snTele: ['c_sn_tele'] },
    genji: { basic: ['c_gj_basic'], gjFan: ['c_gj_fan'], gjTriple: ['c_gj_triple'], gjDeflect: ['c_gj_deflect'], gjDash: ['c_gj_dash'], gjClimb: ['c_gj_climb'], gjBlade: ['c_gj_blade'] },
    army: { basic: ['c_ar_basic'], arFire: ['c_ar_fire'], arAim: ['c_ar_aim'], arSpray: ['c_ar_spray'], arGrenade: ['c_ar_grenade'], arRoll: ['c_ar_roll'], arGear: ['c_ar_gear'], arWhistle: ['c_ar_whistle'], arCollect: ['c_ar_collect'] },
    okuyasu: { basic: ['c_ok_basic'], okSwat: ['c_ok_swat'], okFace: ['c_ok_face'], okBarrage: ['c_ok_barrage'], okWarp: ['c_ok_warp'], okErase: ['c_ok_erase'] },
    josuke: { basic: ['c_js_basic'], jsFix: ['c_js_fix'], jsRestore: ['c_js_restore'], jsShard: ['c_js_shard'], jsComb: ['c_js_comb'] },
    jonathan: { basic: ['c_jj_basic'], jjSilver: ['c_jj_silver'], jjScarlet: ['c_jj_scarlet'], jjWater: ['c_jj_water'], jjHeart: ['c_jj_heart'], jjCoward: ['c_jj_coward'], jjSpeedwagon: ['c_jj_speedwagon'], jjHate: ['c_jj_hate'] },
    dio: { basic: ['c_di_basic'], dioFreeze: ['c_di_freeze'], dioSplit: ['c_di_split'], dioMonkey: ['c_di_monkey'], dioWry: ['c_di_wry'], dioRipper: ['c_di_ripper'], dioExtract: ['c_di_extract'] },
    trunks: { basic: ['c_tr_basic'], trTrough: ['c_tr_trough'], trIgnore: ['c_tr_ignore'], trFridge: ['c_tr_fridge'], trSword: ['c_tr_sword'], trMasenko: ['c_tr_masenko'] },
    lizard: { basic: ['c_lz_basic'], lzRoller: ['c_lz_roller'], lzFireball: ['c_lz_fireball'], lzPad: ['c_lz_pad'] },
    dao: { basic: ['c_da_basic'], daoBubble: ['c_da_bubble'], daoMissile: ['c_da_missile'], daoUfo: ['c_da_ufo'], daoMine: ['c_da_mine'], daoDrift: ['c_da_drift'] },
    aooni: { basic: ['c_ao_basic'], aoChase: ['c_ao_chase'], aoSlam: ['c_ao_slam'], aoCloset: ['c_ao_closet'], aoDoor: ['c_ao_door'] },
    jackO: { basic: ['c_jk_basic'], jackStep: ['c_jk_step'], jackTower: ['c_jk_tower'], jackHead: ['c_jk_head'], jackFlame: ['c_jk_flame'], jackLamp: ['c_jk_lamp'] },
    slasher: { basic: ['c_bz_basic'], slDash: ['c_gj_dash'], slSpin: ['c_bz_scythe'], slStorm: ['c_gj_blade'], slThrow: ['c_bz_split'], slWheel: ['c_lz_roller'] }, // 슬래셔: 전용 소리는 아직 없음 → 낫(베르제뷔트)·돌진/칼날(겐지)·굴림(리자드) 소리를 빌려 씀
    dartagnan: { basic: ['c_gj_basic'], dtQuick: ['c_gj_triple'], dtShot: ['c_ar_fire'], dtPierce: ['c_gj_dash'] }, // 달타냥: 전용 소리는 아직 없음 → 겐지(기본·삼연·돌진)·육군보병(총) 소리를 빌려 씀. 스프링은 패시브라 소리 없음
    simyoung: { basic: ['c_ok_basic'], syGuard: ['c_mc_throw'] }, // 심영: 전용 소리는 아직 없음 → 다른 캐릭터 소리를 빌려 씀 (대폭발은 공용 boom)
    pong: { basic: ['c_ok_basic'], pgPlane: ['c_da_ufo'], pgKick: ['c_ok_swat'], pgGlove: ['c_mc_throw'] }, // 퐁: 전용 소리 없음 → 다른 캐릭터 소리를 빌려 씀 (물폭탄 설치는 소리 없음 — 0.6초마다 날 수 있어 시끄러움)
  };
  const CSTAT = { poison: ['c_st_poison1', 'c_st_poison2'], paralysis: ['c_st_para'], petrify: ['c_st_petri1', 'c_st_petri2'], heal: ['c_st_heal'] }; // 상태이상 (캐릭터 공통)
  const C_VOL = 0.8, C_GAP = 90, C_MAX = 6; // 캐릭터 소리 전체 음량, 같은 소리 최소 간격(ms), 동시 재생 상한
  const cTurn = new Map(); let cVoices = 0;
  const cSrc = new Set(); // 재생 중인 캐릭터 소리 노드 (판/화면 전환 시 stopChar로 정지 — 드래곤불뿜기 12초 등 긴 소리)
  // 특정 유닛이 낸 재생 중 캐릭터 소리만 정지 (쓰러짐 시: js/main.js charDeathSync). 상대 소리·일반 효과음·이후 새로 나는 소리는 그대로
  function stopCharOf(owner) { if (!owner) return 0; let n = 0; for (const s of cSrc) if (s._owner === owner) { try { s.onended = null; s.stop(); } catch (e) { /* 이미 끝남 */ } cSrc.delete(s); n++; } return n; }
  function stopChar() { for (const s of cSrc) { try { s.onended = null; s.stop(); } catch (e) { /* 이미 끝남 */ } } cSrc.clear(); cVoices = 0; }
  function playChar(list, key, owner) {
    if (hold || !(on || rec) || !list || !list.length) return;
    const c = ac(); if (!c) return;
    const now = performance.now(); if (now - (last.get(key) || 0) < C_GAP || cVoices >= C_MAX) return;
    const i = cTurn.get(key) || 0, n = list[i % list.length], b = bufs.get(n); if (!b) return;
    last.set(key, now); cTurn.set(key, i + 1);
    try { const G = window.SFX_CHAR_GAIN || {}; const s = sample(n, C_VOL * (G[n] || 1), 1, 0, 0); if (s) { s._owner = owner || null; cSrc.add(s); s.onended = () => cSrc.delete(s); cVoices++; setTimeout(() => { cVoices = Math.max(0, cVoices - 1); }, Math.min(1200, b.duration * 1000)); } } catch (e) { /* 소리 실패 무시 */ }
  }
  const bufs = new Map();
  let loading = false;

  function ac() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    if (!ctx) {
      ctx = new AC();
      comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16; comp.knee.value = 8; comp.ratio.value = 5; comp.attack.value = 0.002; comp.release.value = 0.16;
      comp.connect(ctx.destination);
      master = ctx.createGain(); master.gain.value = vol; master.connect(comp);
      dry = ctx.createGain(); dry.connect(master);
      verb = ctx.createConvolver(); verb.buffer = impulse(0.9, 3.2);
      const wet = ctx.createGain(); wet.gain.value = 0.18; verb.connect(wet); wet.connect(master);
      preload();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function impulse(sec, decay) {
    const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  function preload() {
    if (loading) return; loading = true;
    const names = new Set();
    for (const k of ENABLED) if (SAMPLES[k]) SAMPLES[k][0].forEach(n => names.add(n));
    for (const T of [...Object.values(CHAR), CSTAT]) for (const k in T) T[k].forEach(n => { if (window.SFX_DATA && window.SFX_DATA[n]) names.add(n); }); // 캐릭터 소리는 내장본만
    names.forEach(n => {
      const emb = window.SFX_DATA && window.SFX_DATA[n];
      if (emb) { const bin = atob(emb), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
        ctx.decodeAudioData(a.buffer, b => bufs.set(n, b), () => {}); return; }
      fetch(verU(BASE + n + '.ogg')).then(r => r.ok ? r : fetch(verU(BASE + n + '.wav'))).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); })
      .then(a => new Promise((ok, no) => ctx.decodeAudioData(a, ok, no))).then(b => bufs.set(n, b)).catch(() => {}); });
  }
  // 출력 버스: 드라이 + 리버브 센드
  function out(send) { const g = ctx.createGain(); g.connect(dry); if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s); s.connect(verb); } return g; }
  function sample(n, gain, rate, delay, send) {
    const b = bufs.get(n); if (!b) return false;
    const t = ctx.currentTime + (delay || 0), s = ctx.createBufferSource(), g = out(send == null ? 0.5 : send);
    s.buffer = b; s.playbackRate.value = rate || 1; g.gain.value = gain; s.connect(g); s.start(t);
    return s; // 재생 노드 (캐릭터 소리 정지 추적용, 참 값)
  }
  function env(t, dur, peak, send) {
    const g = ctx.createGain(); g.connect(out(send == null ? 0.4 : send));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + Math.min(0.006, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    return g;
  }
  function tone(freq, dur, type, peak, slide, delay, send) {
    const t = ctx.currentTime + (delay || 0), o = ctx.createOscillator();
    o.type = type; o.frequency.setValueAtTime(freq * P, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide * P), t + dur * 0.8);
    o.connect(env(t, dur, peak * V, send)); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, peak, freq, type, delay, send, sweepTo) {
    const t = ctx.currentTime + (delay || 0);
    if (!noiseBuf) { noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const src = ctx.createBufferSource(); src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.setValueAtTime(freq * P, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    src.connect(f); f.connect(env(t, dur, peak * V, send)); src.start(t); src.stop(t + dur + 0.02);
  }
  // 합성 바디 레이어: 서브 쿵(저역 사인) + 필터 노이즈만. 톤/비프/징글 없음.
  function body(k, heavy) {
    tone(140 * k, 0.2 * k, 'sine', 0.8, 40, 0, 0.1);
    noise(0.08 * k, 0.5, 2800, 'bandpass', 0, 0.5, 800);
    if (heavy) { tone(90, 0.45, 'sine', 0.8, 32, 0.04, 0.2); noise(0.35, 0.4, 1500, 'lowpass', 0.03, 0.8, 120); }
  }
  let P = 1, V = 1;
  const SYN = {
    bump() { tone(110, 0.16, 'sine', 0.6, 45); noise(0.07, 0.4, 600, 'lowpass'); },
    bumpHard() { body(1.1); },
    wall() {}, ui() {}, buff() {}, status() {}, stun() {}, start() {}, shot() {}, jump() {},
    melee() { body(1); },
    projHit() { noise(0.07, 0.45, 2400, 'bandpass', 0, 0.5, 800); tone(120, 0.14, 'sine', 0.45, 45); },
    big() { body(1.3, true); },
    crit() { body(1.15); },
    ko() { body(1.5, true); },
    whiff() { noise(0.16, 0.35, 900, 'bandpass', 0, 0.2, 4000); },
    dash() { noise(0.2, 0.35, 500, 'bandpass', 0, 0.3, 3500); },
    land() { tone(100, 0.2, 'sine', 0.6, 38); noise(0.1, 0.4, 500, 'lowpass'); },
    splash() { noise(0.4, 0.5, 1800, 'bandpass', 0, 0.6, 350); },
    boom() { tone(75, 0.6, 'sine', 0.8, 30, 0, 0.3); noise(0.6, 0.7, 2500, 'lowpass', 0, 0.8, 100); },
  };
  const SYN_LAYER = 0.55; // 샘플이 있을 때 합성 레이어 비율

  // 동영상 녹화: 압축기 출력을 MediaStreamAudioDestination 으로도 보냄 (스피커 음소거 상태여도 파일에는 들어감)
  let rec = null, hold = false;
  function recStart() {
    const c = ac(); if (!c || !c.createMediaStreamDestination) return null;
    if (!rec) { rec = c.createMediaStreamDestination(); comp.connect(rec); }
    if (!on) { try { comp.disconnect(c.destination); } catch (e) { /* 이미 끊김 */ } }
    return rec.stream;
  }
  function recStop() {
    if (!rec) return; try { comp.disconnect(rec); } catch (e) { /* 무시 */ }
    try { comp.disconnect(ctx.destination); } catch (e) { /* 무시 */ } comp.connect(ctx.destination); rec = null;
  }
  function play(name, o) {
    if (name === 'char') { if (!o) return; let id = o.id; if (!(CHAR[id] && CHAR[id][o.ev]) && o.alt && CHAR[o.alt] && CHAR[o.alt][o.ev]) id = o.alt; // 자기 소리 없으면 흡수 원본 캐릭터 소리
      return CHAR[id] ? playChar(CHAR[id][o.ev], id + ':' + o.ev, o.owner) : undefined; } // owner: 소리를 낸 유닛 (흡수 원본 소리도 낸 유닛 소유)
    if (name === 'cstat') return o ? playChar(CSTAT[o.id], 'st:' + o.id) : undefined;
    if (hold || !(on || rec) || !SYN[name] || !ENABLED.has(name)) return;
    const c = ac(); if (!c) return;
    const now = performance.now();
    if (now - (last.get(name) || 0) < (GAP[name] || 50)) return;
    if (voices >= MAX && name !== 'ko' && name !== 'start') return;
    last.set(name, now);
    voices++; setTimeout(() => { voices = Math.max(0, voices - 1); }, 220);
    try {
      const r = 1 + (Math.random() * 2 - 1) * 0.07, gv = 1 + (Math.random() * 2 - 1) * 0.15;
      const S = SAMPLES[name];
      const had = S && sample(S[0][Math.floor(Math.random() * S[0].length)], S[1] * (RAW.has(name) ? 1 : gv), RAW.has(name) ? 1 : r * (S[2] || 1), 0, RAW.has(name) ? 0 : 0.5);
      if (RAW.has(name)) return;                     // 사용자 제공 음원 그대로
      P = r; V = gv * (had ? SYN_LAYER : 1);
      if (!PURE.has(name) || !had) SYN[name]();
      const el = o && o.element;
      if (el && ELEM[el] && (name === 'melee' || name === 'big' || name === 'crit' || name === 'projHit' || name === 'status')) sample(ELEM[el][0], ELEM[el][1] * gv, r * (ELEM[el][2] || 1), 0.01, 0.7);
      if (name === 'crit') sample(crit_RING[0], crit_RING[1] * gv, r, 0.02, 0.8);
      if (name === 'ko') KO_STING.forEach(k => sample(k[0], k[1], 1, k[2], 0.9));
    } catch (e) { /* 소리 실패가 전투를 멈추면 안 됨 */ }
    P = 1; V = 1;
  }

  // 배경음악 (스테이지 전용, 지금은 바베큐 불판만): 무한 반복 AudioBufferSourceNode.loop. 루프 구간은 디코딩된 버퍼의 앞뒤 무음(|x| < 0.001)을 뺀 범위
  // bgm(tok, cmd): tok = 판(전투 객체)별 토큰, cmd = 'play' | 'pause'(위치 기억, 재개 시 이어서) | 'fade'(1초 페이드아웃 후 정지) | 'stop'
  const BGM_VOL = 0.4, BGM_FADE = 1.0;
  const bg = { tok: null, src: null, g: null, off: 0, t0: 0, done: false, bufs: {}, dec: {}, fade: null };
  function bgmBuf(name) {
    if (bg.bufs[name] || bg.dec[name] || !(window.BGM_DATA && window.BGM_DATA[name]) || !ctx) return bg.bufs[name] || null;
    bg.dec[name] = true; const bin = atob(window.BGM_DATA[name]), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i);
    ctx.decodeAudioData(a.buffer, b => { let s = b.length, e = 0; for (let c = 0; c < b.numberOfChannels; c++) { const d = b.getChannelData(c); let i = 0; while (i < d.length && Math.abs(d[i]) < 0.001) i++; let j = d.length - 1; while (j > i && Math.abs(d[j]) < 0.001) j--; s = Math.min(s, i); e = Math.max(e, j + 1); }
      b.loopA = s / b.sampleRate; b.loopB = Math.max(b.loopA + 0.05, e / b.sampleRate); bg.bufs[name] = b; }, () => {});
    return null;
  }
  function bgmKill() { if (bg.src) { try { bg.src.stop(); } catch (e) { /* 이미 정지 */ } try { bg.g.disconnect(); } catch (e) { /* 무시 */ } } bg.src = null; bg.g = null; }
  function bgmKillFade() { if (bg.fade) { try { bg.fade.s.stop(); bg.fade.g.disconnect(); } catch (e) { /* 무시 */ } bg.fade = null; } }
  function bgmPos() { const b = bg.src.buffer, L = b.loopB - b.loopA; return ((ctx.currentTime - bg.t0) % L + L) % L; }
  function bgm(tok, cmd, name = 'bbq') {
    if (tok !== bg.tok) { bgmKill(); bgmKillFade(); bg.tok = tok; bg.off = 0; bg.done = false; }
    if (cmd === 'stop') { bgmKill(); bgmKillFade(); bg.tok = null; bg.off = 0; bg.done = false; return; }
    if (cmd === 'fade') { if (bg.src && ctx) { const t = ctx.currentTime; bg.g.gain.setValueAtTime(bg.g.gain.value, t); bg.g.gain.linearRampToValueAtTime(0, t + BGM_FADE); try { bg.src.stop(t + BGM_FADE + 0.05); } catch (e) { /* 무시 */ } bgmKillFade(); bg.fade = { s: bg.src, g: bg.g }; bg.src = null; bg.g = null; } bg.done = true; return; }
    if (cmd !== 'play' || !(on || rec)) { if (bg.src) { bg.off = bgmPos(); bgmKill(); } return; } // 일시정지·소리 끔: 위치 기억
    if (bg.done || bg.src || !ctx || ctx.state !== 'running') return; // 컨텍스트는 사용자 제스처(unlock)로만 시작
    const b = bgmBuf(name); if (!b) return;
    const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = b; s.loop = true; s.loopStart = b.loopA; s.loopEnd = b.loopB;
    g.gain.value = BGM_VOL; s.connect(g); g.connect(master); s.start(0, b.loopA + bg.off); bg.t0 = ctx.currentTime - bg.off; bg.src = s; bg.g = g;
  }
  const unlock = () => ac(); // 사용자 제스처마다 오디오 시작/재개 (소리 끔·리플레이 중에도 — 녹화 오디오가 멈춘 컨텍스트로 무음 저장되는 것 방지, 소리 자체는 on 일 때만 남)
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, unlock, { passive: true }));

  return {
    play,
    toggle(v) { on = typeof v === 'boolean' ? v : !on; if (!on) stopChar(); return on; },
    bgm, bgmStop: () => bgm(null, 'stop'), bgmState: () => ({ playing: !!bg.src, fading: !!bg.fade, done: bg.done, pos: bg.src ? bgmPos() : bg.off, loop: bg.src ? [bg.src.buffer.loopA, bg.src.buffer.loopB, bg.src.loop] : null, ctx: ctx && ctx.state }), // 배경음악 (테스트용 상태)
    stopCharOf, charOwners: () => [...cSrc].map(s => s._owner && s._owner.def ? s._owner.def.id : null), // 테스트용: 재생 중 캐릭터 소리 소유자
    stopChar, // 캐릭터 효과음만 즉시 정지 (일반 효과음·합성음은 그대로). 호출: js/main.js 판 시작·리플레이 탐색/닫기·나가기
    charPlaying: () => cSrc.size, // 테스트용
    get enabled() { return on; },
    volume(v) { if (typeof v === 'number') { vol = Math.max(0, Math.min(1, v)); if (master) master.gain.value = vol; } return vol; },
    get loaded() { return bufs.size; },
    recStart, recStop, hold(v) { hold = !!v; }, prime() { return !!ac(); }, // prime: 녹화 버튼 클릭(제스처) 안에서 오디오 컨텍스트 시작/재개 // 녹화용 오디오 스트림 / 빨리감기 중 소리 막기
  };
})();
window.Sfx = Sfx;

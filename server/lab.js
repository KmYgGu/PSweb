// 진화 연구소 3·4단계: 온라인 등록 + 왕위 쟁탈전 랭킹 (탈출맵과 같은 GitHub 저장소에 lab/ranks.json 하나로 저장)
// 규칙: 캐릭터마다 최대 3개. 빈자리가 있으면 새 등록이 1위(나머지 한 칸씩 밀림). 꽉 차 있으면 1위와 한 판 → 이기면 1위(3위는 삭제), 지면 거절(순위 그대로).
// 대결은 서버가 정한 시드·맵으로 서버가 직접 돌림(클라이언트 결과·시드·맵은 받지 않음). 유전자는 항목·정수·범위·총합을 엄격히 검사(보정하지 않고 거절).
const crypto = require('crypto');
module.exports = ({ GH, C, V, SIM, game, readBody, ipHash, limited, err, send, ready, newId, now }) => {
  const G = game.AIMODE.GENE, L = game.LAB, IDS = G.ITEMS.map(it => it.id), NEW = G.ITEMS.filter(it => it.v).map(it => it.id), OLD = IDS.filter(k => !NEW.includes(k));
  const FILE = 'lab/ranks.json', DEF = () => ({ v: 1, updated: null, chars: {} });
  const MAPS = L.MAPS.filter(id => game.STAGE_DEFS[id]); // 지난 변경의 평가 맵 16개 (일반 1v1, AI 모드 가능)
  const bad = (m, code = 'bad_gene') => err(400, m, code);
  function checkGene(char, p) {
    if (!game.CHARACTERS.some(c => c.id === char)) throw bad('없는 캐릭터예요', 'bad_char');
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw bad('유전자 형식이 맞지 않아요');
    if (NEW.every(k => p[k] === undefined) && OLD.every(k => p[k] !== undefined)) p = { ...p, ...Object.fromEntries(G.ITEMS.filter(it => it.v).map(it => [it.id, it.def])) }; // t371u 이전 화면(10항목)에서 보낸 유전자: 새 항목만 기본값으로 채움 (총합 40 + 12 = 52)
    const keys = Object.keys(p); if (keys.length !== IDS.length || !IDS.every(k => keys.includes(k))) throw bad(`유전자 항목은 ${IDS.length}개 (${IDS.join(', ')}) 여야 해요`);
    let s = 0; for (const k of IDS) { const v = p[k]; if (!Number.isInteger(v) || v < G.MIN || v > G.MAX) throw bad(`'${k}' 포인트는 ${G.MIN}~${G.MAX} 정수여야 해요`); s += v; }
    if (s !== G.TOTAL) throw bad(`포인트 총합은 ${G.TOTAL}이어야 해요 (보낸 값 ${s})`);
    return Object.fromEntries(IDS.map(k => [k, p[k]]));
  }
  // 저장된 옛 10항 유전자를 14항으로 맞춤(새 항목은 기본값). 중복 비교·공개·저장에 씀
  function padP(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return p;
    let q = p;
    if (NEW.every(k => q[k] === undefined) && OLD.every(k => q[k] !== undefined)) q = { ...q, ...Object.fromEntries(G.ITEMS.filter(it => it.v).map(it => [it.id, it.def])) };
    return G.normalize(q) || q;
  }
  const pkey = p => { const n = padP(p); return n ? IDS.map(k => n[k]).join(',') : ''; };
  const pub = e => e && { id: e.id, char: e.char, charVer: e.charVer, nick: e.nick, created: e.created, p: padP(e.p), gens: e.gens, defends: e.defends || 0, via: e.via || null };
  const migrateEntry = e => { if (!e || !e.p) return e; const p = padP(e.p); if (!p) return e; return (Object.keys(e.p).length === IDS.length && IDS.every(k => e.p[k] === p[k])) ? e : { ...e, p }; };
  const migrateList = list => (list || []).map(migrateEntry);
  const migrateRanks = R => { const chars = {}; for (const [k, list] of Object.entries((R && R.chars) || {})) chars[k] = migrateList(list); return { ...(R || DEF()), chars }; };
  // 대결 시드: 서버가 정함 (암호학적 난수). 맵은 시드에서 파생 → 기록만 있으면 누구나 같은 판을 재현
  const pickSeed = () => C.LAB_TEST_SEED ? (parseInt(C.LAB_TEST_SEED, 10) >>> 0) : crypto.randomBytes(4).readUInt32LE(0);
  const mapOf = seed => MAPS[seed % MAPS.length];

  async function register(req, res) {
    ready(); const ih = ipHash(req), body = await readBody(req);
    const char = String(body.char || ''), p = checkGene(char, body.p);
    const nick = V.clean(body.nick); const te = V.textErr('닉네임', nick, 1, C.NICK_MAX); if (te) throw err(400, te, 'text');
    const gens = Number.isInteger(body.gens) && body.gens >= 0 && body.gens <= 1e7 ? body.gens : 0; // 표시용 (서버가 검증할 수 없는 값)
    if (limited('lab:h:' + ih, C.LAB_PER_HOUR, 3600000) || limited('lab:d:' + ih, C.LAB_PER_DAY, 86400000)) throw err(429, `등록(도전) 횟수 제한에 걸렸어요 (시간당 ${C.LAB_PER_HOUR}번, 하루 ${C.LAB_PER_DAY}번)`, 'rate_limited');
    const charVer = L.charVer(char); // 서버의 현재 코드 버전 (클라이언트가 보낸 버전은 쓰지 않음)
    const out = await GH.queue(async () => {
      const cur = await GH.getFile(FILE), R = cur ? cur.json : DEF(), list = (R.chars[char] || []).slice();
      if (list.some(e => pkey(e.p) === pkey(p))) throw err(409, '같은 배분의 AI가 이미 랭킹에 있어요', 'duplicate');
      const entry = { id: newId(), char, charVer, nick, created: now(), p, gens, defends: 0 }; // 접속 주소 해시는 공개 파일에 넣지 않음
      let duel = null, accepted = true;
      if (list.length >= C.LAB_KEEP) { // 왕위 쟁탈전: 1위와 한 판
        const king = list[0], seed = pickSeed(), map = mapOf(seed);
        const v = await SIM.duel({ def: { char: king.char, p: padP(king.p) }, chal: { char, p }, seed, map, maxSec: C.LAB_DUEL_SEC });
        if (!v.ok) throw err(v.timeout ? 503 : 500, v.timeout ? '대결 계산이 너무 오래 걸려요. 잠시 후 다시 시도해 주세요' : '대결 오류: ' + v.error, v.timeout ? 'duel_timeout' : 'duel_error');
        duel = { seed, map, maxSec: C.LAB_DUEL_SEC, ...v.r, def: pub(king), chal: { char, charVer, nick, p } };
        accepted = v.r.win === 'chal';
        if (accepted) entry.via = { seed, map, t: v.r.t, hp: v.r.hp, reason: v.r.reason, vs: king.id, vsNick: king.nick, vsP: king.p, vsChar: king.char, vsVer: king.charVer };
      }
      if (accepted) {
        await GH.mutate(FILE, R2 => {
          R2 = migrateRanks(R2);
          const L2 = (R2.chars[char] || []).filter(e => e.id !== entry.id);
          if (duel && (!L2[0] || L2[0].id !== duel.def.id)) throw err(409, '방금 1위가 바뀌었어요. 다시 시도해 주세요', 'king_changed');
          R2.chars[char] = [entry, ...L2].slice(0, C.LAB_KEEP); R2.updated = entry.created; return R2;
        }, `lab: ${char} ${entry.nick}${duel ? ' 왕위 쟁탈' : ''}`, DEF);
      } else {
        await GH.mutate(FILE, R2 => {
          R2 = migrateRanks(R2);
          const k = (R2.chars[char] || [])[0]; if (!k || k.id !== duel.def.id) return undefined; k.defends = (k.defends || 0) + 1; R2.updated = now(); return R2;
        }, `lab: ${char} 방어 ${duel.def.nick}`, DEF);
      }
      const after = await GH.getFile(FILE);
      return { accepted, rank: accepted ? 1 : null, entry: accepted ? pub(entry) : null, duel, ranks: ((after ? after.json : R).chars[char] || []).map(pub) };
    });
    send(res, out.accepted ? 201 : 200, { ok: true, ...out });
  }
  async function ranks(req, res) {
    ready(); const cur = await GH.getFile(FILE), R = cur ? cur.json : DEF();
    send(res, 200, { ok: true, updated: R.updated, keep: C.LAB_KEEP, maps: MAPS, chars: Object.fromEntries(Object.entries(R.chars).map(([k, v]) => [k, v.map(pub)])) });
  }
  return { register, ranks, checkGene, padP, pkey };
};

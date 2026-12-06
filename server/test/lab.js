// 진화 연구소 왕위 쟁탈전 시험 (모의 GitHub, 시드 고정): node server/test/lab.js
// A→B→C 등록(빈자리) → 순위 C,B,A / D 도전 승 → D,C,B (A 삭제) / E 도전 패 → 그대로 / 변조 유전자 거절 / 같은 입력 = 같은 판정
const { spawn } = require('child_process'), path = require('path'), fs = require('fs');
const mock = require('./mockgh.js'), game = require('../../tools/headless.js').loadGame(path.join(__dirname, '../..'));
const MP = 8096, SP = 8095, S = `http://127.0.0.1:${SP}`, SEED = 12345;
const ENV = { ...process.env, PORT: String(SP), GITHUB_API: `http://127.0.0.1:${MP}/api`, GITHUB_TOKEN: 'test-token', GITHUB_REPO: 'o/r', ALLOWED_ORIGINS: 'https://kmyggu.github.io,null', SIM_TIMEOUT_MS: '60000', LAB_TEST_SEED: String(SEED), LAB_PER_HOUR: '6' };
let child;
const startServer = () => new Promise(r => { child = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env: ENV, stdio: ['ignore', 'pipe', 'inherit'] }); child.stdout.on('data', d => { if (/server/.test(d)) r(); }); });
const call = async (method, p, body, ip = '1.1.1.1') => { const h = { 'X-Forwarded-For': ip, Origin: 'null' }; if (body !== undefined) h['Content-Type'] = 'application/json'; const r = await fetch(S + p, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const G = game.AIMODE.GENE, L = game.LAB, mk = o => G.normalize(Object.assign(G.defaults(), o));
const P = { A: mk({ evade: 12, gate: 0 }), B: mk({ evade: 0, gate: 12 }), C: mk({ approach: 8, evade: 4 }), D: mk({ stance: 12, evade: 2 }), E: mk({ wall: 10, gimmick: 0 }) };
const res = []; const ok = (n, c, info) => res.push([c ? 'PASS' : 'FAIL', n, c ? '' : JSON.stringify(info).slice(0, 400)]);
const nicks = r => (r.j && r.j.ranks || []).map(e => e.nick).join(',');
(async () => {
  const M = await mock.start(MP, { delay: 10 }); await startServer();
  try {
    let r;
    for (const [i, k] of ['A', 'B', 'C'].entries()) { r = await call('POST', '/lab/entries', { char: 'swordsman', p: P[k], nick: '유저' + k, gens: 100 }, '10.0.0.' + i); ok(`${k} 등록(빈자리) → 1위`, r.s === 201 && r.j.accepted && r.j.rank === 1 && !r.j.duel, r.j); }
    ok('A→B→C 순위 = C,B,A', nicks(r) === '유저C,유저B,유저A', nicks(r));
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: P.D, nick: '유저D' }, '10.0.0.4');
    const dd = r.j && r.j.duel;
    ok('D 도전 → 1위(C)와 대결 후 승리', r.s === 201 && r.j.accepted && dd && dd.win === 'chal' && dd.def.nick === '유저C', r.j);
    ok('D 승 → 순위 D,C,B (A 삭제)', nicks(r) === '유저D,유저C,유저B', nicks(r));
    ok('맵·시드는 서버가 정함 (평가 맵 16개 중)', dd && dd.seed === SEED && L.MAPS.includes(dd.map), dd);
    // 같은 입력 = 같은 판정 (Node 에서 같은 시드·맵·유전자로 다시)
    const lr = L.runMatch('swordsman', { p: P.C }, 'swordsman', { p: P.D }, dd.seed, dd.maxSec, null, dd.map);
    ok('서버 판정 = 로컬 재현', Math.round(lr.a * 1000) / 1000 === dd.hp[0] && Math.round(lr.b * 1000) / 1000 === dd.hp[1] && (lr.win === 1) === (dd.win === 'chal'), { lr, dd });
    fs.writeFileSync('/tmp/t362_duelD.json', JSON.stringify(dd));
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: P.E, nick: '유저E' }, '10.0.0.5');
    ok('E 도전 패 → 거절(200, accepted=false)', r.s === 200 && r.j.accepted === false && r.j.duel && r.j.duel.win === 'def', r.j);
    ok('E 패 → 순위 그대로 D,C,B, D 방어 1회', nicks(r) === '유저D,유저C,유저B' && r.j.ranks[0].defends === 1, r.j && r.j.ranks);
    // 핵 방지
    const over = { ...P.A, evade: P.A.evade + 1 };
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: over, nick: '해커' }, '10.0.0.6'); ok('변조(총합 41) 거절', r.s === 400 && r.j.code === 'bad_gene', r.j);
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: { ...P.A, evade: 13, gate: P.A.gate - 1 }, nick: '해커' }, '10.0.0.6'); ok('변조(범위 13) 거절', r.s === 400 && r.j.code === 'bad_gene', r.j);
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: { ...P.A, evade: 7.5, gate: P.A.gate + 0.5 }, nick: '해커' }, '10.0.0.6'); ok('변조(소수) 거절', r.s === 400 && r.j.code === 'bad_gene', r.j);
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: { ...P.A, hack: 1 }, nick: '해커' }, '10.0.0.6'); ok('변조(항목 추가) 거절', r.s === 400 && r.j.code === 'bad_gene', r.j);
    const old10 = Object.fromEntries(G.ITEMS.filter(it => !it.v).map(it => [it.id, it.def])); // t371u 이전 화면이 보내는 10항목(총합 40)
    r = await call('POST', '/lab/entries', { char: 'tank', p: old10, nick: '옛화면' }, '10.0.0.8'); ok('옛 10항목 유전자 → 새 항목 기본값으로 받음', r.s === 201 && r.j.entry.p.hold === 4 && Object.keys(r.j.entry.p).length === G.ITEMS.length, r.j);
    r = await call('POST', '/lab/entries', { char: 'mage', p: { ...old10, deal: 0 }, nick: '반쪽' }, '10.0.0.8'); ok('새 항목 일부만 → 거절', r.s === 400 && r.j.code === 'bad_gene', r.j);
    r = await call('POST', '/lab/entries', { char: 'tank', p: G.defaults(), nick: '새화면' }, '10.0.0.10'); ok('옛 10항 기본값과 새 14항 기본값 = 중복(409)', r.s === 409 && r.j.code === 'duplicate', r.j);
    r = await call('POST', '/lab/entries', { char: 'assassin', p: G.defaults(), nick: '새기본' }, '10.0.0.11'); ok('새 14항 기본값 등록', r.s === 201 && r.j.accepted, r.j);
    r = await call('POST', '/lab/entries', { char: 'assassin', p: old10, nick: '옛기본' }, '10.0.0.12'); ok('새 14항 기본값 등록 뒤 옛 10항 기본값 = 중복(409)', r.s === 409 && r.j.code === 'duplicate', r.j);
    r = await call('POST', '/lab/entries', { char: 'nobody', p: P.A, nick: '해커' }, '10.0.0.6'); ok('없는 캐릭터 거절', r.s === 400, r.j);
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: P.D, nick: '중복' }, '10.0.0.7'); ok('같은 배분 중복 거절', r.s === 409, r.j);
    r = await call('POST', '/lab/entries', { char: 'swordsman', p: P.A, nick: 'www.x.com' }, '10.0.0.7'); ok('닉네임 URL 거절', r.s === 400 && r.j.code === 'text', r.j);
    const codes = []; for (let i = 0; i < 7; i++) { const q = await call('POST', '/lab/entries', { char: 'archer', p: P.A, nick: 'x' }, '10.9.9.9'); codes.push(q.s); }
    ok('횟수 제한(시간당 6) → 7번째 429', codes[6] === 429, codes);
    r = await call('GET', '/lab/ranks'); ok('GET /lab/ranks', r.s === 200 && r.j.chars.swordsman.length === 3 && r.j.maps.length === 16, r.j);
    const raw = JSON.parse(Buffer.from(M.files['lab/ranks.json'].b64, 'base64').toString());
    ok('저장 파일에 주소 해시 없음', !JSON.stringify(raw).includes('"ih"'), raw);
  } catch (e) { ok('예외 없음', false, String(e.stack || e)); }
  child.kill(); M.srv.close();
  res.forEach(x => console.log(x.join(' ')));
  console.log(`${res.filter(x => x[0] === 'PASS').length}/${res.length} PASS`);
  process.exit(res.every(x => x[0] === 'PASS') ? 0 : 1);
})();

// 진화 연구소 왕위 쟁탈전 대결 워커: 게임 코드를 vm 에 올려 방어자(팀 0, P1) 대 도전자(팀 1, P2) 한 판을 결정적으로 돌림.
// 클라이언트 '대결 다시 보기'와 같은 조건: 같은 시드·맵·유전자, AI 모드, A타입, 경기 집중 끔, 1/120초 스텝 (LAB.runMatch)
const { parentPort, workerData } = require('worker_threads');
const path = require('path');
const ctx = require('../tools/headless.js').loadGame(path.join(__dirname, '..'));
try {
  const { def, chal, seed, map, maxSec } = workerData, L = ctx.LAB;
  const r = L.runMatch(def.char, { p: def.p }, chal.char, { p: chal.p }, seed, maxSec, null, map);
  // 판정: KO·기믹 탈락 등으로 승자가 있으면 그대로. 시간 초과·동시 탈락이면 남은 체력 비율이 큰 쪽, 같으면 방어자 승
  let win, reason;
  if (r.win === 0 || r.win === 1) { win = r.win === 1 ? 'chal' : 'def'; reason = 'ko'; }
  else { win = r.b > r.a + 1e-9 ? 'chal' : 'def'; reason = Math.abs(r.a - r.b) <= 1e-9 ? 'tie' : 'timeout'; }
  parentPort.postMessage({ ok: true, r: { win, reason, hp: [Math.round(r.a * 1000) / 1000, Math.round(r.b * 1000) / 1000], t: Math.round(r.t * 100) / 100 } });
} catch (e) { parentPort.postMessage({ ok: false, error: String(e && e.message || e) }); }

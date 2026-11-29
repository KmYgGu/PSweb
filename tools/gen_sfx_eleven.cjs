// ElevenLabs 효과음 후보 생성: tools/sfx_new_prompts.json 의 소리마다 N개(기본 3)를 만들어 sfx_review/ 에 저장 (git 제외).
// 키: 프로젝트 .env 의 ELEVENLABS_API_KEY (출력하지 않음). 이미 있는 파일은 건너뜀 → 중간에 멈춰도 다시 실행하면 이어서 만듦.
// 사용: node tools/gen_sfx_eleven.cjs [N=3] [동시=3]   (비교 페이지: sfx_review.html — 파일로 바로 열어도 됨)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = path.join(root, 'sfx_review');
const N = +process.argv[2] || 3, CONC = +process.argv[3] || 3;
const env = fs.readFileSync(path.join(root, '.env'), 'utf8').match(/^ELEVENLABS_API_KEY=\s*"?([^"\r\n]+)/m);
if (!env) { console.error('.env 에 ELEVENLABS_API_KEY 없음'); process.exit(1); }
const KEY = env[1].trim();
const list = JSON.parse(fs.readFileSync(path.join(__dirname, 'sfx_new_prompts.json'), 'utf8'));
fs.mkdirSync(out, { recursive: true });
const jobs = [];
for (const s of list) for (let i = 1; i <= N; i++) jobs.push({ s, i, file: path.join(out, `${s.id}__${s.ev}__${i}.mp3`) });
let done = 0, made = 0, fail = 0, stop = null;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function gen(j) {
  for (let t = 0; t < 4 && !stop; t++) {
    const r = await fetch('https://api.elevenlabs.io/v1/sound-generation', { method: 'POST', headers: { 'xi-api-key': KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: j.s.text, duration_seconds: Math.max(0.5, j.s.dur), prompt_influence: 0.45 }) }).catch(e => ({ ok: false, status: 0, text: async () => String(e) }));
    if (r.ok) { fs.writeFileSync(j.file, Buffer.from(await r.arrayBuffer())); made++; return; }
    const body = (await r.text()).slice(0, 200);
    if (r.status === 429 || r.status >= 500 || r.status === 0) { await sleep(2000 * (t + 1)); continue; }
    if (r.status === 401 || r.status === 402 || /quota|credit/i.test(body)) stop = `중단: ${r.status} ${body}`;
    console.log(`실패 ${path.basename(j.file)}: ${r.status} ${body}`); fail++; return;
  }
  fail++;
}
(async () => {
  const todo = jobs.filter(j => !fs.existsSync(j.file));
  console.log(`전체 ${jobs.length}개, 새로 만들 것 ${todo.length}개`);
  let k = 0;
  await Promise.all(Array.from({ length: CONC }, async () => { while (k < todo.length && !stop) { const j = todo[k++]; await gen(j); if (++done % 15 === 0) console.log(`${done}/${todo.length}`); } }));
  const files = fs.readdirSync(out).filter(f => f.endsWith('.mp3'));
  fs.writeFileSync(path.join(out, 'list.js'), 'window.SFX_REVIEW = ' + JSON.stringify({ n: N, list, files }) + ';\n'); // 비교 페이지가 script 로 읽음 (file:// 에서도 동작)
  console.log(`완료: 새로 ${made}개, 실패 ${fail}개${stop ? ' — ' + stop : ''}`);
})();

// 고른 ElevenLabs 효과음(tools/sfx_new_picks.txt, 후보는 sfx_review/)을 게임에 내장: js/sfxchar2.js 생성.
// 처리: 앞뒤 무음 제거 → 48kHz 스테레오 128kbps mp3 → base64. 음량은 기존 캐릭터 효과음(js/sfxchar.js)처럼 SFX_CHAR_GAIN 배율로 맞춤
//   (기존 소리들의 평균 음량 + 배율 중앙값에 맞춤, -20~+12dB, 피크 -0.5dB 이하). 소리 이름 = c_<캐릭터 약자>_<이벤트 소문자>.
// 사용: node tools/build_sfx_new.cjs   (ffmpeg 필요). 연결 표는 js/sfx.js 의 CHAR.
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..'), rev = path.join(root, 'sfx_review'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sfxnew-'));
const PF = { michuhen: 'mc', berzebut: 'bz', sans: 'sn', genji: 'gj', army: 'ar', okuyasu: 'ok', josuke: 'js', jonathan: 'jj', dio: 'di', trunks: 'tr', lizard: 'lz', dao: 'da', aooni: 'ao', jackO: 'jk' };
const ff = args => execFileSync('ffmpeg', ['-hide_banner', '-y', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
function measure(f) { // ffmpeg 는 결과를 stderr 로 냄
  const r = require('child_process').spawnSync('ffmpeg', ['-hide_banner', '-i', f, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const s = r.stderr || ''; return { mean: +(s.match(/mean_volume: (-?[\d.]+) dB/) || [])[1], max: +(s.match(/max_volume: (-?[\d.]+) dB/) || [])[1] };
}
// 기존 소리 기준 음량
const ctx = { window: {} }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(root, 'js/sfxchar.js'), 'utf8'), ctx);
const OD = ctx.window.SFX_DATA, OG = ctx.window.SFX_CHAR_GAIN || {}, eff = [];
for (const k of Object.keys(OD).filter(k => k.startsWith('c_'))) { const f = path.join(tmp, k + '.mp3'); fs.writeFileSync(f, Buffer.from(OD[k], 'base64')); const m = measure(f); if (Number.isFinite(m.mean)) eff.push(m.mean + 20 * Math.log10(OG[k] || 1)); }
eff.sort((a, b) => a - b); const TARGET = eff[eff.length >> 1];
console.log(`기존 ${eff.length}개 기준 음량(중앙값) ${TARGET.toFixed(1)} dB`);
const picks = fs.readFileSync(path.join(__dirname, 'sfx_new_picks.txt'), 'utf8').split(/\r?\n/).map(l => l.trim()).filter(l => /=\d+$/.test(l));
const DATA = {}, GAIN = {};
for (const l of picks) {
  const [k, n] = l.split('='), [id, ev] = k.split('__'), src = path.join(rev, `${k}__${n}.mp3`);
  if (!fs.existsSync(src)) { console.log('없음', src); continue; }
  const name = `c_${PF[id]}_${ev.replace(/^(mc|bz|sn|gj|ar|ok|js|jj|dio|tr|lz|dao|ao|jack)(?=[A-Z])/, '').toLowerCase()}`, dst = path.join(tmp, name + '.mp3');
  ff(['-i', src, '-af', 'silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,areverse,silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.05,areverse,afade=t=in:d=0.004',
    '-ar', '48000', '-ac', '2', '-b:a', '128k', dst]);
  const m = measure(dst); let db = Math.max(-20, Math.min(12, TARGET - m.mean)); // 생성 소리는 기존 녹음보다 훨씬 커서 줄이는 폭을 -20dB 까지 db = Math.min(db, -0.5 - m.max);
  DATA[name] = fs.readFileSync(dst).toString('base64'); GAIN[name] = +Math.pow(10, db / 20).toFixed(3);
  console.log(`${name.padEnd(16)} ← ${k}#${n}  평균 ${m.mean} dB · 피크 ${m.max} dB · 배율 ${GAIN[name]}`);
}
fs.writeFileSync(path.join(root, 'js/sfxchar2.js'), `/* 캐릭터 효과음 2 (라미아 이후 캐릭터, ElevenLabs 생성 → tools/build_sfx_new.cjs). mp3 base64 내장, 음량 배율은 SFX_CHAR_GAIN 에 추가. js/sfxchar.js 다음에 읽음 */\n`
  + `window.SFX_DATA = Object.assign(window.SFX_DATA || {}, ${JSON.stringify(DATA)});\nwindow.SFX_CHAR_GAIN = Object.assign(window.SFX_CHAR_GAIN || {}, ${JSON.stringify(GAIN)});\n`);
console.log(`js/sfxchar2.js: ${Object.keys(DATA).length}개, ${Math.round(fs.statSync(path.join(root, 'js/sfxchar2.js')).size / 1024)} KB`);
fs.rmSync(tmp, { recursive: true, force: true });

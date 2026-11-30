// 개발용: 브라우저에서 찍은 게임 화면(data URL)을 assets/tutorial/<이름>.jpg 로 저장하는 작은 서버 (튜토리얼 이미지 만들 때만 사용).
// 사용: node tools/shot_server.cjs  → 페이지에서 fetch('http://localhost:8091/save?name=bb_jump', { method: 'POST', body: canvas.toDataURL('image/jpeg', 0.82) })
const http = require('http'), fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', 'assets', 'tutorial'); fs.mkdirSync(dir, { recursive: true });
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
  if (req.method === 'OPTIONS') return res.end();
  const u = new URL(req.url, 'http://x');
  if (req.method === 'POST' && u.pathname === '/save') {
    const name = (u.searchParams.get('name') || '').replace(/[^\w-]/g, ''); if (!name) { res.statusCode = 400; return res.end('name?'); }
    let body = ''; req.on('data', d => { body += d; if (body.length > 5e6) req.destroy(); });
    req.on('end', () => { const m = body.match(/^data:image\/(jpeg|png);base64,(.+)$/); if (!m) { res.statusCode = 400; return res.end('bad'); }
      const f = path.join(dir, `${name}.${m[1] === 'png' ? 'png' : 'jpg'}`); fs.writeFileSync(f, Buffer.from(m[2], 'base64')); res.end('ok ' + path.basename(f) + ' ' + fs.statSync(f).size); });
    return;
  }
  res.end('shot server: POST /save?name=...');
}).listen(8091, () => console.log('shot server on http://localhost:8091'));

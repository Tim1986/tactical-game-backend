// Localhost-only mock for the dry self-check. Latency grows with concurrency; 1% 500s.
import http from 'node:http';
let inflight = 0; const port = +(process.argv[2] || 4599);
http.createServer((req, res) => {
  inflight++; let b = ''; req.on('data', (c) => (b += c));
  req.on('end', () => setTimeout(() => {
    inflight--; const fail = Math.random() < 0.01;
    let data = {};
    if (req.url === '/auth/login' || req.url === '/auth/refresh') data = { accessToken: 'a', refreshToken: 'r' };
    if (req.url === '/teams') data = [{ id: '11111111-1111-4111-8111-111111111111' }];
    if (req.url === '/matches') data = [{ id: '22222222-2222-4222-8222-222222222222' }];
    res.writeHead(fail ? 500 : 200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ success: !fail, data }));
  }, 5 + inflight * 3 + Math.random() * 10));
}).listen(port, '127.0.0.1', () => console.log(`mock on 127.0.0.1:${port}`));

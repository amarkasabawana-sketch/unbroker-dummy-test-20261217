// Dummy uji Unbroker Cloud untuk Nadia — TANPA API key, TANPA audio/data pribadi.
// Hanya: GET /health, GET / (info), WebSocket echo + ping, log koneksi/putus/durasi.
// Nol dependensi (WebSocket RFC6455 minimal) supaya ringan di 256 MiB.
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = process.env.PORT || 3000;
const startedAt = Date.now();
let connSeq = 0;
let totalConns = 0;
let totalBytesIn = 0;
let totalBytesOut = 0;
const live = new Map(); // id -> {since, bytesIn, bytesOut, msgs}

const ts = () => new Date().toISOString();
const log = (...a) => console.log(ts(), ...a);

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    const body = JSON.stringify({
      ok: true, dummy: true, uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      wsLive: live.size, wsTotal: totalConns,
      bytesIn: totalBytesIn, bytesOut: totalBytesOut,
      rssMiB: Math.round(process.memoryUsage().rss / 1048576),
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(body);
    return;
  }
  if (req.url === '/' ) {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('nadia-unbroker-dummy: /health dan WebSocket echo di /ws\n');
    return;
  }
  res.writeHead(404); res.end('not found\n');
});

// --- WebSocket minimal ---
function acceptKey(key) {
  return crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
}
function encodeFrame(opcode, payload) {
  const len = payload.length;
  let header;
  if (len < 126) { header = Buffer.alloc(2); header[1] = len; }
  else if (len < 65536) { header = Buffer.alloc(4); header[1] = 126; header.writeUInt16BE(len, 2); }
  else { header = Buffer.alloc(10); header[1] = 127; header.writeBigUInt64BE(BigInt(len), 2); }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key || !req.url.startsWith('/ws')) { socket.destroy(); return; }
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    `Sec-WebSocket-Accept: ${acceptKey(key)}\r\n\r\n`);
  const id = ++connSeq; totalConns++;
  const st = { since: Date.now(), bytesIn: 0, bytesOut: 0, msgs: 0, lastPong: Date.now() };
  live.set(id, st);
  log(`[ws] #${id} tersambung dari ${req.socket.remoteAddress} live=${live.size}`);
  // sapaan: klien bisa ukur latensi dari echo berikutnya
  const hello = Buffer.from(JSON.stringify({ type: 'hello', id, serverTime: ts() }));
  socket.write(encodeFrame(0x1, hello)); st.bytesOut += hello.length; totalBytesOut += hello.length;

  let buf = Buffer.alloc(0);
  let fragOp = null; let fragParts = [];
  const pingTimer = setInterval(() => {
    if (socket.destroyed) return;
    socket.write(encodeFrame(0x9, Buffer.from(String(Date.now()))));
  }, 30000);
  const statTimer = setInterval(() => {
    log(`[ws] #${id} masih hidup ${Math.round((Date.now() - st.since) / 1000)}s msgs=${st.msgs} in=${st.bytesIn}B out=${st.bytesOut}B pongAge=${Math.round((Date.now() - st.lastPong) / 1000)}s`);
  }, 300000);

  function cleanup(reason) {
    clearInterval(pingTimer); clearInterval(statTimer);
    if (live.delete(id)) {
      log(`[ws] #${id} putus (${reason}) durasi=${Math.round((Date.now() - st.since) / 1000)}s msgs=${st.msgs} in=${st.bytesIn}B out=${st.bytesOut}B live=${live.size}`);
    }
  }
  socket.on('data', (chunk) => {
    st.bytesIn += chunk.length; totalBytesIn += chunk.length;
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const op = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f; let off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const maskLen = masked ? 4 : 0;
      if (buf.length < off + maskLen + len) return;
      let payload = buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      buf = buf.subarray(off + maskLen + len);
      if (op === 0x8) { // close
        socket.write(encodeFrame(0x8, payload.subarray(0, 2)));
        cleanup('close-frame'); socket.end(); return;
      }
      if (op === 0x9) { socket.write(encodeFrame(0xA, payload)); continue; } // ping->pong
      if (op === 0xA) { st.lastPong = Date.now(); continue; } // pong
      if (op === 0x0) { fragParts.push(payload); if (!fin) continue; payload = Buffer.concat(fragParts); fragParts = []; }
      else if (!fin) { fragOp = op; fragParts = [payload]; continue; }
      const echoOp = (op === 0x0 ? fragOp : op) || 0x2;
      st.msgs++;
      // echo persis (teks/biner) — klien ukur RTT + throughput dari sini
      const frame = encodeFrame(echoOp, payload);
      socket.write(frame); st.bytesOut += payload.length; totalBytesOut += payload.length;
    }
  });
  socket.on('close', () => cleanup('socket-close'));
  socket.on('error', (e) => { log(`[ws] #${id} error ${e.message}`); cleanup('error'); });
});

process.on('SIGTERM', () => { log('[server] SIGTERM, tutup rapi'); server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5000); });
server.listen(PORT, '0.0.0.0', () => log(`[server] dummy dengar di 0.0.0.0:${PORT} /health + ws /ws`));

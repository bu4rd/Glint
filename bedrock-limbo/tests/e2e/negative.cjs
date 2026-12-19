const mc = require('minecraft-protocol'); const net = require('net'); const crypto = require('crypto');
const PORT = 25599; const SECRET = require('fs').readFileSync(process.env.SECRET_FILE || 'forwarding.secret', 'utf8').trim();
const out = (...a) => console.log(...a);
const vi = (n) => { const b = []; n >>>= 0; do { let x = n & 0x7f; n >>>= 7; if (n) x |= 0x80; b.push(x); } while (n); return Buffer.from(b); };
const str = (s) => Buffer.concat([vi(Buffer.byteLength(s)), Buffer.from(s)]);
const pkt = (id, body) => { const p = Buffer.concat([vi(id), body]); return Buffer.concat([vi(p.length), p]); };
const readVi = (b, o) => { let v = 0, i = 0, x; do { x = b[o + i]; v |= (x & 0x7f) << (7 * i); i++; } while (x & 0x80); return [v, i]; };
function rawLogin(forge) {
  return new Promise((res) => {
    const s = net.connect(PORT, '127.0.0.1'); let buf = Buffer.alloc(0); const log = [];
    s.on('connect', () => { s.write(pkt(0, Buffer.concat([vi(775), str('x'), Buffer.from([0x63, 0xdd]), vi(2)]))); s.write(pkt(0, Buffer.concat([str('Evil'), Buffer.alloc(16)]))); });
    s.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length) { const [len, n] = readVi(buf, 0); if (buf.length < n + len) break; const body = buf.subarray(n, n + len); buf = buf.subarray(n + len); const [id, k] = readVi(body, 0);
        if (id === 4) { // plugin request -> answer
          const [mid, m] = readVi(body, k); if (forge === 'refuse') s.write(pkt(2, Buffer.concat([vi(mid), Buffer.from([0])])));
          else { const data = Buffer.concat([vi(1), str('127.0.0.1'), Buffer.alloc(16, 1), str('Evil'), vi(0)]); const sig = crypto.createHmac('sha256', forge === 'good' ? SECRET : 'wrong').update(data).digest(); s.write(pkt(2, Buffer.concat([vi(mid), Buffer.from([1]), sig, data]))); }
        } else if (id === 0) { const [l, a] = readVi(body, k); log.push('KICK ' + body.subarray(k + a, k + a + l).toString()); }
        else log.push('packet 0x' + id.toString(16)); }
    });
    s.on('close', () => res(log)); setTimeout(() => { s.destroy(); }, 2500);
  });
}
(async () => {
  out('no forwarding answer      ->', await rawLogin('refuse'));
  out('forged signature          ->', await rawLogin('wrong'));
  out('correct signature (raw)   ->', await rawLogin('good'));
  await new Promise((r) => { const c = mc.createClient({ host: '127.0.0.1', port: PORT, username: 'Old', version: '1.21.11', auth: 'offline' }); c.on('error', (e) => out('old client error        ->', e.message)); c.on('kick_disconnect', (p) => out('old client kicked       ->', JSON.stringify(p))); c.on('disconnect', (p) => out('old client disconnect   ->', JSON.stringify(p))); c.on('end', r); setTimeout(r, 3000); });
  const st = await mc.ping({ host: '127.0.0.1', port: PORT, version: '26.1' }); out('status ping              ->', JSON.stringify(st).slice(0, 200));
  // garbage
  for (const g of [Buffer.from([0xfe, 0x01, 0xfa]), Buffer.alloc(40, 0xff), Buffer.concat([vi(70000), Buffer.alloc(100)]), Buffer.from([0x01, 0x07]), Buffer.concat([vi(5), vi(0), vi(775), vi(3000)])]) {
    await new Promise((r) => { const s = net.connect(PORT, '127.0.0.1'); s.on('connect', () => s.write(g)); s.on('close', r); s.on('error', r); setTimeout(() => { s.destroy(); r(); }, 1500); });
  }
  out('garbage inputs survived');
  const st2 = await mc.ping({ host: '127.0.0.1', port: PORT, version: '26.1' }); out('still serving           ->', st2.players.online, 'online');
})();

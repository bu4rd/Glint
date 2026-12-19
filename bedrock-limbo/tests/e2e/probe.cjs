// Usage: BOT_SECS=15 PORT=25577 node probe.cjs   (PORT = Velocity's port; the limbo must be a Velocity backend)
// Protocol-level client: decodes every packet with the 26.1 schema (so any malformed field throws).
const mc = require('minecraft-protocol');
const secs = +(process.env.BOT_SECS || 20);
const name = process.env.BOT_NAME || 'Tester';
const t0 = Date.now();
const log = (...a) => console.log(`[probe +${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
const c = mc.createClient({ host: '127.0.0.1', port: +(process.env.PORT || 25577), username: name, version: '26.1', auth: 'offline' });
c.removeAllListeners('select_known_packs');
c.on('select_known_packs', () => c.write('select_known_packs', { packs: [{ namespace: 'minecraft', id: 'core', version: '26.1' }] }));
const seen = {};
c.on('state', (s) => log('state ->', s));
c.on('packet', (d, meta) => {
  const key = meta.state + ':' + meta.name;
  seen[key] = (seen[key] || 0) + 1;
  if (meta.state === 'configuration' && meta.name === 'registry_data') { if (seen[key] === 1) log('registry_data first:', d.id, d.entries.length, 'entries'); return; }
  if (meta.name === 'login' && meta.state === 'play') log('PLAY login', JSON.stringify(d, (k, v) => typeof v === 'bigint' ? v.toString() : v));
  if (meta.name === 'position') { log('position', d.x, d.y, d.z); c.write('teleport_confirm', { teleportId: d.teleportId }); }
  if (meta.name === 'abilities') log('abilities', JSON.stringify(d));
  if (meta.name === 'entity_update_attributes') log('attributes', JSON.stringify(d));
  if (meta.name === 'game_state_change') log('game_state_change', JSON.stringify(d));
  if (meta.name === 'custom_payload') log('custom_payload', d.channel);
  if (meta.name === 'map_chunk') {
    log('map_chunk', d.x, d.z, 'bytes', d.chunkData.length, 'skyLight arrays', d.skyLight.length);
    try {
      const registry = require('prismarine-registry')('26.1');
      const Chunk = require('prismarine-chunk')(registry);
      const ch = new Chunk();
      ch.load(d.chunkData, 0xffffff);
      const Vec3 = require('vec3').Vec3;
      const nm = (x, y, z) => { const b = ch.getBlock(new Vec3(x, y, z)); return b.name + '#' + b.stateId; };
      log('chunk blocks: (0,0,0)=', nm(0, 0, 0), '(1,0,0)=', nm(1, 0, 0), '(0,1,0)=', nm(0, 1, 0), '(0,-1,0)=', nm(0, -1, 0), '(15,100,15)=', nm(15, 100, 15), '(0,0,1)=', nm(0, 0, 1));
      let solid = 0; for (let y = -64; y < 320; y++) for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) if (ch.getBlock(new Vec3(x, y, z)).name !== 'air') solid++;
      log('non-air blocks in whole column:', solid);
    } catch (e) { log('chunk parse error:', e.stack.split('\n').slice(0, 4).join(' | ')); }
    globalThis.__chunk = d;
  }
  if (meta.name === 'keep_alive') { log('keep_alive', String(d.keepAliveId)); c.write('keep_alive', { keepAliveId: d.keepAliveId }); }
});
c.on('error', (e) => log('ERROR', e.message));
c.on('kick_disconnect', (p) => log('KICK', JSON.stringify(p)));
c.on('end', (r) => { log('END', r); report(); process.exit(0); });
function report() { log('packet counts:', JSON.stringify(seen)); }
setTimeout(() => { log('still connected after', secs, 's'); report(); process.exit(0); }, secs * 1000);

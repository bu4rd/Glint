import asyncio, hmac, hashlib, struct, sys
N, HOLD = int(sys.argv[1]), int(sys.argv[2])
SECRET = open(__import__('os').environ.get('SECRET_FILE', 'forwarding.secret')).read().strip().encode()
def vi(n):
    out = b''
    n &= 0xffffffff
    while True:
        b = n & 0x7f; n >>= 7
        if n: out += bytes([b | 0x80])
        else: return out + bytes([b])
def s(x): x = x.encode(); return vi(len(x)) + x
def pkt(i, body=b''): p = vi(i) + body; return vi(len(p)) + p
async def rvi(r):
    v = 0; i = 0
    while True:
        b = (await r.readexactly(1))[0]; v |= (b & 0x7f) << (7 * i); i += 1
        if not b & 0x80: return v
async def rpkt(r):
    n = await rvi(r); d = await r.readexactly(n)
    i = 0; v = 0; sh = 0
    while True:
        b = d[i]; i += 1; v |= (b & 0x7f) << sh; sh += 7
        if not b & 0x80: break
    return v, d[i:]
stats = {'ok': 0, 'fail': 0}
async def client(i):
    try:
        r, w = await asyncio.open_connection('127.0.0.1', 25599)
        name = f'L{i}'
        w.write(pkt(0, vi(775) + s('x') + b'\x63\xdd' + vi(2)) + pkt(0, s(name) + b'\0' * 16))
        pid, body = await rpkt(r); assert pid == 4
        mid = body[0]
        data = vi(1) + s('127.0.0.1') + struct.pack('>QQ', 0, i + 1) + s(name) + vi(0)
        sig = hmac.new(SECRET, data, hashlib.sha256).digest()
        w.write(pkt(2, vi(mid) + b'\1' + sig + data))
        while (await rpkt(r))[0] != 2: pass          # login finished
        w.write(pkt(3))
        while True:
            pid, body = await rpkt(r)
            if pid == 0x0e: break                      # known packs
        w.write(pkt(7, vi(1) + s('minecraft') + s('core') + s('26.1')))
        while True:
            pid, body = await rpkt(r)
            if pid == 0x03: break                      # finish configuration
        w.write(pkt(3))
        stats['ok'] += 1
        end = asyncio.get_event_loop().time() + HOLD
        while asyncio.get_event_loop().time() < end:
            try: pid, body = await asyncio.wait_for(rpkt(r), 1)
            except asyncio.TimeoutError: continue
            if pid == 0x2c: w.write(pkt(0x1c, body[:8]))
        w.close()
    except Exception as e:
        stats['fail'] += 1
        if stats['fail'] <= 3: print('client error', i, repr(e))
async def main():
    ts = []
    for i in range(N):
        ts.append(asyncio.create_task(client(i))); await asyncio.sleep(0.002)
    await asyncio.sleep(2); print('joined', stats, flush=True)
    await asyncio.gather(*ts)
asyncio.run(main())

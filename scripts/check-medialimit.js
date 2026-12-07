// Run: node scripts/check-medialimit.js
// Size-cap decisions and the streaming download, against a throwaway local HTTP server (no external hosts).
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const { MB, INLINE_MAX, DOC_MAX, sendMode, mediaSize, remoteSize, fetchToTemp, sendRemote } = require('../library/mediaLimit');

// decision table
assert.strictEqual(sendMode(0), 'inline');
assert.strictEqual(sendMode(null), 'inline');
assert.strictEqual(sendMode(NaN), 'inline');
assert.strictEqual(sendMode(5 * MB), 'inline');
assert.strictEqual(sendMode(INLINE_MAX), 'inline');
assert.strictEqual(sendMode(INLINE_MAX + 1), 'document');
assert.strictEqual(sendMode(DOC_MAX), 'document');
assert.strictEqual(sendMode(DOC_MAX + 1), 'link');
assert.strictEqual(mediaSize({ fileLength: 1234 }), 1234);
assert.strictEqual(mediaSize({ fileLength: { low: 99, high: 0, toNumber() { return 99; } } }), 99);
assert.strictEqual(mediaSize(undefined), 0);

const sizes = { '/small': 1 * MB, '/doc': 20 * MB, '/huge': 60 * MB };
const server = http.createServer((req, res) => {
  const n = sizes[req.url.split('?')[0]];
  if (req.url.startsWith('/nolen')) { // chunked, no Content-Length, too big
    res.writeHead(200);
    const chunk = Buffer.alloc(MB);
    let sent = 0;
    const t = setInterval(() => { if (sent++ > 70 || res.destroyed) { clearInterval(t); res.end(); } else res.write(chunk); }, 1);
    return;
  }
  if (n === undefined) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-length': n });
  if (req.method === 'HEAD') return res.end();
  res.end(Buffer.alloc(n));
});

server.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.strictEqual(await remoteSize(base + '/doc'), 20 * MB);
    assert.strictEqual(await remoteSize(base + '/missing'), null);

    const f = await fetchToTemp(base + '/small', 'bin');
    assert.strictEqual(f.size, MB);
    assert.strictEqual(fs.statSync(f.path).size, MB);
    fs.unlinkSync(f.path);

    await assert.rejects(fetchToTemp(base + '/huge', 'bin'), (e) => e.code === 'TOOBIG', 'content-length over the cap');
    await assert.rejects(fetchToTemp(base + '/nolen', 'bin'), (e) => e.code === 'TOOBIG', 'streamed past the cap with no content-length');
    await assert.rejects(fetchToTemp(base + '/small', 'bin', { maxBytes: 100 }), (e) => e.code === 'TOOBIG');

    // sendRemote picks inline / document / link by the remote size
    const sent = [];
    const sock = { sendMessage: async (jid, c) => { sent.push(c); } };
    const m = { chat: '1@s.whatsapp.net' };
    await sendRemote(sock, m, 'video', base + '/small', 'cap');
    assert(sent[0].video && sent[0].caption === 'cap' && sent[0].mimetype === 'video/mp4');
    await sendRemote(sock, m, 'video', base + '/doc', 'cap');
    assert(sent[1].document && sent[1].mimetype === 'video/mp4' && !sent[1].video);
    await sendRemote(sock, m, 'image', base + '/huge');
    assert(/open the link/.test(sent[2].text) && sent[2].text.includes('/huge'));

    // no temp files left behind by the failed downloads
    const left = fs.readdirSync(require('path').join(__dirname, '..', 'database', 'tmp')).filter(n => n.startsWith('dl_'));
    assert.deepStrictEqual(left, []);
    console.log('check-medialimit: ok');
    server.close(); process.exit(0);
  } catch (e) { console.error(e); server.close(); process.exit(1); }
});

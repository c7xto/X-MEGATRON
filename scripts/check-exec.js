// Run: node scripts/check-exec.js
// Calls plugin execute() functions offline with fake sock/m/ctx and checks what they send.
const assert = require('assert');
const { smsg } = require('../library/manager');

const mkSock = (meta) => {
  const sock = {
    user: { id: '15550001111:7@s.whatsapp.net' }, sent: [],
    sendMessage: async (jid, c, o) => { sock.sent.push([jid, c, o]); return { key: { id: 'SENT' } }; },
    groupMetadata: async () => meta
  };
  return sock;
};
const mkCtx = (sock, m, over = {}) => {
  const replies = [];
  const ctx = { replies, reply: async (t) => { replies.push(t); }, args: [], text: '', prefix: '.', isOwner: false, isAdmin: false, ...over };
  ctx.args = ctx.text ? ctx.text.split(/\s+/) : [];
  return ctx;
};
const msg = (sock, chat, participant, text, quoted) => smsg(sock, {
  key: { id: 'ABC', remoteJid: chat, participant },
  message: { extendedTextMessage: { text, contextInfo: quoted ? { stanzaId: 'QID', participant: quoted.from, quotedMessage: quoted.message } : {} } }
});

(async () => {
  const meta = { participants: [
    { id: '1111111111@s.whatsapp.net', admin: 'admin' },
    { id: '2222222222@s.whatsapp.net', admin: null },
    { id: '3333333333@s.whatsapp.net', admin: null }
  ] };

  // tag_manager: an admin cannot mass-tag another group; owner can; own group works; reply-forward has a key
  const tag = require('../plugins/tag_manager');
  let sock = mkSock(meta);
  let m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.tag 999@g.us hi');
  let ctx = mkCtx(sock, m, { command: 'tag', text: '999@g.us hi', isAdmin: true });
  await tag.execute(sock, m, ctx);
  assert.strictEqual(sock.sent.length, 0, 'admin must not tag another group');
  assert(/Owner only/.test(ctx.replies[0]));

  ctx = mkCtx(sock, m, { command: 'tag', text: '999@g.us hi', isOwner: true });
  await tag.execute(sock, m, ctx);
  assert.strictEqual(sock.sent[0][0], '999@g.us');

  ctx = mkCtx(sock, m, { command: 'tag', text: '111@g.us hi', isAdmin: true });
  await tag.execute(sock, m, ctx);
  assert.strictEqual(sock.sent[1][0], '111@g.us');

  m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.tag', { from: '2222222222@s.whatsapp.net', message: { conversation: 'announce' } });
  ctx = mkCtx(sock, m, { command: 'tag', text: '', isAdmin: true });
  await tag.execute(sock, m, ctx);
  assert.strictEqual(sock.sent[2][1].forward.key.id, 'QID', 'reply-forward passes a message with a key');
  assert.strictEqual(sock.sent[2][1].mentions.length, 3);

  // system .reload goes through the loader, so the command map is rebuilt
  const system = require('../plugins/system');
  let reloads = 0;
  global.pluginLoader = { plugins: [1, 2], map: new Map([['a', 1], ['b', 1], ['c', 1]]), reload() { reloads++; } };
  sock = mkSock(meta);
  m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.reload');
  const sent = [];
  m.reply = async (t) => { sent.push(t); };
  await system.execute(sock, m, mkCtx(sock, m, { command: 'reload', isOwner: true }));
  assert.strictEqual(reloads, 1);
  assert(/2 plugin\(s\), 3 command\(s\)/.test(sent[0]), sent[0]);
  delete global.pluginLoader;

  // autotyping / autoreact: hooked on autoReveal, act on commands only
  const fs = require('fs'), path = require('path');
  const db = path.join(__dirname, '..', 'database');
  const files = ['autotyping.json', 'autoreact.json'].map(f => path.join(db, f));
  const saved = files.map(f => fs.existsSync(f) ? fs.readFileSync(f) : null);
  try {
    fs.mkdirSync(db, { recursive: true });
    global.pluginLoader = { map: new Map([['ping', 1]]) };
    const react = require('../plugins/autoreact');
    const typing = require('../plugins/autotyping');
    assert.strictEqual(typing.handleText, undefined);
    const plain = (body, fromMe = false) => ({ chat: '1@g.us', body, fromMe, key: { id: 'K', fromMe } });

    fs.writeFileSync(files[1], JSON.stringify({ enabled: true, mode: 'bot' }));
    sock = mkSock(meta);
    react.autoReveal(sock, plain('hello there'));
    react.autoReveal(sock, plain('.nosuchcmd'));
    assert.strictEqual(sock.sent.length, 0, 'bot mode ignores chatter and unknown commands');
    react.autoReveal(sock, plain('.ping'));
    assert.strictEqual(sock.sent.length, 1);
    assert(react.EMOJIS.includes(sock.sent[0][1].react.text));
    fs.writeFileSync(files[1], JSON.stringify({ enabled: true, mode: 'all' }));
    react.autoReveal(sock, plain('hello there'));
    react.autoReveal(sock, plain('hello there', true));
    assert.strictEqual(sock.sent.length, 2, 'all mode reacts to others, not to itself');
    fs.writeFileSync(files[1], JSON.stringify({ enabled: false, mode: 'all' }));
    react.autoReveal(sock, plain('hello'));
    assert.strictEqual(sock.sent.length, 2, 'disabled');

    fs.writeFileSync(files[0], JSON.stringify({ enabled: true }));
    sock.presence = [];
    sock.presenceSubscribe = async () => {};
    sock.sendPresenceUpdate = async (t) => { sock.presence.push(t); };
    typing.autoReveal(sock, plain('hello there'));
    typing.autoReveal(sock, plain('.nosuchcmd'));
    assert.strictEqual(sock.presence.length, 0, 'no typing for chatter');
    typing.autoReveal(sock, plain('.ping'));
    await new Promise(r => setTimeout(r, 50));
    assert.strictEqual(sock.presence[0], 'available', 'typing starts for a command');
  } finally {
    files.forEach((f, i) => saved[i] ? fs.writeFileSync(f, saved[i]) : fs.rmSync(f, { force: true }));
    delete global.pluginLoader;
  }

  // menu: built from the loader's plugins, no re-require (take.js timer is not re-created per call)
  require('../main'); // builds global.pluginLoader from plugins/
  const axiosGet = require('axios').get;
  require('axios').get = async () => { throw new Error('offline'); }; // menu image falls back to a url
  const menu = require('../plugins/menu');
  const takeBefore = require('../plugins/take');
  const timerBefore = global.__takeCleanTimer;
  sock = mkSock(meta);
  m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.menu');
  await menu.execute(sock, m, mkCtx(sock, m, { command: 'menu' }));
  await menu.execute(sock, m, mkCtx(sock, m, { command: 'menu', isOwner: true }));
  const caption = sock.sent[1][1].caption;
  for (const c of ['.sticker', '.tagall', '.delete', '.reload']) assert(caption.includes(c), 'menu lists ' + c);
  assert(!/\.menu\b/.test(caption), 'menu does not list itself (as before)');
  const userCaption = sock.sent[0][1].caption;
  assert(userCaption.includes('.sticker') && !userCaption.includes('.reload'), 'owner commands hidden from others');
  assert.strictEqual(require('../plugins/take'), takeBefore, 'plugins were not re-required');
  assert.strictEqual(global.__takeCleanTimer, timerBefore, 'take.js timer not re-created');
  const cmdCount = Number(/Commands:\* (\d+)/.exec(caption)[1]);
  assert(cmdCount > 50, 'command count ' + cmdCount);
  require('axios').get = axiosGet;
  delete global.pluginLoader;

  // LID group: bot is "admin" only via its phone number on a LID participant; refused kicks/adds/promotes are not reported as success
  const lidMeta = { participants: [
    { id: '88001@lid', phoneNumber: '15550001111@s.whatsapp.net', admin: 'admin' },
    { id: '88002@lid', phoneNumber: '2222222222@s.whatsapp.net', admin: 'admin' },
    { id: '88003@lid', phoneNumber: '9195550003@s.whatsapp.net', admin: null }
  ] };
  const stat = (status) => async () => [{ status, jid: '88003@lid' }];
  const lidMsg = (sock, text, quoted) => msg(sock, '111@g.us', '88002@lid', text, quoted);
  {
    const kick = require('../plugins/kick'), add = require('../plugins/add'), prom = require('../plugins/promote'), gi = require('../plugins/groupinfo');
    sock = mkSock(lidMeta);
    sock.user.lid = '88001:7@lid';
    sock.groupParticipantsUpdate = stat('200');
    const q = { from: '88003@lid', message: { conversation: 'x' } };

    m = lidMsg(sock, '.kick', q);
    ctx = mkCtx(sock, m, { command: 'kick', isAdmin: true, participants: lidMeta.participants });
    await kick.execute(sock, m, ctx);
    assert.strictEqual(sock.sent[0][1].text, '_Kicked @88003_', 'kick works in a LID group');
    sock.groupParticipantsUpdate = stat('403');
    sock.sent.length = 0;
    ctx = mkCtx(sock, m, { command: 'kick', isAdmin: true, participants: lidMeta.participants });
    await kick.execute(sock, m, ctx);
    assert.strictEqual(sock.sent.length, 0);
    assert.strictEqual(ctx.replies[0], '_Could not kick that user_');

    const removed = [];
    sock.groupParticipantsUpdate = async (c, j, a) => { removed.push(j[0]); return [{ status: '200' }]; };
    m = lidMsg(sock, '.kick 9195');
    await kick.execute(sock, m, mkCtx(sock, m, { command: 'kick', text: '9195', isAdmin: true, participants: lidMeta.participants }));
    assert.deepStrictEqual(removed, ['88003@lid'], 'prefix kick matches the phone number of LID members');

    sock.groupParticipantsUpdate = stat('403');
    m = lidMsg(sock, '.add 919555000999');
    ctx = mkCtx(sock, m, { command: 'add', text: '919555000999', isAdmin: true });
    await add.execute(sock, m, ctx);
    assert(/privacy/.test(ctx.replies[0]), ctx.replies[0]);
    sock.groupParticipantsUpdate = stat('200');
    ctx = mkCtx(sock, m, { command: 'add', text: '919555000999', isAdmin: true });
    await add.execute(sock, m, ctx);
    assert.strictEqual(ctx.replies[0], '_Added @919555000999_');

    sock.sent.length = 0;
    sock.groupParticipantsUpdate = stat('409');
    m = lidMsg(sock, '.promote', q);
    ctx = mkCtx(sock, m, { command: 'promote' });
    await prom.execute(sock, m, ctx);
    assert.strictEqual(ctx.replies[0], '_failed to promote user_');
    assert.strictEqual(sock.sent.length, 0);

    sock.groupUpdateSubject = async (c, t) => { sock.subject = t; };
    m = lidMsg(sock, '.setgname New');
    await gi.execute(sock, m, mkCtx(sock, m, { command: 'setgname', text: 'New' }));
    assert.strictEqual(sock.subject, 'New', 'group admin may rename in a LID group');
  }

  // sudomanager: exact number match, bot's own jid (with device id) is recognised, mentions are read
  {
    const fs = require('fs'), path = require('path');
    const f = path.join(__dirname, '..', 'database', 'sudo.json');
    const saved = fs.existsSync(f) ? fs.readFileSync(f) : null;
    try {
      fs.writeFileSync(f, '[]');
      const sudo = require('../plugins/sudomanager');
      sock = mkSock(meta);
      const run = async (cmd, text, quoted, mentioned) => {
        m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.' + cmd + ' ' + text, quoted);
        if (mentioned) m.mentionedJid = mentioned;
        const out = [];
        m.reply = async (t) => { out.push(t); };
        await sudo.execute(sock, m, { command: cmd, args: text ? text.split(' ') : [], text, prefix: '.', sender: m.sender });
        return out[0];
      };
      assert(/Cannot add the bot/.test(await run('setsudo', '15550001111')), 'bot number rejected even though sock.user.id has a device id');
      assert(/Successfully added/.test(await run('setsudo', '971501234567')));
      assert(/already in the sudo list/.test(await run('setsudo', '971501234567')));
      assert(/Successfully added/.test(await run('setsudo', '441501234567')), 'different country, same last 10 digits is a different person');
      assert(/Successfully added/.test(await run('setsudo', '', null, ['77001@lid'])), 'reads m.mentionedJid');
      assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).length, 3);
      assert(/not in the sudo list/.test(await run('delsudo', '501234567')), 'delsudo needs the full number');
      assert(/Successfully removed/.test(await run('delsudo', '441501234567')));
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), ['971501234567@s.whatsapp.net', '77001@lid']);
    } finally {
      if (saved) fs.writeFileSync(f, saved); else fs.rmSync(f, { force: true });
    }
  }

  // media.js: link taken from args or the replied text; big files go as document / link (axios stubbed, no network)
  {
    const axios = require('axios');
    const realGet = axios.get, realHead = axios.head;
    const MB = 1024 * 1024;
    const lens = { 'http://cdn/small.mp4': 2 * MB, 'http://cdn/mid.mp4': 30 * MB, 'http://cdn/big.mp4': 80 * MB };
    let apiUrl;
    axios.head = async (u) => ({ headers: { 'content-length': String(lens[u] || '') } });
    axios.get = async (u, o) => {
      apiUrl = o.params.url;
      return { data: u.endsWith('/api/download/instagram') ? { success: true, result: { download: 'http://cdn/small.mp4', media: [{ type: 'video', download: 'http://cdn/small.mp4' }, { type: 'video', download: 'http://cdn/mid.mp4' }] } }
        : { success: true, videos: { hd: { url: 'http://cdn/big.mp4' } } } };
    };
    try {
      const media = require('../plugins/media');
      sock = mkSock(meta);
      sock.sendMessage = async (j, c) => { sock.sent.push(c); return {}; };
      m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.insta', { from: '2222222222@s.whatsapp.net', message: { conversation: 'look https://instagram.com/p/abc/ nice' } });
      ctx = mkCtx(sock, m, { command: 'insta' });
      await media.execute(sock, m, ctx);
      assert.strictEqual(apiUrl, 'https://instagram.com/p/abc/', 'url taken from the replied text');
      const out = sock.sent.filter(c => !c.react);
      assert(out[0].video && out[0].video.url === 'http://cdn/small.mp4', 'small video inline');
      assert(out[1].document && !out[1].video, '30 MB goes as a document');

      sock.sent.length = 0;
      m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.fb https://fb.watch/x');
      await media.execute(sock, m, mkCtx(sock, m, { command: 'fb', text: 'https://fb.watch/x', args: ['https://fb.watch/x'] }));
      assert(/open the link/.test(sock.sent.find(c => c.text).text), '80 MB is replied as a link');

      m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.insta nonsense');
      ctx = mkCtx(sock, m, { command: 'insta', text: 'nonsense', args: ['nonsense'] });
      await media.execute(sock, m, ctx);
      assert(/usage/.test(ctx.replies[0]), 'no link -> usage');
    } finally { axios.get = realGet; axios.head = realHead; }
  }

  // spotify: mp3 is streamed to a temp file with a cap (stub API + loopback file server, no external hosts)
  {
    const http = require('http'), fs = require('fs');
    const axios = require('axios');
    const MB = 1024 * 1024;
    const files = { '/small': 2 * MB, '/mid': 20 * MB, '/huge': 60 * MB };
    const server = http.createServer((req, res) => { res.writeHead(200, { 'content-length': files[req.url] }); res.end(Buffer.alloc(files[req.url])); });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const base = 'http://127.0.0.1:' + server.address().port;
    const realGet = axios.get;
    let link;
    axios.get = (u, o) => u.includes('oggyapi') ? Promise.resolve({ data: { status: true, download_link: link, title: 'T', artist: 'A' } }) : realGet(u, o);
    try {
      const spotify = require('../plugins/spotify');
      for (const [path, kind] of [['/small', 'audio'], ['/mid', 'document'], ['/huge', 'text']]) {
        link = base + path;
        sock = mkSock(meta);
        let seen = null;
        sock.sendMessage = async (j, c) => { if (c.audio || c.document) seen = { c, existed: fs.existsSync((c.audio || c.document).url) }; sock.sent.push(c); return { key: { id: 'S' } }; };
        m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.sp https://open.spotify.com/track/abc');
        await spotify.execute(sock, m, mkCtx(sock, m, { command: 'sp', text: 'https://open.spotify.com/track/abc', args: ['https://open.spotify.com/track/abc'] }));
        if (kind === 'text') {
          assert.strictEqual(seen, null, 'over 50 MB: nothing is sent as a file');
          assert(sock.sent.some(c => c.edit && /too large/.test(c.text) && c.text.includes('/huge')), 'link is replied instead');
        } else {
          assert(seen[kind === 'audio' ? 'c' : 'c'][kind], kind + ' for ' + path);
          assert(seen.existed, 'file existed while sending');
          assert(!fs.existsSync((seen.c.audio || seen.c.document).url), 'temp file removed after sending');
        }
      }
    } finally { axios.get = realGet; server.close(); }
  }

  // oversize media is refused before anything is downloaded
  {
    const MB = 1024 * 1024;
    const big = (n, type = 'videoMessage') => ({ from: '2222222222@s.whatsapp.net', message: { [type]: { fileLength: n * MB } } });
    const run = async (plugin, command, quoted) => {
      sock = mkSock(meta);
      m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.' + command, quoted);
      ctx = mkCtx(sock, m, { command });
      await require('../plugins/' + plugin).execute(sock, m, ctx);
      return ctx.replies;
    };
    assert.deepStrictEqual(await run('url', 'url', big(80)), ['_file too large (max 50 MB)_']);
    assert.deepStrictEqual(await run('mp3', 'mp3', big(80)), ['_file too large (max 50 MB)_']);
    assert.deepStrictEqual(await run('identify', 'identify', big(20, 'audioMessage')), ['_media too large (max 16 MB)_']);
    assert.deepStrictEqual(await run('sticker', 's', big(20)), ['_video too large for a sticker_']);
    assert.notStrictEqual((await run('url', 'url', big(5)))[0], '_file too large (max 50 MB)_', 'small file passes the cap');
  }

  console.log('check-exec: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

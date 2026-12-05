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
  require('axios').get = async () => { throw new Error('offline'); }; // menu image falls back to a url
  const menu = require('../plugins/menu');
  const takeBefore = require('../plugins/take');
  const timerBefore = global.__takeCleanTimer;
  sock = mkSock(meta);
  m = msg(sock, '111@g.us', '1111111111@s.whatsapp.net', '.menu');
  await menu.execute(sock, m, mkCtx(sock, m, { command: 'menu' }));
  await menu.execute(sock, m, mkCtx(sock, m, { command: 'menu' }));
  const caption = sock.sent[0][1].caption;
  for (const c of ['.sticker', '.tagall', '.delete', '.reload']) assert(caption.includes(c), 'menu lists ' + c);
  assert(!/\d\d\. \.menu\n/.test(caption), 'menu does not list itself (as before)');
  assert.strictEqual(require('../plugins/take'), takeBefore, 'plugins were not re-required');
  assert.strictEqual(global.__takeCleanTimer, timerBefore, 'take.js timer not re-created');
  const cmdCount = Number(/COMMANDS : (\d+)/.exec(caption)[1]);
  assert(cmdCount > 50, 'command count ' + cmdCount);
  delete global.pluginLoader;

  console.log('check-exec: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

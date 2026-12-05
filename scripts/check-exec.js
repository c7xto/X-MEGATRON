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

  console.log('check-exec: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

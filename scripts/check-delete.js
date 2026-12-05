// Run: node scripts/check-delete.js
// Calls plugins/delete.js with a fake socket and a serialized reply; checks the revoke key it sends.
const assert = require('assert');
const { smsg } = require('../library/manager');
const del = require('../plugins/delete');

const sent = [];
const sock = { user: { id: '15550001111:7@s.whatsapp.net' }, sendMessage: async (jid, c) => { sent.push([jid, c]); } };
const replies = [];
const ctx = { isOwner: true, reply: async (t) => { replies.push(t); } };
const raw = (participant, quotedFrom) => smsg(sock, {
  key: { id: 'ABC', remoteJid: '123@g.us', participant },
  message: { extendedTextMessage: { text: '.del', contextInfo: { stanzaId: 'QID', participant: quotedFrom, quotedMessage: { conversation: 'x' } } } }
});

(async () => {
  await del.execute(sock, raw('2223334444@s.whatsapp.net', '5556667777@s.whatsapp.net'), ctx);
  assert.deepStrictEqual(sent[0], ['123@g.us', { delete: { remoteJid: '123@g.us', id: 'QID', fromMe: false, participant: '5556667777@s.whatsapp.net' } }]);

  await del.execute(sock, raw('2223334444@s.whatsapp.net', '15550001111@s.whatsapp.net'), ctx);
  assert.deepStrictEqual(sent[1][1].delete, { remoteJid: '123@g.us', id: 'QID', fromMe: true });

  const plain = smsg(sock, { key: { id: 'A', remoteJid: '123@g.us', participant: '2223334444@s.whatsapp.net' }, message: { conversation: '.del' } });
  await del.execute(sock, plain, ctx);
  assert.strictEqual(replies[0], '_Reply to a message to delete_');
  assert.strictEqual(sent.length, 2);

  console.log('check-delete: ok');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });

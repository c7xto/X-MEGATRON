// Run: node scripts/check-quoted.js
// Offline checks for the quoted-message fields the serializer (library/manager.js) gives plugins.
const assert = require('assert');
const { smsg } = require('../library/manager');

const sock = { user: { id: '15550001111:7@s.whatsapp.net', lid: '99887766:7@lid' } };
const mk = (chat, participant, quotedMessage, quotedFrom, extra = {}) => smsg(sock, {
  key: { id: 'ABC', remoteJid: chat, ...(participant ? { participant } : {}) },
  message: { extendedTextMessage: { text: '.cmd', contextInfo: { stanzaId: 'QID', participant: quotedFrom, quotedMessage, ...extra } } }
});

// group, quoted plain text from someone else
let m = mk('123@g.us', '2223334444@s.whatsapp.net', { conversation: ' hello ' }, '5556667777@s.whatsapp.net');
assert.strictEqual(m.quoted.body, 'hello');
assert.strictEqual(m.quoted.text, 'hello');
assert.deepStrictEqual(m.quoted.key, { remoteJid: '123@g.us', id: 'QID', fromMe: false, participant: '5556667777@s.whatsapp.net' });
assert.strictEqual(m.quoted.id, 'QID');

// quoted extended text and media caption
m = mk('123@g.us', '2223334444@s.whatsapp.net', { extendedTextMessage: { text: 'link http://x' } }, '5556667777@s.whatsapp.net');
assert.strictEqual(m.quoted.body, 'link http://x');
m = mk('123@g.us', '2223334444@s.whatsapp.net', { imageMessage: { caption: 'cap' } }, '5556667777@s.whatsapp.net');
assert.strictEqual(m.quoted.body, 'cap');
assert.strictEqual(m.quoted.mtype, 'imageMessage');

// quoted sticker has an empty body, not undefined
m = mk('123@g.us', '2223334444@s.whatsapp.net', { stickerMessage: {} }, '5556667777@s.whatsapp.net');
assert.strictEqual(m.quoted.body, '');

// the bot's own message (phone jid with device suffix, and LID) is fromMe
m = mk('123@g.us', '2223334444@s.whatsapp.net', { conversation: 'x' }, '15550001111@s.whatsapp.net');
assert.deepStrictEqual(m.quoted.key, { remoteJid: '123@g.us', id: 'QID', fromMe: true }); // own message: no participant
m = mk('123@g.us', '2223334444@s.whatsapp.net', { conversation: 'x' }, '99887766@lid');
assert.strictEqual(m.quoted.fromMe, true);

// DM: no participant on the key; the key carries no participant field
m = mk('2223334444@s.whatsapp.net', null, { conversation: 'x' }, '2223334444@s.whatsapp.net');
assert.deepStrictEqual(m.quoted.key, { remoteJid: '2223334444@s.whatsapp.net', id: 'QID', fromMe: false });

// mentions
m = mk('123@g.us', '2223334444@s.whatsapp.net', { conversation: 'x' }, '5556667777@s.whatsapp.net', { mentionedJid: ['1@lid'] });
assert.deepStrictEqual(m.mentionedJid, ['1@lid']);

// message with no quote has no m.quoted and an empty mention list
m = smsg(sock, { key: { id: 'A', remoteJid: '1@s.whatsapp.net' }, message: { conversation: 'hi' } });
assert.strictEqual(m.quoted, undefined);
assert.deepStrictEqual(m.mentionedJid, []);

console.log('check-quoted: ok');
process.exit(0);

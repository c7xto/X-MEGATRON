'use strict';
// Offline checks: auto-download link detection and on/off, anti-link delete/warn/kick, raw error reply.
// Run: node scripts/check-autolink.js   (no network: providers and admin lookups are stubbed)
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const DB = path.join(__dirname, '..', 'database');
for (const f of ['autodl.json', 'antilink.json', 'warns.json', 'antispam.json']) { try { fs.renameSync(path.join(DB, f), path.join(DB, f + '.bak')); } catch (_) {} }

// stub the group admin lookup before the plugins load it
const isAdminPath = require.resolve('../library/isAdmin');
let admins = { isSenderAdmin: false, isBotAdmin: true };
require.cache[isAdminPath] = { id: isAdminPath, filename: isAdminPath, loaded: true, exports: async () => admins };

const dl = require('../library/dlApi');
const calls = [];
dl.fetchMedia = async (route, params) => { calls.push([route, params]); return { download: 'http://cdn/a.mp4', media: [{ type: 'video', download: 'http://cdn/a.mp4' }] }; };
const ml = require('../library/mediaLimit');
ml.sendRemote = async (sock, m, kind, url) => sock.sent.push({ [kind]: url });
ml.remoteSize = async () => 1000;

const autodl = require('../plugins/autodl');
const antilink = require('../plugins/antilink');

const mkSock = () => { const s = { sent: [], removed: [] };
  s.sendMessage = async (j, c) => { s.sent.push(c); return {}; };
  s.groupParticipantsUpdate = async (j, users, action) => { s.removed.push([users[0], action]); return [{ status: '200' }]; };
  return s; };
const msg = (chat, body, sender = '555@lid') => ({ chat, body, sender, key: { id: 'X', remoteJid: chat, participant: sender }, isGroup: chat.endsWith('@g.us'), fromMe: false });
const ctx = (extra = {}) => ({ isAdmin: false, isOwner: false, args: [], reply: async () => {}, ...extra });

// a fake clock, so the 10 s warning throttle and the 30 s download cooldown can be stepped over
let now = 1e12;
Date.now = () => now;

(async () => {
  try {
    // link detection
    assert.deepStrictEqual(autodl.findLink('see https://www.instagram.com/reel/abc/ wow'), { url: 'https://www.instagram.com/reel/abc/', route: 'instagram' });
    assert.strictEqual(autodl.findLink('https://youtu.be/dQw4w9WgXcQ').route, 'ytmp4');
    assert.strictEqual(autodl.findLink('https://pin.it/abc').route, 'pinterest');
    assert.strictEqual(autodl.findLink('https://vm.tiktok.com/x/').route, '');
    assert.strictEqual(autodl.findLink('https://example.com/page'), null);
    assert.strictEqual(autodl.findLink('https://instagram.com.evil.example/x'), null);

    // auto-download is on by default, in a DM
    let sock = mkSock();
    await autodl.handleText(sock, msg('111@s.whatsapp.net', 'https://youtu.be/dQw4w9WgXcQ'), ctx());
    assert.deepStrictEqual(calls.pop(), ['ytmp4', { url: 'https://youtu.be/dQw4w9WgXcQ', format: '480p' }]);
    assert(sock.sent.some(c => c.video === 'http://cdn/a.mp4'), 'video sent');

    // owner turns it off in that chat
    sock = mkSock();
    await autodl.execute(sock, msg('111@s.whatsapp.net', '.autodl off'), ctx({ command: 'autodl', isOwner: true, args: ['off'] }));
    now += 31000;
    await autodl.handleText(sock, msg('111@s.whatsapp.net', 'https://youtu.be/dQw4w9WgXcQ'), ctx());
    assert.strictEqual(calls.length, 0, 'off: nothing downloaded');
    await autodl.execute(sock, msg('111@s.whatsapp.net', '.autodl on'), ctx({ command: 'autodl', isOwner: true, args: ['on'] }));

    // .autodl is owner only
    const said = [];
    await autodl.execute(sock, msg('111@s.whatsapp.net', '.autodl off'), ctx({ command: 'autodl', args: ['off'], reply: async (t) => said.push(t) }));
    assert(/Owner only/.test(said[0]), 'non-owner cannot switch autodl');

    // .insta <link> downloads on request (old media.js); a reply to a link works too; no link -> usage
    sock = mkSock();
    await autodl.execute(sock, msg('111@s.whatsapp.net', '.insta https://www.instagram.com/p/xyz/'), ctx({ command: 'insta', args: ['https://www.instagram.com/p/xyz/'] }));
    assert.deepStrictEqual(calls.pop(), ['instagram', { url: 'https://www.instagram.com/p/xyz/' }]);
    const rm = msg('111@s.whatsapp.net', '.fb'); rm.quoted = { body: 'watch https://fb.watch/abc now' };
    await autodl.execute(sock, rm, ctx({ command: 'fb' }));
    assert.deepStrictEqual(calls.pop(), ['', { url: 'https://fb.watch/abc', type: 'mp4' }]);
    said.length = 0;
    await autodl.execute(sock, msg('111@s.whatsapp.net', '.dl'), ctx({ command: 'dl', reply: async (t) => said.push(t) }));
    assert(/usage/.test(said[0]), 'no link -> usage');

    // anti-link: non-admin link deleted and warned; 3rd time removed
    const g = '999@g.us';
    sock = mkSock();
    await antilink.execute(sock, msg(g, '.antilink on'), ctx({ isOwner: true, args: ['on'] }));
    for (let i = 1; i <= 3; i++) { await antilink.groupFilter(sock, msg(g, 'join https://chat.whatsapp.com/abc'), ctx()); now += 11000; }
    assert.strictEqual(sock.sent.filter(c => c.delete).length, 3, 'three deletes');
    assert(sock.sent.some(c => /warned: links .*\(2\/3\)/.test(c.text || '')), 'warning count shown');
    assert.deepStrictEqual(sock.removed, [['555@lid', 'remove']], 'removed at 3');
    assert(sock.sent.some(c => /removed/.test(c.text || '')), 'removal announced');

    // a flood: every link deleted, but one warning per 10 s
    sock = mkSock();
    for (let i = 0; i < 4; i++) await antilink.groupFilter(sock, msg(g, 'https://x.com/a', '777@lid'), ctx());
    assert.strictEqual(sock.sent.filter(c => c.delete).length, 4, 'flood: all deleted');
    assert.strictEqual(sock.sent.filter(c => c.text).length, 1, 'flood: one warning');

    // and auto-download stays quiet for that non-admin link
    now += 31000;
    await autodl.handleText(sock, msg(g, 'https://youtu.be/dQw4w9WgXcQ', '888@lid'), ctx());
    assert.strictEqual(calls.length, 0, 'anti-link group: no auto-download for non-admins');

    // admins may post links
    sock = mkSock();
    admins = { isSenderAdmin: true, isBotAdmin: true };
    await antilink.groupFilter(sock, msg(g, 'https://x.com/a', '666@lid'), ctx());
    assert.strictEqual(sock.sent.length, 0, 'admin link kept');

    // bot not admin: nothing happens
    admins = { isSenderAdmin: false, isBotAdmin: false };
    await antilink.groupFilter(sock, msg(g, 'https://x.com/a', '444@lid'), ctx());
    assert.strictEqual(sock.sent.length, 0, 'bot not admin: no action');

    // .warn / .unwarn / .warnings
    const warn = require('../plugins/warn');
    const wg = '321@g.us', said2 = [];
    const wctx = (command, extra = {}) => ctx({ command, args: [], reply: async (t) => said2.push(t), ...extra });
    const wmsg = (body, sender = '100@lid', quoted = '200@lid') => { const x = msg(wg, body, sender); x.quoted = quoted && { sender: quoted }; x.mentionedJid = []; return x; };
    sock = mkSock(); sock.user = { id: '999:1@s.whatsapp.net' };
    admins = { isSenderAdmin: false, isBotAdmin: true };
    await warn.execute(sock, wmsg('.warn spam'), wctx('warn', { args: ['spam'] }));
    assert(/Only group admins/.test(said2.pop()), 'non-admin cannot warn');
    await warn.execute(sock, wmsg('.warn spam'), wctx('warn', { isOwner: true, args: ['spam'] }));
    assert(sock.sent.some(c => /@200 warned: spam \(1\/3\)/.test(c.text || '')), 'first warning with reason');
    await warn.execute(sock, wmsg('.warnings'), wctx('warnings'));
    assert(/1\/3 warnings:\n1\. spam/.test(sock.sent.at(-1).text), '.warnings lists reasons');
    await warn.execute(sock, wmsg('.unwarn'), wctx('unwarn', { isOwner: true }));
    assert(/Removed one warning .*\(0\/3\)/.test(sock.sent.at(-1).text), 'unwarn');
    for (let i = 0; i < 3; i++) await warn.execute(sock, wmsg('.warn'), wctx('warn', { isOwner: true }));
    assert.deepStrictEqual(sock.removed, [['200@lid', 'remove']], 'removed at 3 warnings');
    assert(/no warnings/i.test((await warn.execute(sock, wmsg('.warnings'), wctx('warnings')), sock.sent.at(-1).text)), 'count reset after removal');
    await warn.execute(sock, wmsg('.warn', '100@lid', '999@s.whatsapp.net'), wctx('warn', { isOwner: true }));
    assert(/warn myself/.test(said2.pop()), 'bot cannot be warned');
    admins = { isSenderAdmin: true, isBotAdmin: true };
    await warn.execute(sock, wmsg('.warn'), wctx('warn', { isOwner: true }));
    assert(/Admins can't be warned/.test(said2.pop()), 'admins cannot be warned');
    await warn.execute(sock, wmsg('.warn', '100@lid', null), wctx('warn'));
    assert(/Reply to a message/.test(said2.pop()), 'no target -> how to use');

    // anti-spam: off by default; on: 7th message in 10 s deleted + one warning; 4 same texts in a row too
    const antispam = require('../plugins/antispam');
    const sg = '654@g.us';
    sock = mkSock(); admins = { isSenderAdmin: false, isBotAdmin: true };
    for (let i = 0; i < 10; i++) await antispam.groupFilter(sock, msg(sg, 'hi ' + i, '300@lid'), ctx());
    assert.strictEqual(sock.sent.length, 0, 'anti-spam off: nothing');
    await antispam.execute(sock, msg(sg, '.antispam on'), ctx({ isOwner: true, args: ['on'] }));
    now += 60000;
    for (let i = 0; i < 9; i++) await antispam.groupFilter(sock, msg(sg, 'msg ' + i, '300@lid'), ctx());
    assert.strictEqual(sock.sent.filter(c => c.delete).length, 3, 'messages 7-9 deleted');
    assert.strictEqual(sock.sent.filter(c => /too many messages \(1\/3\)/.test(c.text || '')).length, 1, 'one warning per burst');
    now += 60000; sock = mkSock();
    for (let i = 0; i < 4; i++) { await antispam.groupFilter(sock, msg(sg, 'BUY NOW', '301@lid'), ctx()); now += 3000; }
    assert.strictEqual(sock.sent.filter(c => c.delete).length, 1, '4th repeat deleted');
    assert(sock.sent.some(c => /repeating the same message/.test(c.text || '')), 'repeat warning');
    now += 60000; sock = mkSock(); admins = { isSenderAdmin: true, isBotAdmin: true };
    for (let i = 0; i < 9; i++) await antispam.groupFilter(sock, msg(sg, 'a' + i, '302@lid'), ctx());
    assert.strictEqual(sock.sent.length, 0, 'admins skipped');
    await antispam.execute(sock, msg(sg, '.antispam off'), ctx({ isOwner: true, args: ['off'] }));

    // a command that throws answers with the raw error
    global.pluginLoader = undefined;
    const main = require('../main');
    const loader = global.pluginLoader;
    loader.map.set('boom', { execute: async () => { throw new Error('kaboom'); } });
    sock = mkSock();
    loader.exec('boom', sock, msg('111@s.whatsapp.net', '.boom'), { isOwner: true });
    await new Promise(r => setTimeout(r, 50));
    assert(sock.sent.some(c => /\.boom failed/.test(c.text) && /kaboom/.test(c.text)), 'raw error sent');

    // others get the message only, and secret .env values are masked
    process.env.TEST_API_KEY = 'supersecret123';
    loader.map.set('leak', { execute: async () => { throw new Error('bad key supersecret123'); } });
    sock = mkSock();
    loader.exec('leak', sock, msg('111@s.whatsapp.net', '.leak'), { isOwner: false });
    await new Promise(r => setTimeout(r, 50));
    const t = sock.sent.find(c => c.text).text;
    assert(/<TEST_API_KEY>/.test(t) && !/supersecret123/.test(t) && !/at /.test(t), 'redacted, no stack');

    console.log('check-autolink: all passed');
  } finally {
    for (const f of ['autodl.json', 'antilink.json', 'warns.json', 'antispam.json']) {
      try { fs.unlinkSync(path.join(DB, f)); } catch (_) {}
      try { fs.renameSync(path.join(DB, f + '.bak'), path.join(DB, f)); } catch (_) {}
    }
  }
})().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });  // main.js file watcher keeps node alive

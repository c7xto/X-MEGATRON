'use strict';
// Auto-download: a supported media link in any chat is downloaded and sent back, on by default.
// The owner turns it off per chat with .autodl off (or back on with .autodl on).
// Limits: 2 downloads at once overall, one per chat, 30 s per sender, 10 items, 4 min each.
// Failures only get a ❌ reaction: the chat never asked the bot for anything.
const fs   = require('fs');
const path = require('path');
const { sendRemote, remoteSize } = require('../library/mediaLimit');
const { fetchMedia, mediaItems } = require('../library/dlApi');
const { antilinkOn } = require('./antilink');

const DB = path.join(__dirname, '..', 'database', 'autodl.json');
const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (_) { return { off: [] }; } };
const save = (d) => { fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); };

// [host, media path shape, API route]; '' = the any-site route
const SITES = [
  [/(^|\.)instagram\.com$/, /^\/(reel|reels|p|tv)\//, 'instagram'],
  [/(^|\.)youtu\.be$/, /^\/[\w-]{6,}/, 'ytmp4'],
  [/(^|\.)youtube\.com$/, /^\/(watch|shorts\/)/, 'ytmp4'],
  [/(^|\.)(pinterest\.[a-z.]+)$/, /^\/pin\/\d+/, 'pinterest'],
  [/(^|\.)pin\.it$/, /^\/\w+/, 'pinterest'],
  [/(^|\.)tiktok\.com$/, /\/video\/|^\/[\w-]+\/?$/, ''],
  [/(^|\.)(facebook\.com|fb\.watch)$/, /\/(reel|videos|share\/[rv])\/|^\/[\w-]+\/?$|watch/, ''],
  [/(^|\.)(x\.com|twitter\.com)$/, /\/status\/\d+/, ''],
];

const findLink = (text) => {
  for (const raw of String(text || '').match(/https?:\/\/[^\s<>"']+/gi) || []) {
    let u;
    try { u = new URL(raw); } catch (_) { continue; }
    const host = u.hostname.toLowerCase();
    const site = SITES.find(([h, p]) => h.test(host) && p.test(u.pathname + u.search));
    if (site) return { url: raw, route: site[2] };
  }
  return null;
};

const MAX_ACTIVE = 2, COOLDOWN = 30000, MAX_ITEMS = 10, TIMEOUT = 4 * 60000;
const busy = new Set();   // chats with a download running
const last = new Map();   // sender -> last auto-download time

const withTimeout = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timed out')), TIMEOUT))]);

module.exports = {
  command:  ['autodl'],
  category: 'downloader',
  desc:     'Auto-download links in this chat: .autodl on | off',
  usage:    '.autodl on  |  .autodl off',
  owner:    true,
  findLink,

  async execute(sock, m, ctx) {
    const d = load();
    const arg = (ctx.args[0] || '').toLowerCase();
    if (arg === 'off' && !d.off.includes(m.chat)) d.off.push(m.chat);
    if (arg === 'on') d.off = d.off.filter(c => c !== m.chat);
    if (arg === 'on' || arg === 'off') save(d);
    return ctx.reply(`_Auto-download is *${d.off.includes(m.chat) ? 'OFF' : 'ON'}* in this chat_`);
  },

  async handleText(sock, m, ctx) {
    if (m.fromMe || busy.has(m.chat) || busy.size >= MAX_ACTIVE) return;
    const link = findLink(m.body);
    if (!link || load().off.includes(m.chat)) return;
    // anti-link deletes a non-admin's link in this group: do not re-post it
    if (m.isGroup && antilinkOn(m.chat) && !ctx.isAdmin && !ctx.isOwner) return;
    if (Date.now() - (last.get(m.sender) || 0) < COOLDOWN) return;
    last.set(m.sender, Date.now());
    if (last.size > 1000) last.delete(last.keys().next().value);

    busy.add(m.chat);
    const react = (e) => sock.sendMessage(m.chat, { react: { text: e, key: m.key } }).catch(() => {});
    try {
      await react('⏳');
      await withTimeout((async () => {
        const params = link.route === 'ytmp4' ? { url: link.url, format: '480p' } : link.route ? { url: link.url } : { url: link.url, type: 'mp4' };
        const result = await fetchMedia(link.route, params);
        for (const item of mediaItems(result).slice(0, MAX_ITEMS)) {
          // unknown size: send the link rather than an uncapped inline download
          const size = await remoteSize(item.url);
          const sent = !size ? await sock.sendMessage(m.chat, { text: item.url }, { quoted: m })
            : await sendRemote(sock, m, item.kind, item.url);
          // debug: carousel photos reported missing though the send resolved
          const msg = sent?.message || {};
          console.log('autodl sent', item.kind, size, m.chat, sent?.key?.id, Object.keys(msg).join(','),
            msg.imageMessage ? `${msg.imageMessage.mimetype} ${msg.imageMessage.width}x${msg.imageMessage.height} thumb=${msg.imageMessage.jpegThumbnail?.length}` : '');
        }
      })());
      await react('✅');
    } catch (e) {
      console.error('autodl error:', e?.stack || e);
      await react('❌');
    } finally {
      busy.delete(m.chat);
    }
  }
};

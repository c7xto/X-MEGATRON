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

// one download: fetch the media for a link and send it back (used by auto-download and the .dl commands)
async function run(sock, m, link) {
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
        if (!size) await sock.sendMessage(m.chat, { text: item.url }, { quoted: m });
        else await sendRemote(sock, m, item.kind, item.url);
      }
    })());
    await react('✅');
    return true;
  } catch (e) {
    console.error('autodl error:', e?.stack || e);
    await react('❌');
    return false;
  } finally {
    busy.delete(m.chat);
  }
}

module.exports = {
  // .insta / .fb / .pin / .dl: download a link on request (replaces the old media.js); .autodl on|off: owner switch
  command:  ['autodl', 'dl', 'insta', 'pin', 'pinterest', 'fb', 'facebook'],
  category: 'downloader',
  desc:     'Download Instagram, Facebook, Pinterest, TikTok, X, YouTube links. Links are also auto-downloaded.',
  usage:    '.dl <url> (or reply to a link)  |  .autodl on / off',
  findLink,

  async execute(sock, m, ctx) {
    if (ctx.command === 'autodl') {
      if (!ctx.isOwner) return ctx.reply('_Owner only_');
      const d = load();
      const arg = (ctx.args[0] || '').toLowerCase();
      if (arg === 'off' && !d.off.includes(m.chat)) d.off.push(m.chat);
      if (arg === 'on') d.off = d.off.filter(c => c !== m.chat);
      if (arg === 'on' || arg === 'off') save(d);
      return ctx.reply(`_Auto-download is *${d.off.includes(m.chat) ? 'OFF' : 'ON'}* in this chat_`);
    }
    const src = ctx.args.length ? ctx.args.join(' ') : (m.quoted?.body || '');
    const url = src.match(/https?:\/\/\S+/)?.[0];
    if (!url) return ctx.reply(`_usage: .${ctx.command} <url>  or reply to a message with the link_`);
    if (busy.has(m.chat) || busy.size >= MAX_ACTIVE) return ctx.reply('_A download is already running, try again in a moment_');
    const ok = await run(sock, m, findLink(url) || { url, route: '' });
    if (!ok) return ctx.reply('_Could not download that link. It may be private or not supported._');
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
    await run(sock, m, link);
  }
};

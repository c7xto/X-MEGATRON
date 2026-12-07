'use strict';
// Anti-link for groups: a link from a non-admin is deleted and its sender warned; 3 warnings = removed.
// Turned on per group by an admin or the owner: .antilink on | off. The bot must be a group admin.
const fs   = require('fs');
const path = require('path');
const isAdmin = require('../library/isAdmin');

const DB = path.join(__dirname, '..', 'database', 'antilink.json');
const MAX_WARN = 3;
const LINK = /(https?:\/\/|www\.)\S+|\b[\w-]+\.(com|net|org|me|ly|io|co|in|link|xyz|app|gg)\/\S*/i;

// a link flood must not cost one metadata query and one warning per message
const adminCache = new Map();   // chat|sender -> { at, value }
const lastWarn = new Map();     // chat|sender -> time of last warning text
const kicked = new Map();       // chat|sender -> time removed; later messages are deleted silently
const fresh = (map, key, ms) => Date.now() - (map.get(key)?.at ?? map.get(key) ?? 0) < ms;
const adminState = async (sock, chat, sender) => {
  const key = `${chat}|${sender}`;
  const hit = adminCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.value;
  const value = await isAdmin(sock, chat, sender);
  adminCache.set(key, { at: Date.now(), value });
  if (adminCache.size > 2000) adminCache.delete(adminCache.keys().next().value);
  return value;
};

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (_) { return { on: [], warns: {} }; } };
const save = (d) => { fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); };
const antilinkOn = (chat) => load().on.includes(chat);

module.exports = {
  command:  ['antilink'],
  category: 'group',
  desc:     'Delete links from non-admins, warn, remove at 3 warnings',
  usage:    '.antilink on  |  .antilink off',
  group:    true,
  antilinkOn,

  async execute(sock, m, ctx) {
    if (!ctx.isOwner) {
      const { isSenderAdmin } = await isAdmin(sock, m.chat, m.sender);
      if (!isSenderAdmin) return ctx.reply('_Only group admins can change anti-link_');
    }
    const d = load();
    const arg = (ctx.args[0] || '').toLowerCase();
    if (arg === 'on' && !d.on.includes(m.chat)) d.on.push(m.chat);
    if (arg === 'off') { d.on = d.on.filter(c => c !== m.chat); delete d.warns[m.chat]; }
    if (arg === 'on' || arg === 'off') save(d);
    return ctx.reply(`_Anti-link is *${d.on.includes(m.chat) ? 'ON' : 'OFF'}* in this group_`);
  },

  async groupFilter(sock, m, ctx) {
    if (m.fromMe || ctx.isOwner || !LINK.test(m.body || '') || !antilinkOn(m.chat)) return;
    const key = `${m.chat}|${m.sender}`;
    const { isSenderAdmin, isBotAdmin } = await adminState(sock, m.chat, m.sender);
    if (isSenderAdmin || !isBotAdmin) return;

    await sock.sendMessage(m.chat, { delete: m.key });
    if (fresh(kicked, key, 60000)) return;          // already removed: messages still in flight
    if (fresh(lastWarn, key, 10000)) return;        // flood: delete, but warn at most every 10 s
    lastWarn.set(key, Date.now());
    if (lastWarn.size > 2000) lastWarn.delete(lastWarn.keys().next().value);

    const d = load();
    const warns = (d.warns[m.chat] ||= {});
    warns[m.sender] = (warns[m.sender] || 0) + 1;
    const n = warns[m.sender];
    const tag = `@${m.sender.split('@')[0]}`;
    if (n >= MAX_WARN) {
      delete warns[m.sender];
      save(d);
      kicked.set(key, Date.now());
      const res = await sock.groupParticipantsUpdate(m.chat, [m.sender], 'remove');
      if (String(res?.[0]?.status) === '200') {
        await sock.sendMessage(m.chat, { text: `🚫 ${tag} removed: ${MAX_WARN} link warnings`, mentions: [m.sender] });
      }
    } else {
      save(d);
      await sock.sendMessage(m.chat, { text: `⚠️ ${tag} links are not allowed here (warning ${n}/${MAX_WARN})`, mentions: [m.sender] });
    }
  }
};

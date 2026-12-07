'use strict';
// Warnings per group: .warn (reply / @mention, optional reason), .unwarn, .warnings.
// At MAX_WARN the member is removed (bot must be a group admin) and their count resets.
// Other plugins (anti-link) call addWarn so all warnings share one count.
const fs = require('fs');
const path = require('path');
const isAdmin = require('../library/isAdmin');

const DB = path.join(__dirname, '..', 'database', 'warns.json');
const MAX_WARN = 3;

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (_) { return {}; } };
const save = (d) => { fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); };
const tag = (jid) => '@' + String(jid).split('@')[0].split(':')[0];

// add one warning; returns the new count (0 when the member was removed)
async function addWarn(sock, chat, user, reason) {
  const d = load();
  const list = ((d[chat] ||= {})[user] ||= []);
  list.push({ reason: reason || 'no reason', at: Date.now() });
  const n = list.length;
  if (n < MAX_WARN) {
    save(d);
    await sock.sendMessage(chat, { text: `⚠️ ${tag(user)} warned: ${reason || 'no reason'} (${n}/${MAX_WARN})`, mentions: [user] });
    return n;
  }
  delete d[chat][user];
  save(d);
  const res = await sock.groupParticipantsUpdate(chat, [user], 'remove').catch(() => null);
  const ok = String(res?.[0]?.status) === '200';
  await sock.sendMessage(chat, {
    text: ok ? `🚫 ${tag(user)} removed: ${MAX_WARN} warnings` : `⚠️ ${tag(user)} reached ${MAX_WARN} warnings, but I could not remove them (am I admin?)`,
    mentions: [user]
  });
  return 0;
}

const target = (m, ctx) => m.quoted?.sender || m.mentionedJid?.[0] || null;

module.exports = {
  command:  ['warn', 'unwarn', 'warnings'],
  category: 'group',
  desc:     `Warn members; ${MAX_WARN} warnings = removed`,
  usage:    '.warn @user [reason] | .unwarn @user | .warnings [@user]',
  group:    true,
  MAX_WARN,
  addWarn,

  async execute(sock, m, ctx) {
    const { command, reply } = ctx;
    const user = target(m, ctx);

    if (command === 'warnings') {
      const d = load()[m.chat] || {};
      if (user) {
        const list = d[user] || [];
        return sock.sendMessage(m.chat, {
          text: list.length
            ? `${tag(user)} has ${list.length}/${MAX_WARN} warnings:\n` + list.map((w, i) => `${i + 1}. ${w.reason}`).join('\n')
            : `${tag(user)} has no warnings`,
          mentions: [user]
        }, { quoted: m });
      }
      const rows = Object.entries(d).filter(([, l]) => l.length);
      if (!rows.length) return reply('_No warnings in this group_');
      return sock.sendMessage(m.chat, {
        text: '*Warnings*\n\n' + rows.map(([u, l]) => `${tag(u)}: ${l.length}/${MAX_WARN}`).join('\n'),
        mentions: rows.map(([u]) => u)
      }, { quoted: m });
    }

    // warn / unwarn: group admins and the owner only
    const me = await isAdmin(sock, m.chat, m.sender);
    if (!ctx.isOwner && !me.isSenderAdmin) return reply('_Only group admins can do this_');
    if (!user) return reply(`_Reply to a message or @mention someone: .${command} @user${command === 'warn' ? ' reason' : ''}_`);

    if (command === 'unwarn') {
      const d = load();
      const list = d[m.chat]?.[user];
      if (!list?.length) return sock.sendMessage(m.chat, { text: `${tag(user)} has no warnings`, mentions: [user] }, { quoted: m });
      list.pop();
      if (!list.length) delete d[m.chat][user];
      save(d);
      return sock.sendMessage(m.chat, { text: `✅ Removed one warning from ${tag(user)} (${list.length}/${MAX_WARN})`, mentions: [user] }, { quoted: m });
    }

    // warn: never the bot, admins or the owner
    const num = (j) => String(j || '').split('@')[0].split(':')[0];
    if ([sock.user?.id, sock.user?.lid].filter(Boolean).map(num).includes(num(user))) return reply('_I can\'t warn myself_');
    const them = await isAdmin(sock, m.chat, user);
    if (them.isSenderAdmin) return reply('_Admins can\'t be warned_');
    const reason = ctx.args.filter(a => !a.startsWith('@')).join(' ').trim();
    await addWarn(sock, m.chat, user, reason);
  }
};

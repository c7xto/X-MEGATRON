'use strict';
// Reminders: .remind 30m call mom  (s, m, h, d; up to 30 days). The bot replies in the same chat
// at that time and tags the person. Saved to disk, so they survive a restart.
// .reminders lists yours in this chat, .delremind 2 cancels one.
const fs = require('fs');
const path = require('path');

const DB = path.join(__dirname, '..', 'database', 'reminders.json');
const UNIT = { s: 1e3, m: 6e4, h: 36e5, d: 864e5 };
const MAX_MS = 30 * UNIT.d, MIN_MS = 10 * UNIT.s, MAX_PER_USER = 10;

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (_) { return []; } };
const save = (d) => { fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); };
const tag = (jid) => '@' + String(jid).split('@')[0].split(':')[0];

// "1h30m" / "90m" / "2d" -> ms, or 0 when it is not a duration
const parseTime = (s) => {
  const parts = String(s || '').toLowerCase().match(/^(\d+[smhd])+$/) && s.toLowerCase().match(/\d+[smhd]/g);
  return parts ? parts.reduce((t, p) => t + parseInt(p, 10) * UNIT[p.slice(-1)], 0) : 0;
};
const when = (ms) => {
  const out = [];
  for (const [u, v] of [['d', UNIT.d], ['h', UNIT.h], ['m', UNIT.m]]) if (ms >= v) { out.push(Math.floor(ms / v) + u); ms %= v; }
  return out.join(' ') || 'under a minute';
};

// due reminders are sent by one timer; the socket comes from startup.js or the last .remind
async function tick() {
  const sock = global.zevSock;
  if (!sock) return;
  const list = load();
  const due = list.filter(r => r.at <= Date.now());
  if (!due.length) return;
  save(list.filter(r => r.at > Date.now()));
  for (const r of due) {
    await sock.sendMessage(r.chat, { text: `⏰ ${tag(r.user)} reminder: ${r.text}`, mentions: [r.user] }).catch(e => console.error('remind send:', e.message));
  }
}
clearInterval(global.__zevRemindTimer);
global.__zevRemindTimer = setInterval(() => tick().catch(e => console.error('remind:', e.message)), 20000);
global.__zevRemindTimer.unref?.();

module.exports = {
  command:  ['remind', 'reminders', 'delremind'],
  category: 'tools',
  desc:     'Set a reminder: .remind 30m call mom',
  usage:    '.remind 30m <text> | .reminders | .delremind <number>',
  parseTime,
  tick,

  async execute(sock, m, { command, args, reply }) {
    global.zevSock = sock;
    const mine = (r) => r.chat === m.chat && r.user === m.sender;

    if (command === 'reminders') {
      const list = load().filter(mine).sort((a, b) => a.at - b.at);
      if (!list.length) return reply('_You have no reminders in this chat_');
      return reply('*Your reminders*\n\n' + list.map((r, i) => `${i + 1}. in ${when(r.at - Date.now())}: ${r.text}`).join('\n') + '\n\n_Cancel one: .delremind 1_');
    }

    if (command === 'delremind') {
      const all = load();
      const list = all.filter(mine).sort((a, b) => a.at - b.at);
      const pick = list[parseInt(args[0], 10) - 1];
      if (!pick) return reply('_Use .reminders to see the numbers, then .delremind 1_');
      save(all.filter(r => r.id !== pick.id));
      return reply(`_Cancelled: ${pick.text}_`);
    }

    const ms = parseTime(args[0]);
    const text = args.slice(1).join(' ').trim() || m.quoted?.body || '';
    if (!ms || !text) return reply('_Usage: .remind 30m call mom_\n_Units: s, m, h, d (for example 10m, 2h, 1h30m, 3d)_');
    if (ms < MIN_MS || ms > MAX_MS) return reply('_Pick a time between 10 seconds and 30 days_');
    const all = load();
    if (all.filter(mine).length >= MAX_PER_USER) return reply(`_You already have ${MAX_PER_USER} reminders here. Cancel one with .delremind_`);
    all.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, chat: m.chat, user: m.sender, text: text.slice(0, 500), at: Date.now() + ms });
    save(all);
    return reply(`_⏰ OK, I'll remind you in ${when(ms)}_`);
  }
};

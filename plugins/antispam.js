'use strict';
// Anti-spam for groups, off until an admin runs .antispam on. A non-admin who sends more than
// FLOOD_MAX messages in FLOOD_MS, or the same text REPEAT_MAX times in a row, has the extra messages
// deleted and gets one warning (shared .warn count: 3 = removed). Admins, owner and sudo are skipped;
// the bot must be a group admin. WhatsApp has no per-person mute, so delete + warn is the tool.
const fs = require('fs');
const path = require('path');
const isAdmin = require('../library/isAdmin');
const { addWarn } = require('./warn');

const DB = path.join(__dirname, '..', 'database', 'antispam.json');
const FLOOD_MAX = 6, FLOOD_MS = 10000, REPEAT_MAX = 4, WARN_GAP = 30000;

const load = () => { try { return JSON.parse(fs.readFileSync(DB, 'utf8')); } catch (_) { return { on: [] }; } };
const save = (d) => { fs.mkdirSync(path.dirname(DB), { recursive: true }); fs.writeFileSync(DB, JSON.stringify(d, null, 2)); };
let onCache = null;
const isOn = (chat) => (onCache ||= new Set(load().on)).has(chat);

const seen = new Map();   // chat|sender -> { times: [], text, repeats, warnedAt }
const admin = new Map();  // chat|sender -> { at, value }

async function adminState(sock, chat, sender) {
  const key = `${chat}|${sender}`;
  const hit = admin.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.value;
  const value = await isAdmin(sock, chat, sender);
  admin.set(key, { at: Date.now(), value });
  if (admin.size > 2000) admin.delete(admin.keys().next().value);
  return value;
}

module.exports = {
  command:  ['antispam'],
  category: 'group',
  desc:     `Delete floods (over ${FLOOD_MAX} messages in ${FLOOD_MS / 1000}s or the same text ${REPEAT_MAX}x) and warn`,
  usage:    '.antispam on  |  .antispam off',
  group:    true,

  async execute(sock, m, ctx) {
    if (!ctx.isOwner) {
      const { isSenderAdmin } = await isAdmin(sock, m.chat, m.sender);
      if (!isSenderAdmin) return ctx.reply('_Only group admins can change anti-spam_');
    }
    const d = load();
    const arg = (ctx.args[0] || '').toLowerCase();
    if (arg === 'on' && !d.on.includes(m.chat)) d.on.push(m.chat);
    if (arg === 'off') d.on = d.on.filter(c => c !== m.chat);
    if (arg === 'on' || arg === 'off') { save(d); onCache = null; }
    return ctx.reply(`_Anti-spam is *${d.on.includes(m.chat) ? 'ON' : 'OFF'}* in this group_\n_Limit: ${FLOOD_MAX} messages in ${FLOOD_MS / 1000}s, or the same message ${REPEAT_MAX} times_`);
  },

  async groupFilter(sock, m, ctx) {
    if (m.fromMe || ctx.isOwner || !isOn(m.chat)) return;
    const key = `${m.chat}|${m.sender}`;
    const now = Date.now();
    const s = seen.get(key) || { times: [], text: null, repeats: 0, warnedAt: 0 };
    s.times = s.times.filter(t => now - t < FLOOD_MS);
    s.times.push(now);
    const text = (m.body || '').trim().toLowerCase();
    s.repeats = text && text === s.text ? s.repeats + 1 : 1;
    s.text = text;
    seen.set(key, s);
    if (seen.size > 5000) seen.delete(seen.keys().next().value);

    const flood = s.times.length > FLOOD_MAX;
    const repeat = s.repeats >= REPEAT_MAX;
    if (!flood && !repeat) return;

    const { isSenderAdmin, isBotAdmin } = await adminState(sock, m.chat, m.sender);
    if (isSenderAdmin || !isBotAdmin) return;
    await sock.sendMessage(m.chat, { delete: m.key }).catch(() => {});
    if (now - s.warnedAt < WARN_GAP) return;   // one warning per burst
    s.warnedAt = now;
    await addWarn(sock, m.chat, m.sender, flood ? 'sending too many messages' : 'repeating the same message');
  }
};

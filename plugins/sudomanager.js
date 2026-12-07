const fs = require('fs');
const path = require('path');

const DATABASE_DIR = path.join(__dirname, '..', 'database');
if (!fs.existsSync(DATABASE_DIR)) {
  fs.mkdirSync(DATABASE_DIR, { recursive: true });
}

const SUDO_FILE = path.join(DATABASE_DIR, 'sudo.json');

// digits of the number part only: '971501234567:12@s.whatsapp.net' -> '971501234567' (no device id)
const extractDigits = (val) => String(val).split('@')[0].split(':')[0].replace(/[^0-9]/g, '');

const normalizeJid = (input) => {
  if (!input) return '';
  const digits = extractDigits(input);
  if (!digits) return '';
  if (input.includes('@lid')) return digits + '@lid';
  if (input.includes('@s.whatsapp.net')) return digits + '@s.whatsapp.net';
  return digits + '@s.whatsapp.net';
};

const readSudo = () => {
  try {
    if (fs.existsSync(SUDO_FILE)) {
      const raw = JSON.parse(fs.readFileSync(SUDO_FILE, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    }
  } catch (e) {}
  return [];
};

const writeSudo = (list) => {
  fs.writeFileSync(SUDO_FILE, JSON.stringify(list, null, 2));
};

// Store by LID (what Baileys sends as sender); show by phone number.
const lids = (sock) => sock.signalRepository?.lidMapping;
const toLid = async (sock, jid) => jid.endsWith('@lid') ? jid
  : normalizeJid((await lids(sock)?.getLIDForPN(jid).catch(() => null)) || jid);
const toPhone = async (sock, jid) => !jid.endsWith('@lid') ? jid
  : normalizeJid((await lids(sock)?.getPNForLID(jid).catch(() => null)) || jid);
const tag = (jid) => '@' + extractDigits(jid);

const jidMatchesSuffix = (a, b) => {
  const da = extractDigits(a);
  const db = extractDigits(b);
  if (!da || !db) return false;
  return da === db; // exact: matching on the last 10 digits mixed up different numbers
};

module.exports = {
  command: ['setsudo', 'delsudo', 'listsudo', 'getsudo'],
  desc: 'Add, remove or list sudo users',
  owner: true,
  category: 'owner',

  async execute(sock, m, context) {
    const { command, args, prefix, sender } = context;

    if (command === 'setsudo') {
      let target = m.quoted?.sender || m.mentionedJid?.[0] || (args[0] ? normalizeJid(args[0]) : null);

      if (!target || !extractDigits(target)) {
        return m.reply(
          `_Mention or provide a number!_\n\nExample:\n${prefix}setsudo @tag\n${prefix}setsudo 91xxx`
        );
      }

      target = await toLid(sock, normalizeJid(target));
      const phone = await toPhone(sock, target);

      if ([sock.user?.id, sock.user?.lid].some((b) => jidMatchesSuffix(target, b || ''))) {
        return m.reply('_❌ Cannot add the bot itself as sudo_');
      }

      if (jidMatchesSuffix(target, sender)) {
        return m.reply('_❌ You are already the creator, no need to add yourself_');
      }

      const list = readSudo();

      if (list.some((e) => jidMatchesSuffix(e, target))) {
        return sock.sendMessage(m.chat, { text: `_❌ ${tag(phone)} is already in the sudo list_`, mentions: [phone] }, { quoted: m });
      }

      list.push(target);
      writeSudo(list);

      return sock.sendMessage(m.chat, { text: `_✅ Added ${tag(phone)} as sudo_`, mentions: [phone] }, { quoted: m });
    }

    if (command === 'delsudo') {
      let target = m.quoted?.sender || m.mentionedJid?.[0] || (args[0] ? normalizeJid(args[0]) : null);

      if (!target || !extractDigits(target)) {
        return m.reply(
          `_Mention or provide a number!_\n\nExample:\n${prefix}delsudo @tag\n${prefix}delsudo 62xxx`
        );
      }

      target = normalizeJid(target);
      const both = [await toLid(sock, target), await toPhone(sock, target)];
      const phone = both[1];

      const list = readSudo();
      const index = list.findIndex((e) => both.some((t) => jidMatchesSuffix(e, t)));

      if (index === -1) {
        return sock.sendMessage(m.chat, { text: `_❌ ${tag(phone)} is not in the sudo list_`, mentions: [phone] }, { quoted: m });
      }

      list.splice(index, 1);
      writeSudo(list);

      return sock.sendMessage(m.chat, { text: `_✅ Removed ${tag(phone)} from sudo_`, mentions: [phone] }, { quoted: m });
    }

    if (command === 'listsudo' || command === 'getsudo') {
      const list = readSudo();

      if (!list.length) {
        return m.reply('_📋 Sudo list is empty_');
      }

      const phones = await Promise.all(list.map((jid) => toPhone(sock, jid)));
      const txt = '*SUDO USERS*\n\n' + phones.map((p, i) => `${i + 1}. ${tag(p)}`).join('\n');

      return sock.sendMessage(m.chat, { text: txt, mentions: phones }, { quoted: m });
    }
  },
};

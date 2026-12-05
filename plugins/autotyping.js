/**
 * autotyping.js — plugins/autotyping.js
 * Command: .autotyping on/off
 * Shows typing indicator before every bot response when enabled.
 * Owner only. Wired via the loader's autoReveal hook — fires for bot commands only.
 */

'use strict';

const fs   = require('fs');
const path = require('path');

const CONFIG_FILE = path.join(__dirname, '..', 'database', 'autotyping.json');

// ── Config helpers ────────────────────────────────────────────────────
function loadConfig() {
  try {
    if (!fs.existsSync(CONFIG_FILE)) return { enabled: false };
    return JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (_) { return { enabled: false }; }
}

function saveConfig(data) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_FILE), { recursive: true });
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2));
  } catch (_) {}
}

// true when the text is "<prefix><known command>", i.e. a message the bot will answer
const prefixes = (process.env.LIST_PREFIX || process.env.PREFIX || '.').split(',').map(p => p.trim());
function isCommand(body) {
  const pre = prefixes.find(p => p && body.startsWith(p));
  if (!pre) return false;
  const cmd = body.slice(pre.length).trim().split(/\s+/)[0]?.toLowerCase();
  return !!global.pluginLoader?.map.has(cmd);
}

// ── Typing indicator ──────────────────────────────────────────────────
async function showTyping(sock, chatId, msgLength = 20) {
  try {
    await sock.presenceSubscribe(chatId).catch(() => {});
    await sock.sendPresenceUpdate('available', chatId).catch(() => {});
    await new Promise(r => setTimeout(r, 300));
    await sock.sendPresenceUpdate('composing', chatId).catch(() => {});

    // Delay based on message length: min 2s, max 6s
    const delay = Math.max(2000, Math.min(6000, msgLength * 100));
    await new Promise(r => setTimeout(r, delay));

    await sock.sendPresenceUpdate('paused', chatId).catch(() => {});
  } catch (_) {}
}

// ── Export ────────────────────────────────────────────────────────────
module.exports = {
  command:  ['autotyping'],
  category: 'owner',
  desc:     'Show typing indicator before every bot response',
  usage:    '.autotyping on | off',
  owner:    true,

  // autoReveal runs for every incoming message (handleText only sees non-command
  // chatter); show typing only for messages the bot will answer
  autoReveal(sock, m) {
    if (m.fromMe || !m.body || !isCommand(m.body)) return;
    if (!loadConfig().enabled) return;

    showTyping(sock, m.chat, m.body.length);
  },

  async execute(sock, m, ctx) {
    const { args, reply, isOwner } = ctx;
    if (!isOwner) return reply('_owner only command_');

    const cfg = loadConfig();
    const sub = args[0]?.toLowerCase();

    if (!sub) {
      return reply(
        `_autotyping: ${cfg.enabled ? 'on' : 'off'}_\n\n` +
        `_.autotyping on_\n` +
        `_.autotyping off_`
      );
    }

    if (sub === 'on') {
      if (cfg.enabled) return reply('_autotyping already on_');
      cfg.enabled = true;
      saveConfig(cfg);
      return reply('_autotyping on_');
    }

    if (sub === 'off') {
      cfg.enabled = false;
      saveConfig(cfg);
      return reply('_autotyping off_');
    }

    return reply('_options: on | off_');
  }
};

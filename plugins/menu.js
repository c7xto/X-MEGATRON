const fs = require("fs");
const path = require("path");
const DB_DIR = path.join(__dirname, "..", "database");
const SETTINGS_FILE = path.join(DB_DIR, "settings.json");
const MENU_VIDEO = path.join(__dirname, "..", "assets", "menu.mp4");
// settings.json on existing installs still holds this old default, so treat it as "not customised"
const OLD_DEFAULT_IMAGE = "https://files.catbox.moe/a6pqf1.jpg";

const DEFAULT_SETTINGS = {
  botName: "Zev Bot",
  menuImage: "https://files.catbox.moe/a6pqf1.jpg",
  owner: "COD-LUCAS"
};

try {
  if (!fs.existsSync(SETTINGS_FILE)) {
    if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2));
  }
} catch (e) {}

// read per call so .setbotname / .setowner show up without a restart
const loadSettings = () => {
  try { return { ...DEFAULT_SETTINGS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) }; }
  catch (e) { return DEFAULT_SETTINGS; }
};

function formatUptime(seconds) {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

// Built from the plugins the loader already holds (no re-require, so no top-level code re-runs)
// category -> [{ cmds, desc }], one entry per plugin
function buildMenuCache() {
  const categories = {};
  for (const plugin of global.pluginLoader?.plugins || []) {
    if (!plugin.command || plugin === module.exports) continue;
    const raw = (plugin.category || "basic").toUpperCase();
    const category = MERGE[raw] || raw;
    (categories[category] ||= []).push({
      cmds: Array.isArray(plugin.command) ? plugin.command : [plugin.command],
      desc: plugin.desc || plugin.description || "",
    });
  }
  return categories;
}

// few big sections instead of many one-line ones
const MERGE = {
  DOWNLOADER: 'DOWNLOAD', 'ANTI-FUNCTIONS': 'GROUP', APP: 'SETTINGS', STICKER: 'STICKER & CONVERT',
  CONVERTER: 'STICKER & CONVERT', UTILITY: 'TOOLS', MEDIA: 'TOOLS', INFO: 'TOOLS', MISC: 'TOOLS', BASIC: 'TOOLS',
};

const ORDER = ['DOWNLOAD', 'STICKER & CONVERT', 'GROUP', 'TOOLS', 'SETTINGS', 'OWNER'];

const CATEGORY_ICONS = {
  DOWNLOAD: '📥', 'STICKER & CONVERT': '🎨', GROUP: '👥', TOOLS: '🛠️', SETTINGS: '⚙️', OWNER: '👑',
  FUN: '🎉', SEARCH: '🔎', AI: '🤖', SYSTEM: '⚙️',
};

module.exports = {
  command: ["menu", "help"],
  category: "misc",

  async execute(sock, m, context) {
    try {
      const prefix = context.prefix || ".";
      const userName = m.pushName ? m.pushName.replace(/[\r\n]+/gm, "") : m.sender.split('@')[0];

      const settings  = loadSettings();
      const botName   = settings.botName;
      const uptime    = formatUptime(process.uptime());
      const CACHED_MENU = buildMenuCache();
      const totalCmds = Object.values(CACHED_MENU).reduce((n, list) => n + list.reduce((k, p) => k + p.cmds.length, 0), 0);

      // ── .help <command>: what one command does ───────────────────
      const ask = (context.args?.[0] || "").replace(/^[.!#/]/, "").toLowerCase();
      if (ask) {
        const p = global.pluginLoader?.map.get(ask);
        const info = p
          ? `*${prefix}${ask}*\n> ${p.desc || p.description || "No description"}` +
            (p.usage ? `\n\n*Usage:* ${p.usage}` : "") +
            ([].concat(p.command).length > 1 ? `\n*Also:* ${[].concat(p.command).filter(c => c !== ask).map(c => prefix + c).join(" ")}` : "")
          : `_No command called ${prefix}${ask}. Send ${prefix}menu to see them all._`;
        return sock.sendMessage(m.chat, { text: info }, { quoted: m });
      }

      // ── Header: one quoted info line ──────────────────────────────
      let text = `*⚡ ${botName.toUpperCase()}*\n`;
      text += `> 👤 ${userName}  ·  ⏱ ${uptime}  ·  🧩 ${totalCmds}\n\n`;

      // owner-only sections stay out of everyone else's menu
      const hidden = context.isOwner ? [] : ["OWNER", "SETTINGS"];
      const cats = Object.keys(CACHED_MENU).filter(c => !hidden.includes(c))
        .sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
      for (const cat of cats) {
        const cmds = [...new Set(CACHED_MENU[cat].flatMap(p => p.cmds))].sort();
        // a thin rail per section, one command per line
        text += `┌─ ${CATEGORY_ICONS[cat] || '✦'} *${cat}*\n`;
        text += cmds.map(c => `│ ${prefix}${c}`).join("\n") + `\n└──────────\n\n`;
      }
      text += `_Type ${prefix}help song to see how a command works._\n`;
      text += `_Paste any Instagram, YouTube, TikTok, Facebook, X or Pinterest link and I'll download it._`;

      // ── Animated Zev Bot banner, unless a custom menu image was set ─
      const imageUrl = settings.menuImage;
      if ((!imageUrl || imageUrl === OLD_DEFAULT_IMAGE) && fs.existsSync(MENU_VIDEO)) {
        return sock.sendMessage(m.chat, { video: fs.readFileSync(MENU_VIDEO), mimetype: "video/mp4", gifPlayback: true, caption: text }, { quoted: m });
      }

      // ── Image ─────────────────────────────────────────────────────
      let imageBuffer;

      if (imageUrl && imageUrl.startsWith('http')) {
        try {
          const axios = require('axios');
          const response = await axios.get(imageUrl, { responseType: 'arraybuffer', timeout: 10000 });
          imageBuffer = Buffer.from(response.data);
        } catch (e) {
          imageBuffer = { url: "https://files.catbox.moe/a6pqf1.jpg" };
        }
      } else {
        imageBuffer = { url: "https://files.catbox.moe/a6pqf1.jpg" };
      }

      await sock.sendMessage(m.chat, { image: imageBuffer, caption: text }, { quoted: m });

    } catch (e) {
      console.error("Menu error:", e);
      await m.reply("_Failed to load menu_");
    }
  }
};

const fs = require("fs");
const path = require("path");
const os = require("os");

const PLUGIN_DIR = __dirname;
const EXT_PLUGIN_DIR = path.join(__dirname, "..", "database", "external_plugins");
const DB_DIR = path.join(__dirname, "..", "database");
const SETTINGS_FILE = path.join(DB_DIR, "settings.json");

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

function formatBytes(bytes) {
  const gb = (bytes / (1024 ** 3)).toFixed(2);
  return `${gb} GB`;
}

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

// first clause only: "a | b" and "a. b" descriptions read badly in one line
const firstPart = (t) => t.split(/ \| |\. /)[0];
const short = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

const CATEGORY_ICONS = {
  DOWNLOAD: '📥', 'STICKER & CONVERT': '🎨', SETTINGS: '⚙️', DOWNLOADER: '📥', GROUP: '👥', OWNER: '👑', CONVERTER: '🔄', MEDIA: '🎞️', FUN: '🎉',
  TOOLS: '🛠️', UTILITY: '🛠️', SEARCH: '🔎', INFO: 'ℹ️', MISC: '✨', BASIC: '✨', AI: '🤖', SYSTEM: '⚙️',
};

module.exports = {
  command: ["menu", "help"],
  category: "misc",

  async execute(sock, m, context) {
    try {
      const prefix = context.prefix || ".";
      const mode = (process.env.MODE || "public").toUpperCase();
      const userName = m.pushName ? m.pushName.replace(/[\r\n]+/gm, "") : m.sender.split('@')[0];

      const settings  = loadSettings();
      const botName   = settings.botName;
      const owner     = settings.owner;
      const uptime    = formatUptime(process.uptime());
      const server    = os.platform().toUpperCase();
      const freeMem   = formatBytes(os.freemem());
      const CACHED_MENU = buildMenuCache();
      const totalCmds = Object.values(CACHED_MENU).reduce((n, list) => n + list.reduce((k, p) => k + p.cmds.length, 0), 0);

      const totalPlugins = (() => {
        let count = 0;
        const dirs = [PLUGIN_DIR, EXT_PLUGIN_DIR];
        for (const dir of dirs) {
          if (fs.existsSync(dir)) {
            count += fs.readdirSync(dir).filter(f => f.endsWith(".js") && f !== "menu.js").length;
          }
        }
        return count;
      })();

      let version = "unknown";
      try {
        const vFile = path.join(__dirname, "..", "version.json");
        if (fs.existsSync(vFile)) {
          const v = JSON.parse(fs.readFileSync(vFile, "utf8"));
          version = v.version || version;
        }
      } catch {}

      // ── Header ────────────────────────────────────────────────────
      let text = `╭─ *${botName.toUpperCase()}* ─────────\n`;
      text += `│ 👤 ${userName}   ⏱ ${uptime}   🧩 ${totalCmds} cmds\n`;
      text += `│ ⚙️ Prefix ${prefix}  ·  ${mode}  ·  👑 ${owner}\n`;
      text += `│ 💾 ${freeMem} free  ·  ${totalPlugins} plugins  ·  v${version}\n`;
      text += `╰──────────────────\n\n`;

      // ── Sections: one line per plugin, its commands and what it does ─
      for (const cat of Object.keys(CACHED_MENU).sort()) {
        text += `*${CATEGORY_ICONS[cat] || '✦'} ${cat}*\n`;
        const list = [...CACHED_MENU[cat]].sort((x, y) => x.cmds[0].localeCompare(y.cmds[0]));
        for (const { cmds, desc } of list) {
          const names = cmds.slice(0, 3).map(c => `${prefix}${c}`).join(' · ') + (cmds.length > 3 ? ' …' : '');
          text += `› ${names}${desc ? ` – ${short(firstPart(desc), 42)}` : ''}\n`;
        }
        text += `\n`;
      }
      text += `💡 _Paste any Instagram, YouTube, Pinterest, TikTok, Facebook or X link and I'll download it._`;

      // ── Image ─────────────────────────────────────────────────────
      const imageUrl = settings.menuImage;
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

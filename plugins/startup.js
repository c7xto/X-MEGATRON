const fs   = require('fs');
const path = require('path');

module.exports = {
  async execute(sock) {
    global.zevSock = sock;   // reminders (remind.js) send with the live socket
    try {
      const pluginDir  = path.join(__dirname);
      const files      = fs.readdirSync(pluginDir).filter(f => f.endsWith('.js') && f !== 'startup.js');
      const pluginCount = files.length;

      let commandCount = 0;
      for (const file of files) {
        try {
          const plugin = require(path.join(pluginDir, file));
          if (plugin.command) {
            const cmds = Array.isArray(plugin.command) ? plugin.command : [plugin.command];
            commandCount += cmds.length;
          }
        } catch (_) {}
      }

      const mode   = (process.env.MODE   || 'public').toUpperCase();
      const prefix = process.env.PREFIX  || '.';

      const text =
        `*Zev Bot*\n\n` +
        `\`\`\`DEVELOPER : COD-LUCAS\`\`\`\n\n` +
        `_Status   : Online_\n` +
        `_Mode     : ${mode}_\n` +
        `_Prefix   : ${prefix}_\n` +
        `_Plugins  : ${pluginCount}_\n` +
        `_Commands : ${commandCount}_`;

      const ownerJid = sock.user.id.split(':')[0] + '@s.whatsapp.net';
      await sock.sendMessage(ownerJid, { text });

    } catch (_) {}
  }
};

module.exports = {
  command: ['reboot', 'reload'],
  desc: 'Restart the bot or reload plugins',
  owner: true,
  sudo: true,
  category: 'owner',

  async execute(sock, m, context) {
    const { command, isOwner, isSudo } = context;

    if (!isOwner && !isSudo) return;

    if (command === 'reboot') {
      await m.reply('_🔄 Rebooting bot, please wait..._');
      setTimeout(() => process.exit(0), 1000);
      return;
    }

    if (command === 'reload') {
      // the loader owns the command map; re-requiring files alone changes nothing
      const loader = global.pluginLoader;
      loader.reload();
      return m.reply(`_✅ Reloaded ${loader.plugins.length} plugin(s), ${loader.map.size} command(s)_`);
    }
  },
};

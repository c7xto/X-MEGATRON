'use strict';
// YouTube song (mp3) and video (mp4) through our own downloader API, then Knightbot.
const { sendRemote } = require('../library/mediaLimit');
const { fetchMedia, mediaItems } = require('../library/dlApi');

const react = (sock, m, emoji) =>
  sock.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {});

module.exports = {
  command:  ['song', 'yta', 'ytv'],
  category: 'downloader',
  desc:     'YouTube song (.song / .yta: name or link) and video (.ytv: link)',
  usage:    '.song <name or YouTube link>  or  .ytv <YouTube link>',
  async execute(sock, m, ctx) {
    const { command, args, reply } = ctx;
    const text = (args.length ? args.join(' ') : (m.quoted?.body || '')).trim();
    const link = text.match(/https?:\/\/(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\/\S+/)?.[0];
    const video = command === 'ytv';
    if (video ? !link : !text) return reply(`_usage: ${module.exports.usage}_`);
    await react(sock, m, '⏳');
    try {
      const result = video
        ? await fetchMedia('ytmp4', { url: link, format: '480p' })
        : await fetchMedia('ytaudio', link ? { url: link } : { q: text.slice(0, 100) });
      const [item] = mediaItems(result);
      await sendRemote(sock, m, video ? 'video' : 'audio', item.url, video ? result.title : undefined);
      if (!video && result.title) await reply(`🎵 _${result.title}_`);
      await react(sock, m, '✅');
    } catch (e) {
      console.error(`${command} error:`, e.stack || e);
      await react(sock, m, '❌');
      reply(`_error: ${e.message}_`);
    }
  }
};

'use strict';
const axios = require('axios');
const { sendRemote } = require('../library/mediaLimit');
const { fetchMedia, mediaItems } = require('../library/dlApi');
const API_BASE = 'https://xeon-apis.onrender.com';   // Facebook only
const react = (sock, m, emoji) =>
  sock.sendMessage(m.chat, { react: { text: emoji, key: m.key } }).catch(() => {});
function getUrl(args, m) {
  // Priority: arg → quoted message text; the first http(s) link in it
  const src = args[0] ? args.join(' ') : (m.quoted?.body || '');
  return src.match(/https?:\/\/\S+/)?.[0] || '';
}
module.exports = {
  command:  ['insta', 'pin', 'pinterest', 'fb', 'facebook'],
  category: 'downloader',
  desc:     'Download media from Instagram, Pinterest, Facebook',
  usage:    '.insta <url>  or  reply to a URL with .insta',
  async execute(sock, m, ctx) {
    const { command, args, reply } = ctx;
    const url = getUrl(args, m);
    if (!url) return reply(`_usage: .${command} <url>  or reply to a message containing the URL_`);
    await react(sock, m, '⏳');
    try {
      // ── INSTAGRAM / PINTEREST: our own API first, then Knightbot ──
      if (command === 'insta' || command === 'pin' || command === 'pinterest') {
        const result = await fetchMedia(command === 'insta' ? 'instagram' : 'pinterest', { url });
        for (const item of mediaItems(result)) await sendRemote(sock, m, item.kind, item.url);
        await react(sock, m, '✅');
      }
      // ── FACEBOOK ───────────────────────────────────────────────
      else if (command === 'fb' || command === 'facebook') {
        const { data } = await axios.get(`${API_BASE}/fb`, { params: { url }, timeout: 60000 });
        if (!data?.success && !data?.status) {
          await react(sock, m, '❌');
          return reply('_failed to fetch Facebook video_');
        }
        const videoUrl =
          data?.videos?.hd?.url ||
          data?.videos?.sd?.url ||
          null;
        if (!videoUrl) {
          await react(sock, m, '❌');
          return reply('_no downloadable video found_');
        }
        await sendRemote(sock, m, 'video', videoUrl);
        await react(sock, m, '✅');
      }
    } catch (e) {
      console.error(`${command} error:`, e.stack || e);
      await react(sock, m, '❌');
      reply(`_error: ${e.message}_`);
    }
  }
};
'use strict';
const axios = require('axios');
const { sendRemote } = require('../library/mediaLimit');
const API_BASE = 'https://xeon-apis.onrender.com';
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
      // ── INSTAGRAM ──────────────────────────────────────────────
      if (command === 'insta') {
        const { data } = await axios.get(`${API_BASE}/insta`, { params: { url }, timeout: 30000 });
        if (!data?.success && !data?.status) {
          await react(sock, m, '❌');
          return reply(`_${data?.error || 'failed to fetch Instagram media'}_`);
        }

        const mediaItems = data.media || [];
        if (!mediaItems.length) {
          await react(sock, m, '❌');
          return reply('_no media found in that Instagram link_');
        }

        const postCaption = data.caption || '';

        // Single item → send with the real caption
        if (mediaItems.length === 1) {
          const item = mediaItems[0];
          const isVideo = item.type === 'video';
          await sendRemote(sock, m, isVideo ? 'video' : 'image', item.url, postCaption);
        }
        // Carousel (multiple items) → send each as its own message,
        // caption only on the first one
        else {
          for (let i = 0; i < mediaItems.length; i++) {
            const item = mediaItems[i];
            const isVideo = item.type === 'video';
            const cap = i === 0 ? postCaption : undefined;
            await sendRemote(sock, m, isVideo ? 'video' : 'image', item.url, cap);
          }
        }

        await react(sock, m, '✅');
      }
      // ── PINTEREST ──────────────────────────────────────────────
      else if (command === 'pin' || command === 'pinterest') {
        const { data } = await axios.get(`${API_BASE}/pin`, { params: { url }, timeout: 30000 });
        if (!data?.success && !data?.status) {
          await react(sock, m, '❌');
          return reply('_failed to fetch Pinterest media_');
        }
        const videos = data.videos || [];
        const images = data.images || [];
        if (videos.length) {
          await sendRemote(sock, m, 'video', videos[0]);
        } else if (images.length) {
          await sendRemote(sock, m, 'image', images[0]);
        } else {
          await react(sock, m, '❌');
          return reply('_no media found in that Pinterest link_');
        }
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
'use strict';
// Downloader providers, tried in order: our own API (DL_API_URL + DL_API_KEY in .env), then Knightbot
// (KNIGHT_APIKEY, or its public demo key). Both answer { success, result: { download, media[] } }.
// .env is read on every call, so a new tunnel link or key works without a restart.
const fs     = require('fs');
const path   = require('path');
const axios  = require('axios');
const dotenv = require('dotenv');

const ENV_FILE = path.join(__dirname, '..', '.env');

const settings = () => {
  let file = {};
  try { file = dotenv.parse(fs.readFileSync(ENV_FILE)); } catch (_) {}
  return { ...process.env, ...file };
};

const providers = () => {
  const s = settings();
  const list = [];
  if (s.DL_API_URL && s.DL_API_KEY) list.push({ name: 'own', base: s.DL_API_URL.replace(/\/+$/, ''), key: s.DL_API_KEY });
  list.push({ name: 'knightbot', base: 'https://knightbotapi.stream', key: s.KNIGHT_APIKEY || 'knight' });
  return list;
};

// route: 'instagram' | 'ytaudio' | 'ytmp4' | 'pinterest', or '' for the any-site route (url, type=mp4|mp3)
async function fetchMedia(route, params) {
  const errors = [];
  for (const p of providers()) {
    try {
      const { data } = await axios.get(`${p.base}/api/download${route ? '/' + route : ''}`, {
        params: { ...params, apikey: p.key }, timeout: 90000, validateStatus: () => true
      });
      if (data?.success && data.result?.download) return data.result;
      errors.push(`${p.name}: ${data?.result?.error || 'no result'}`);
    } catch (e) {
      errors.push(`${p.name}: ${e.message}`);
    }
  }
  throw new Error(errors.join(' | '));
}

const KIND_BY_EXT = { mp4: 'video', webm: 'video', mov: 'video', mp3: 'audio', m4a: 'audio',
                      jpg: 'image', jpeg: 'image', png: 'image', webp: 'image', gif: 'image' };

// [{ kind: 'video' | 'image' | 'audio', url }] from a provider result
const mediaItems = (r) => (r.media?.length ? r.media : [r]).map(x => {
  const url = x.download || x.dl_url || x.dl;
  const ext = (x.ext || url.split('?')[0].split('.').pop() || '').toLowerCase();
  const kind = ['video', 'image', 'audio'].includes(x.type) ? x.type : (KIND_BY_EXT[ext] || 'video');
  return { kind, url };
});

module.exports = { fetchMedia, mediaItems, providers };

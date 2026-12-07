'use strict';
// Size rules for sending downloaded media over WhatsApp, shared by the downloader plugins.
//   up to INLINE_MAX  -> send as image/video/audio
//   up to DOC_MAX     -> send as a document
//   above DOC_MAX     -> reply with the link instead
const fs   = require('fs');
const path = require('path');
const axios = require('axios');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { toNumber } = require('@itsliaaa/baileys');

const MB         = 1024 * 1024;
const INLINE_MAX = 16 * MB;
const DOC_MAX    = 50 * MB;

const TMP_DIR = path.join(__dirname, '..', 'database', 'tmp');

// 'inline' | 'document' | 'link'; an unknown size (0/null/NaN) is tried inline, as before
const sendMode = (size) => !(size > 0) || size <= INLINE_MAX ? 'inline' : size <= DOC_MAX ? 'document' : 'link';

// size WhatsApp declares for a media message (fileLength may be a Long), 0 if unknown
const mediaSize = (msg) => toNumber(msg?.fileLength) || 0;

// Content-Length from a HEAD request; null when the host does not say
const remoteSize = async (url) => {
  try {
    const r = await axios.head(url, { timeout: 10000 });
    const n = Number(r.headers['content-length']);
    return n > 0 ? n : null;
  } catch (_) { return null; }
};

const tooBig = () => Object.assign(new Error('file too large'), { code: 'TOOBIG' });

// Stream a URL to a temp file instead of buffering it: total time and size are capped.
// Resolves { path, size }; rejects with code 'TOOBIG' above maxBytes. Caller deletes the file.
const fetchToTemp = async (url, ext, { maxBytes = DOC_MAX, timeout = 120000 } = {}) => {
  fs.mkdirSync(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, `dl_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await axios.get(url, { responseType: 'stream', signal: ctl.signal, timeout: 30000 });
    if (Number(res.headers['content-length']) > maxBytes) { res.data.destroy(); throw tooBig(); }
    let size = 0;
    const cap = new Transform({
      transform(chunk, _enc, cb) { size += chunk.length; size > maxBytes ? cb(tooBig()) : cb(null, chunk); }
    });
    await pipeline(res.data, cap, fs.createWriteStream(file));
    return { path: file, size };
  } catch (e) {
    try { fs.unlinkSync(file); } catch (_) {}
    throw e;
  } finally {
    clearTimeout(timer);
  }
};

const FILE_TYPES = { video: ['video/mp4', 'video.mp4'], image: ['image/jpeg', 'image.jpg'], audio: ['audio/mpeg', 'audio.mp3'] };

// Send an image/video/audio from a URL honouring the rules above.
const sendRemote = async (sock, m, kind, url, caption) => {
  const mode = sendMode(await remoteSize(url));
  if (mode === 'link') {
    return sock.sendMessage(m.chat, { text: `_too large to send here, open the link:_\n${url}` }, { quoted: m });
  }
  const [mimetype, fileName] = FILE_TYPES[kind] || FILE_TYPES.image;
  if (mode === 'document') {
    return sock.sendMessage(m.chat, { document: { url }, caption, mimetype, fileName }, { quoted: m });
  }
  // always set mimetype: on the server Baileys' own detection fails and WhatsApp drops media without one
  return sock.sendMessage(m.chat, { [kind]: { url }, caption, mimetype }, { quoted: m });
};

module.exports = { MB, INLINE_MAX, DOC_MAX, sendMode, mediaSize, remoteSize, fetchToTemp, sendRemote };

'use strict';
// .tr: reply to a message to translate it to English. .tr ml (reply) picks another language;
// .tr ml some text translates the text given. Uses Google's free translate endpoint, no key.
const axios = require('axios');

const NAMES = { en: 'English', ml: 'Malayalam', hi: 'Hindi', ta: 'Tamil', ar: 'Arabic', ur: 'Urdu', te: 'Telugu', kn: 'Kannada',
  bn: 'Bengali', fr: 'French', es: 'Spanish', de: 'German', id: 'Indonesian', ru: 'Russian', ja: 'Japanese', zh: 'Chinese' };
const LANG = /^[a-z]{2,3}(-[a-z]{2,4})?$/i;

// Google first; when it is busy (429) or down, MyMemory (free, 500 characters a request)
async function translate(text, to) {
  try {
    const { data } = await axios.get('https://translate.googleapis.com/translate_a/single', {
      params: { client: 'gtx', sl: 'auto', tl: to, dt: 't', q: text }, timeout: 20000
    });
    const out = (data?.[0] || []).map(s => s?.[0] || '').join('').trim();
    if (out) return { text: out, from: data?.[2] || '' };
  } catch (e) {
    console.error('tr google:', e.response?.status || e.message);
  }
  const { data } = await axios.get('https://api.mymemory.translated.net/get', {
    params: { q: text.slice(0, 500), langpair: `autodetect|${to}` }, timeout: 20000
  });
  return { text: String(data?.responseData?.translatedText || '').trim(), from: data?.responseData?.detectedLanguage || '' };
}

module.exports = {
  command:  ['tr', 'translate'],
  category: 'tools',
  desc:     'Translate a replied message (English by default)',
  usage:    '.tr (reply)  |  .tr ml (reply)  |  .tr ml <text>',
  translate,

  async execute(sock, m, { args, reply }) {
    let to = 'en';
    let words = args;
    if (words[0] && LANG.test(words[0]) && (words.length > 1 || m.quoted?.body)) { to = words[0].toLowerCase(); words = words.slice(1); }
    const text = words.join(' ').trim() || m.quoted?.body || '';
    if (!text) return reply('_Reply to a message with .tr to translate it to English_\n_Other language: .tr ml (Malayalam), .tr hi, .tr ar …_');
    if (text.length > 4000) return reply('_That message is too long to translate_');

    const r = await translate(text, to);
    if (!r.text) return reply('_Could not translate that_');
    const from = NAMES[r.from] || r.from;
    if (r.from === to) return reply(`_Already in ${NAMES[to] || to}_`);
    return reply(`${r.text}\n\n_${from ? from + ' → ' : ''}${NAMES[to] || to}_`);
  }
};

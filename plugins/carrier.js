'use strict';
// .carrier <number> (or reply / @mention): everything Google's phone-number data knows about a number,
// offline (libphonenumber), plus whether it is on WhatsApp. The carrier is the network the number was
// first given to; a ported number may now be on another network.
const { parsePhoneNumberFromString } = require('libphonenumber-js/max');
const geo = require('libphonenumber-geo-carrier');

const TYPES = {
  MOBILE: 'Mobile', FIXED_LINE: 'Landline', FIXED_LINE_OR_MOBILE: 'Landline or mobile', TOLL_FREE: 'Toll free',
  PREMIUM_RATE: 'Premium rate', SHARED_COST: 'Shared cost', VOIP: 'VoIP (internet number)', PERSONAL_NUMBER: 'Personal number',
  PAGER: 'Pager', UAN: 'Company number (UAN)', VOICEMAIL: 'Voicemail'
};
const countryName = (cc) => { try { return new Intl.DisplayNames(['en'], { type: 'region' }).of(cc); } catch (_) { return cc; } };
const flag = (cc) => /^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map(c => 0x1f1a5 + c.charCodeAt(0))) : '';
const localTime = (tz) => { try { return new Date().toLocaleString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', weekday: 'short' }); } catch (_) { return ''; } };

// number from the text, else from a replied / mentioned phone JID (a hidden @lid has no number)
function pickNumber(args, m) {
  const typed = args.join('').replace(/[^\d+]/g, '');
  if (typed) return typed.startsWith('+') ? typed : '+' + typed.replace(/^00/, '');
  const jid = m.quoted?.sender || m.mentionedJid?.[0] || '';
  return jid.endsWith('@s.whatsapp.net') ? '+' + jid.split('@')[0].split(':')[0] : '';
}

async function lookup(raw) {
  const p = parsePhoneNumberFromString(raw);
  if (!p) return null;
  const [carrier, place, zones] = await Promise.all([
    geo.carrier(p).catch(() => null), geo.geocoder(p).catch(() => null), geo.timezones(p).catch(() => null)
  ]);
  return {
    valid: p.isValid(), possible: p.isPossible(), type: p.getType(), country: p.country, callingCode: p.countryCallingCode,
    international: p.formatInternational(), national: p.formatNational(), e164: p.number, uri: p.getURI(),
    carrier, place, zones: zones || []
  };
}

module.exports = {
  command: ['carrier'],
  category: 'tools',
  desc: 'Phone number details: carrier, region, type, timezone, WhatsApp',
  usage: '.carrier +919876543210  (or reply to someone with .carrier)',
  lookup,

  async execute(sock, m, { args, reply }) {
    const raw = pickNumber(args, m);
    if (!raw) return reply('_Usage: .carrier +919876543210_\n_Include the country code. You can also reply to someone with .carrier._');

    const d = await lookup(raw);
    if (!d) return reply('_That does not look like a phone number. Include the country code, like +91..._');

    let onWa = 'unknown';
    try {
      const [r] = await sock.onWhatsApp(d.e164.slice(1) + '@s.whatsapp.net');
      onWa = r?.exists ? 'Yes' : 'No';
    } catch (_) {}

    const cname = d.country ? `${flag(d.country)} ${countryName(d.country)} (${d.country})` : 'Unknown';
    const tz = d.zones.slice(0, 3).map(z => `${z} (${localTime(z)})`).join(', ');
    const lines = [
      '*Phone number details*', '',
      `Number: ${d.international}`,
      `Local format: ${d.national}`,
      `Country: ${cname}, code +${d.callingCode}`,
      `Region: ${d.place || (d.country ? countryName(d.country) : 'Unknown')}`,
      `Carrier: ${d.carrier || 'Unknown'}`,
      `Line type: ${TYPES[d.type] || 'Unknown'}`,
      `Valid: ${d.valid ? 'Yes' : d.possible ? 'No (right length, but not a real range)' : 'No'}`,
      `Timezone: ${tz || 'Unknown'}`,
      `On WhatsApp: ${onWa}`,
      '',
      '_Carrier = the network the number was first issued on. A ported number may be on another network now._'
    ];
    return reply(lines.join('\n'));
  }
};

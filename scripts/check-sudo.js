// Run: node scripts/check-sudo.js
const assert = require('assert');
const { isSudo } = require('../main');

const owner = ['971501234567'];
assert(isSudo('971501234567@s.whatsapp.net', owner), 'exact match');
assert(isSudo('971501234567:12@s.whatsapp.net', owner), 'device suffix');
assert(isSudo('971501234567', ['+971 50 123 4567']), 'formatted entry');
assert(!isSudo('15551234567@s.whatsapp.net', owner), 'different number');
assert(!isSudo('0501234567@s.whatsapp.net', owner), 'no suffix match');
assert(!isSudo('9971501234567@s.whatsapp.net', owner), 'no endsWith match');
assert(!isSudo('971501234567@s.whatsapp.net', []), 'empty list');
assert(!isSudo('971501234567@s.whatsapp.net', ['Joel']), 'no-digit entry matches nobody');
assert(!isSudo('971501234567@s.whatsapp.net', ['']), 'empty entry matches nobody');
assert(!isSudo('971501234567@s.whatsapp.net', ['1234']), 'short entry ignored');
assert(!isSudo('1234@s.whatsapp.net', ['1234']), 'short entry ignored (exact)');
assert(!isSudo('', ['Joel']) && !isSudo(undefined, ['Joel']), 'empty sender');
assert(!isSudo('971501234567@s.whatsapp.net', [123, null]), 'non-string entries');
assert(isSudo('99999999999@lid', owner, '971501234567@s.whatsapp.net'), 'LID sender via phone alt');
assert(!isSudo('99999999999@lid', owner, undefined), 'LID sender without alt');
console.log('check-sudo: ok');
process.exit(0);

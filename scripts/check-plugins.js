// Run: node scripts/check-plugins.js
// Loads every plugin and the library modules; does not start a socket (index.js is not required).
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'plugins');
let n = 0;

for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.js'))) {
  const p = require(path.join(dir, f));
  if (f === 'startup.js') { assert(typeof p.execute === 'function', 'startup.js: no execute'); continue; } // called by index.js, not the loader
  assert(p && (p.command || p.onText || p.handleText || p.groupFilter), `${f}: exports no command/onText/handleText/groupFilter`);
  n++;
}

for (const f of fs.readdirSync(path.join(root, 'library')).filter(f => f.endsWith('.js'))) {
  require(path.join(root, 'library', f));
}
require(path.join(root, 'main'));
require(path.join(root, 'config'));

console.log(`check-plugins: ok (${n} plugins)`);
process.exit(0);

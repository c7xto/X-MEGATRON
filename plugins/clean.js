'use strict';
// Temp-file cleanup. Runs by itself every 3 hours (files older than 30 min, so nothing in use is touched);
// the owner can still run it now with .clean.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const DAY = 24 * 60 * 60 * 1000;
// [folder, min age in ms (null = the sweep's age), only these file names]
const TARGETS = [
  [path.join(ROOT, 'database', 'tmp'), null],
  [path.join(ROOT, 'temp'), null],
  [path.join(ROOT, 'database', 'ffmpeg_cache'), null],
  [path.join(ROOT, 'node_modules', '.cache'), null],
  [path.join(ROOT, 'logs'), DAY, /\.log$/],
];

// delete old files under dir (recursively) and the folders left empty; returns { count, bytes }
function sweepDir(dir, minAge, only, out, top = true) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) {
        sweepDir(p, minAge, only, out, false);
        continue;
      }
      if (only && !only.test(e.name)) continue;
      const st = fs.statSync(p);
      if (Date.now() - st.mtimeMs < minAge) continue;
      fs.unlinkSync(p);
      out.count++; out.bytes += st.size;
    } catch (_) {}
  }
  if (!top) { try { fs.rmdirSync(dir); } catch (_) {} }   // only succeeds when empty
  return out;
}

function sweep(minAge) {
  const out = { count: 0, bytes: 0 };
  for (const [dir, age, only] of TARGETS) sweepDir(dir, age ?? minAge, only, out);
  return out;
}

// one timer, even after .reload re-requires this file
clearInterval(global.__zevCleanTimer);
global.__zevCleanTimer = setInterval(() => {
  const r = sweep(30 * 60 * 1000);
  if (r.count) console.log(`[clean] removed ${r.count} temp files (${(r.bytes / 1048576).toFixed(1)} MB)`);
}, 3 * 60 * 60 * 1000);
global.__zevCleanTimer.unref?.();

module.exports = {
  command: ['clean', 'cleaner', 'cleanup'],
  category: 'owner',
  desc: 'Clean temp files now (also runs by itself every 3 hours)',
  usage: '.clean',
  owner: true,
  sweep,

  async execute(sock, m, { reply }) {
    const r = sweep(10 * 60 * 1000);
    return reply(r.count
      ? `_Cleaned ${r.count} files, freed ${(r.bytes / 1048576).toFixed(2)} MB_`
      : '_Nothing to clean_');
  }
};

// Lifetime gifting memory. Survives restarts (data/gifters.json), so a big gifter is
// recognised and celebrated every time they come back, not just on the night they gifted.

import fs from 'node:fs';
import path from 'node:path';

// Highest first. Lifetime diamonds needed for each tier.
export const TIERS = [
  { name: 'Legend', min: 10_000 },
  { name: 'Hero', min: 1_000 },
  { name: 'Supporter', min: 100 },
  { name: 'Fan', min: 1 },
];
export const VIP_TIERS = new Set(['Hero', 'Legend']);

export function tierFor(lifetime) {
  for (const t of TIERS) if (lifetime >= t.min) return t.name;
  return null;
}

export function createGifterBook({ file, saveDelayMs = 2000 } = {}) {
  let users = Object.create(null); // no prototype: a handle like 'constructor' is just a key
  if (file && fs.existsSync(file)) {
    try {
      users = Object.assign(Object.create(null), JSON.parse(fs.readFileSync(file, 'utf8')).users);
    } catch (err) {
      // Never lose the file over a parse error: keep it aside and start a fresh one.
      const aside = `${file}.broken-${Date.now()}`;
      fs.renameSync(file, aside);
      console.error(`gifters file unreadable (${err.message}); moved to ${aside}`);
    }
  }

  let saveTimer = null;
  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ users }, null, 1));
    fs.renameSync(tmp, file); // atomic: a crash mid-write can't corrupt the real file
  }
  // A failed save (disk full, permissions) must never kill the stream: log it and retry later.
  function safeFlush() {
    try {
      flush();
    } catch (err) {
      console.error(`could not save gifters file (${err.message}); will retry`);
      saveTimer = null;
      scheduleSave();
    }
  }
  const scheduleSave = () => {
    if (!saveTimer) saveTimer = setTimeout(safeFlush, saveDelayMs);
  };

  return {
    /** Add diamonds for a gifter. Returns their lifetime total, tier and the tier before. */
    add(key, handle, diamonds) {
      const now = Date.now();
      const rec = users[key] || (users[key] = { handle, lifetime: 0, firstSeen: now });
      const prevTier = tierFor(rec.lifetime);
      rec.handle = handle;
      rec.lifetime += diamonds;
      rec.lastSeen = now;
      scheduleSave();
      return { lifetime: rec.lifetime, tier: tierFor(rec.lifetime), prevTier };
    },
    lookup(key) {
      const rec = users[key];
      return rec ? { ...rec, tier: tierFor(rec.lifetime) } : null;
    },
    flush: safeFlush,
  };
}

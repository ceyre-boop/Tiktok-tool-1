// Tonight's stream only: who has gifted the most (the Throne) and who already got a VIP entrance.

const ENTRANCE_EVERY_MS = 10 * 60_000; // TikTok re-sends joins; one red carpet per 10 min per person

export function createSession() {
  const totals = new Map(); // handle -> diamonds this stream
  const lastEntrance = new Map(); // key -> ms
  let throne = null; // { user, diamonds }

  return {
    /**
     * Count a gift. The king is whoever has gifted the most tonight; a tie keeps the current king
     * (you have to beat the king, not match them).
     * Returns { throne, crowned (first king of the night), dethroned: { from, to } | null }.
     */
    addGift(user, diamonds) {
      const total = (totals.get(user) || 0) + Math.max(0, diamonds || 0);
      totals.set(user, total);
      let crowned = false;
      let dethroned = null;
      if (total > 0) {
        if (!throne) {
          throne = { user, diamonds: total };
          crowned = true;
        } else if (throne.user === user) {
          throne = { user, diamonds: total };
        } else if (total > throne.diamonds) {
          dethroned = { from: throne.user, to: user };
          throne = { user, diamonds: total };
        }
      }
      return { throne, crowned, dethroned };
    },
    throne: () => throne,
    top(n = 5) {
      return [...totals].sort((a, b) => b[1] - a[1]).slice(0, n).map(([user, diamonds]) => ({ user, diamonds }));
    },
    shouldAnnounceEntrance(key, now = Date.now()) {
      const last = lastEntrance.get(key);
      if (last !== undefined && now - last < ENTRANCE_EVERY_MS) return false;
      lastEntrance.set(key, now);
      return true;
    },
  };
}

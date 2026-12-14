// Pure game rules shared by the page and the node tests. No DOM, no window, no canvas here.

export const W = 1080;
export const H = 1920;
// Where game modes draw. Above it: the HUD (throne, mode, timer), kept below TikTok's own top bar.
// Below it: hook banner, chat, and the frame for Colin's camera.
export const ARENA = { x: 0, y: 330, w: 1080, h: 1020 };

export const TIER_COLORS = {
  Fan: '#5ee7ff',
  Supporter: '#c47bff',
  Hero: '#ff9f1a',
  Legend: '#ffd84a',
};
export const tierColor = (tier) => TIER_COLORS[tier] || '#e8ecf5';

// Gift moments by the combo's running value (diamonds x count).
// Dollar labels are what the viewer pays, at about 75 coins per $1.
// hype20 / hype50 / hype100 (~$20 / $50 / $100) freeze the game for a full-screen takeover.
export const MOMENT = { medium: 10, big: 100, break: 500, hype20: 1500, hype50: 3500, hype100: 7000 };
const MOMENT_RANK = { small: 0, medium: 1, big: 2, break: 3, hype20: 4, hype50: 5, hype100: 6 };
export const isHype = (m) => m === 'hype20' || m === 'hype50' || m === 'hype100';
export function momentTier(value) {
  if (value >= MOMENT.hype100) return 'hype100';
  if (value >= MOMENT.hype50) return 'hype50';
  if (value >= MOMENT.hype20) return 'hype20';
  if (value >= MOMENT.break) return 'break';
  if (value >= MOMENT.big) return 'big';
  if (value >= MOMENT.medium) return 'medium';
  return 'small';
}
export const momentRank = (m) => MOMENT_RANK[m] ?? 0;

// "Heart" gifts are help: they protect Colin instead of hurting him.
export const isHeartGift = (name) => /heart|love/i.test(name || '');

// ---------- votes ----------
/** "1", "2 pls", " 3!" -> option index (0-based), or null. */
export function parseVote(text, nOptions) {
  const m = /^\s*([1-9])(?!\d)/.exec(text || '');
  if (!m) return null;
  const i = Number(m[1]) - 1;
  return i < nOptions ? i : null;
}
/** votes: Map(user -> option index). One vote per person; the king's vote counts 3x. */
export function tallyVotes(votes, nOptions, king) {
  const counts = new Array(nOptions).fill(0);
  for (const [user, i] of votes) if (i >= 0 && i < nOptions) counts[i] += user === king ? 3 : 1;
  return counts;
}
/** Highest count wins; ties go to the earlier option. No votes -> fallback. */
export function winningOption(counts, fallback = 0) {
  let best = -1;
  let bestCount = 0;
  counts.forEach((c, i) => {
    if (c > bestCount) {
      best = i;
      bestCount = c;
    }
  });
  return best < 0 ? fallback : best;
}

// ---------- round flow ----------
export const PLAY_MODES = ['dodge', 'bugstorm', 'blockdrop', 'maze', 'rocks', 'snakepit', 'roadrush', 'girder', 'digdeep', 'cubehop', 'boss', 'tug', 'breaker'];
/** The 3 modes to offer in the next-mode vote: never the one just played, least recently played
 * first (history = mode ids, oldest first), so every game comes around. */
export function voteOptions(justPlayed, history = []) {
  return PLAY_MODES.filter((m) => m !== justPlayed)
    .map((m, i) => ({ m, i, at: history.lastIndexOf(m) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .slice(0, 3)
    .map((o) => o.m);
}
/** Least recently played mode (history = mode ids, oldest first). */
export function leastRecent(history, modes = PLAY_MODES) {
  let best = modes[0];
  let bestAt = Infinity;
  for (const m of modes) {
    const at = history.lastIndexOf(m);
    if (at < bestAt) {
      best = m;
      bestAt = at;
    }
  }
  return best;
}

export const PUNISHMENTS = [
  'Talk in a British accent for 5 minutes',
  '10 push-ups on camera',
  'Sing the next chat message',
  'Chat gives Colin a new name for the stream',
  'Speak only in questions for 3 minutes',
  'Read the meanest chat roast out loud',
  'Dance for 30 seconds, no stopping',
  'Talk like a sports commentator for the next round',
  'Do the next round with your eyes closed for 10 seconds',
];
/** Three different punishments, rotated by a counter so they don't repeat back to back. */
export function punishmentOptions(counter) {
  const n = PUNISHMENTS.length;
  return [0, 1, 2].map((k) => PUNISHMENTS[(counter * 3 + k) % n]);
}

// ---------- speech ----------
/** "@kady_1111_" -> "kady". Handles read aloud without the @, underscores or long digit tails. */
export function speakableName(handle) {
  const s = String(handle || '')
    .replace(/^@/, '')
    .replace(/[._]+/g, ' ')
    .replace(/\d{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s || 'someone';
}
/** Chat text worth reading aloud, or null (links, spam, walls of text, emoji-only). */
export function speakableChat(text) {
  const t = String(text || '').trim();
  if (!t || t.length > 120) return null;
  if (/https?:|www\.|\.(com|net|gg|ly)\b/i.test(t)) return null;
  if (/^\[(emote|empty)\]$/.test(t)) return null;
  if (!/[a-z]{2,}/i.test(t)) return null; // emoji / numbers only
  if (/(.)\1{6,}/.test(t)) return t.replace(/(.)\1{3,}/g, '$1$1$1');
  return t;
}

// ---------- skip meter ----------
// Colin banks points every round (more for a win); every SKIP_COST points = one challenge skip.
// About 3.5 min per round, so a skip comes every ~20-30 min depending on how often he wins.
export const SKIP_POINTS = { played: 10, win: 15 };
export const SKIP_COST = 100;
export const roundPoints = (winner) => SKIP_POINTS.played + (winner === 'colin' ? SKIP_POINTS.win : 0);
/** { points, used } -> skips available now. */
export const skipsAvailable = (m) => Math.max(0, Math.floor((m?.points || 0) / SKIP_COST) - (m?.used || 0));

// ---------- gift reminder ----------
// Shown in the lane when nobody has gifted for a while. Never pushy: gifts are optional.
export const GIFT_REMINDERS = [
  'Gifts are NEVER required 💜 hanging out is enough',
  '🎁 A Hand Heart (100 coins) or more = your name HUGE on screen',
  'Every single gift gets a thank-you from Colin 🙏',
];

export function fmtTime(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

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
export const PLAY_MODES = ['bugstorm', 'maze', 'rocks', 'girder', 'boss', 'highway'];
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
  'Talk in a British accent for 1 minute',
  '5 push-ups on camera',
  'Sing the next chat message',
  'Chat picks Colin a nickname for the next round',
  'Speak only in questions for 1 minute',
  'Read the funniest chat roast out loud',
  'Dance for 15 seconds',
  'Talk like a sports commentator for 1 minute',
  'Do your best evil laugh',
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

// ---------- sound ----------
// Control-page soundboard. sfx = a sound from sound.js; say = a Jarvis line (rendered once, cached).
export const SOUNDBOARD = [
  { id: 'airhorn', label: '📯 Air horn', sfx: 'airhorn' },
  { id: 'drumroll', label: '🥁 Drum roll', sfx: 'drumroll' },
  { id: 'rimshot', label: '🥁 Ba-dum-tss', sfx: 'rimshot' },
  { id: 'buzzer', label: '❌ Wrong buzzer', sfx: 'buzzer' },
  { id: 'ding', label: '✅ Ding', sfx: 'ding' },
  { id: 'womp', label: '📉 Womp womp', sfx: 'womp' },
  { id: 'thunder', label: '⚡ Thunder', sfx: 'thunder' },
  { id: 'boom', label: '💥 Boom', sfx: 'boom' },
  { id: 'whoosh', label: '💨 Whoosh', sfx: 'whoosh' },
  { id: 'fanfare', label: '🎺 Fanfare', sfx: 'fanfare' },
  { id: 'cooked', label: '🗣 "Colin is cooked"', say: 'Colin is cooked. Absolutely cooked.' },
  { id: 'destroy', label: '🗣 "Chat, destroy him"', say: 'Chat. Destroy him.' },
  { id: 'easy', label: '🗣 "Too easy"', say: 'Too easy. Is that all you have, chat?' },
  { id: 'wake', label: '🗣 "Wake up, chat"', say: 'Wake up, chat! He thinks you are asleep.' },
  { id: 'embarrassing', label: '🗣 "Embarrassing"', say: 'Oh dear. That was embarrassing.' },
  { id: 'nope', label: '🗣 "Absolutely not"', say: 'Absolutely not.' },
  { id: 'evil', label: '🗣 "Chat is evil"', say: 'Chat is evil tonight. I love it.' },
  { id: 'respect', label: '🗣 "Respect"', say: 'Okay. I will admit it. That was impressive.' },
];
export const soundById = (id) => SOUNDBOARD.find((s) => s.id === id) || null;

// Jarvis needles chat while a game is quiet. Provocative, never mean about anyone real, never
// asks for gifts outright (gifts are optional).
export const TAUNTS = [
  'Chat, he is winning. Are you just going to watch?',
  'Colin thinks this chat is too nice to beat him. Prove him wrong.',
  'I have seen sleepier chats. Not many, though.',
  'Type in chat. Make his life difficult.',
  'Colin says this chat cannot stop him. Thoughts?',
  'Every tap makes it harder for him. Just saying.',
  'Somebody wake up chat. Colin is getting comfortable.',
  'Is Colin actually good at this, or is chat just being kind?',
];
export const TAUNT_QUIET_MS = 30_000; // Jarvis taunts after this long with nothing said
/** A taunt, never the same one twice in a row. */
export function pickTaunt(prev, list = TAUNTS, rnd = Math.random) {
  const pool = list.filter((t) => t !== prev);
  return pool[Math.floor(rnd() * pool.length)] || list[0];
}

// ---------- Jarvis line variety (Colin 2026-12-14: "it can't be too repetitive") ----------
// {name} {tier} {gift} are filled in by fillLine. A line is never picked twice in a row per pool.
export const LINES = {
  vipEnter: [
    '{tier} {name} has entered the room.',
    'Make way. {tier} {name} just walked in.',
    '{name} is here. {tier} status. Act accordingly.',
    'Heads up. {tier} {name} just pulled up.',
    'The {tier} has arrived. Welcome back, {name}.',
    'Everybody sit up straight. {name} is in the building.',
    '{name}! The {tier} returns.',
    'Red carpet out. {tier} {name} is here.',
  ],
  // Said after a VIP entrance only in small rooms, and not every time.
  love: ['Everybody show some love!', 'Chat, say hi!', 'Hearts in the chat for {name}.', 'Give them a proper welcome, chat.'],
  hi: [
    'Hey {name}.',
    'What is up, {name}.',
    'Welcome in, {name}.',
    'Yo, {name}.',
    '{name}, pull up a chair.',
    '{name} just joined. Say hi.',
    'Look who it is. {name}.',
    '{name}, you are just in time.',
  ],
  big: [
    '{name}! {gift}! Thank you!',
    '{name} with the {gift}! Huge!',
    'A {gift} from {name}. Respect.',
    '{name} just dropped a {gift}. Colin is shaking.',
    'Big {gift} from {name}! Chat, look at that.',
  ],
  // 500+ coins. Never "broke Colin": that line is Colin's own, for truly insane nights (2026-12-14).
  break: [
    '{name}! {gift}! That is massive!',
    'Whoa. {name} with the {gift}. Thank you!',
    '{name} came to play. {gift}!',
    'Chat, did you see that? {name}! {gift}!',
  ],
  hype: [
    'STOP EVERYTHING! {name} just sent {gift}! THANK YOU!',
    'Are you serious? {name}! {gift}! Thank you!',
    '{name} just sent {gift}! This stream is officially legendary!',
    'Somebody check on Colin. {name} just sent {gift}!',
  ],
  tierUp: [
    '{name} just became a {tier}!',
    '{name} leveled up. {tier}!',
    'New {tier} in the house. {name}!',
    'Promotion! {name} is now a {tier}.',
  ],
};

export function fillLine(line, vars = {}) {
  return String(line).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? '')).replace(/\s+/g, ' ').trim();
}

/** Picks a line from a pool, never the same as last time for that pool. last: Map(pool -> line). */
export function pickLine(pool, last, rnd = Math.random) {
  const list = LINES[pool] || [];
  const line = pickTaunt(last?.get(pool), list, rnd);
  last?.set(pool, line);
  return line;
}

// How Jarvis greets people, by how many are watching (Colin: "it really depends on how many
// people are in the room"). viewers null = unknown, treated as a small room.
//   small  (<= 15): say hi to regular joiners (one every 8s at most); VIPs + a love call half the time
//   medium (<= 60): hi to a regular joiner at most every 30s; VIPs, love call a quarter of the time
//   big    (> 60):  no regular hellos; VIP entrance line only
export function greetPlan(viewers) {
  const v = Number(viewers);
  if (!Number.isFinite(v) || v <= 15) return { room: 'small', hiGapMs: 8_000, loveChance: 0.5 };
  if (v <= 60) return { room: 'medium', hiGapMs: 30_000, loveChance: 0.25 };
  return { room: 'big', hiGapMs: Infinity, loveChance: 0 };
}

// Control-page on/off switches. key -> [label, default]. 'all' flips the SOUND_AND_FX group.
export const SWITCHES = {
  voice: ['🗣 Jarvis voice (all talking)', true],
  readChat: ['💬 Read chat aloud', false],
  greet: ['👋 Greet people joining', true],
  shoutouts: ['🎁 Gift shoutouts', true],
  taunts: ['😈 Trash talk', true],
  sfx: ['🔊 Sound effects (all)', true],
  giftSfx: ['🌹 Gift sounds', true],
  fx: ['✨ Screen flashes & shake', true],
  viewers: ['👀 Show viewer count', true],
  battle: ['⚔️ Battle mode', false],
  paused: ['⏸ Pause', false],
  camSmall: ['📷 Small cam', false],
};
export const SOUND_AND_FX = ['voice', 'greet', 'shoutouts', 'taunts', 'sfx', 'giftSfx', 'fx'];
export const defaultControl = () => Object.fromEntries(Object.entries(SWITCHES).map(([k, [, on]]) => [k, on]));

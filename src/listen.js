// Connects to a TikTok LIVE and logs every chat, gift, like, follow and join.
// Usage: TIKTOK_USER=someone npm start

import {
  TikTokLiveConnection,
  WebcastEvent,
  ControlEvent,
  UserOfflineError,
} from 'tiktok-live-connector';

const user = (process.env.TIKTOK_USER || '').replace(/^@/, '').trim();
if (!user) {
  console.error('Set TIKTOK_USER, e.g.  TIKTOK_USER=someone npm start');
  process.exit(1);
}

const MIN_DELAY = 5_000; // first retry after 5s
const MAX_DELAY = 120_000; // never wait more than 2 min
const OFFLINE_DELAY = 60_000; // check once a minute while the user isn't live

const ts = () => new Date().toISOString();
const log = (tag, msg) => console.log(`[${ts()}] ${tag.padEnd(7)} ${msg}`);
// Field names below come from real v2.5.0 events (they differ from the library README);
// the README names are kept as fallbacks.
const who = (u) => {
  const handle = u?.displayId || u?.uniqueId;
  return handle ? `@${handle}` : u?.nickname || '?';
};

// Pass {} explicitly: v2.5.0 crashes when options is undefined.
const connection = new TikTokLiveConnection(user, {});

let delay = MIN_DELAY;
let retryTimer = null;
let stopping = false;

connection.on(WebcastEvent.CHAT, (d) => {
  const text = (d.content ?? d.comment ?? '').trim();
  log('CHAT', `${who(d.user)}: ${text || (d.emotes?.length ? '[emote]' : '[empty]')}`);
});

connection.on(WebcastEvent.GIFT, (d) => {
  const g = d.gift || {};
  const name = g.name || d.giftDetails?.giftName || `gift#${d.giftId}`;
  const diamonds = Number(g.diamondCount ?? d.giftDetails?.diamondCount ?? 0);
  // Streakable gifts fire repeatedly while the combo runs, then once more with repeatEnd set.
  const streakable = (g.type ?? d.giftDetails?.giftType) === 1 || g.combo === true;
  const streaking = streakable && !d.repeatEnd;
  const tag = streaking ? 'GIFT..' : 'GIFT';
  const total = diamonds * (d.repeatCount || 1);
  log(tag, `${who(d.user)} sent ${name} x${d.repeatCount} (${diamonds} diamonds each, ${total} total)${streaking ? ' [streak in progress]' : ''}`);
});

connection.on(WebcastEvent.LIKE, (d) =>
  log('LIKE', `${who(d.user)} sent ${d.count ?? d.likeCount} like(s) (room total ${d.total ?? d.totalLikeCount})`),
);

connection.on(WebcastEvent.FOLLOW, (d) => log('FOLLOW', `${who(d.user)} followed`));

connection.on(WebcastEvent.MEMBER, (d) => log('JOIN', `${who(d.user)} joined`));

connection.on(WebcastEvent.STREAM_END, () => {
  log('STATUS', `@${user} ended the stream`);
});

connection.on(ControlEvent.DISCONNECTED, ({ code, reason } = {}) => {
  if (stopping) return;
  log('STATUS', `disconnected (code ${code ?? '?'}${reason ? `, ${reason}` : ''})`);
  scheduleRetry(delay);
});

// Connect failures are reported by connect() below; this catches errors mid-stream.
connection.on(ControlEvent.ERROR, ({ info, exception } = {}) => {
  if (info === 'Error while connecting') return;
  log('ERROR', `${info || 'error'}${exception?.message ? `: ${exception.message}` : ''}`);
});

function scheduleRetry(ms) {
  if (stopping || retryTimer) return;
  log('STATUS', `retrying in ${Math.round(ms / 1000)}s`);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    connect();
  }, ms);
  delay = Math.min(delay * 2, MAX_DELAY);
}

async function connect() {
  log('STATUS', `connecting to @${user}...`);
  try {
    const state = await connection.connect();
    delay = MIN_DELAY;
    log('STATUS', `connected to @${user} (room ${state.roomId})`);
  } catch (err) {
    if (err instanceof UserOfflineError || /offline|isn't online|not live/i.test(err?.message || '')) {
      log('OFFLINE', `@${user} is not live right now. Checking again in ${OFFLINE_DELAY / 1000}s.`);
      scheduleRetry(OFFLINE_DELAY);
      delay = MIN_DELAY; // offline isn't a failure, so don't grow the backoff
      return;
    }
    log('ERROR', `could not connect: ${err?.message || err}`);
    scheduleRetry(delay);
  }
}

function shutdown() {
  stopping = true;
  clearTimeout(retryTimer);
  log('STATUS', 'stopping');
  try { connection.disconnect(); } catch {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

connect();

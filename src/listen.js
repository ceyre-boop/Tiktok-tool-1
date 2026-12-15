// Connects to a TikTok LIVE, logs every chat, gift, like, follow and join,
// and pushes each one to the overlay page (src/server.js) over a WebSocket.
// Usage: TIKTOK_USER=someone npm start   → overlay at http://localhost:4370
//
// wire() is the single place raw TikTok events are read and turned into overlay
// events. test/fake-events.js feeds it a scripted stream through the same path.

import { pathToFileURL } from 'node:url';
import {
  TikTokLiveConnection,
  WebcastEvent,
  ControlEvent,
  UserOfflineError,
} from 'tiktok-live-connector';
import { startOverlayServer } from './server.js';

const MIN_DELAY = 5_000; // first retry after 5s
const MAX_DELAY = 120_000; // never wait more than 2 min
const OFFLINE_DELAY = 60_000; // check once a minute while the user isn't live

const ts = () => new Date().toISOString();
export const log = (tag, msg) => console.log(`[${ts()}] ${tag.padEnd(7)} ${msg}`);
// Field names below come from real v2.5.0 events (they differ from the library README);
// the README names are kept as fallbacks.
const who = (u) => {
  const handle = u?.displayId || u?.uniqueId;
  return handle ? `@${handle}` : u?.nickname || '?';
};

// The display name viewers see in TikTok chat ("Rocky Lane"), next to the @handle.
const nick = (u) => (typeof u?.nickname === 'string' && u.nickname.trim() ? u.nickname.trim() : null);

// TikTok's numeric user id: stable across handle changes, so lifetime gifting follows the person.
const uid = (u) => (u?.id ?? u?.userId ?? null) === null ? null : String(u.id ?? u.userId);

/**
 * Register handlers on `source` (a TikTokLiveConnection or any EventEmitter that emits
 * WebcastEvent names with the same data shapes). Each event is logged and passed to `emit`.
 */
export function wire(source, emit = () => {}) {
  let sessionDiamonds = 0;
  let comboSeq = 0;
  // Streakable gifts arrive as repeated events with a growing repeatCount, then one more
  // with repeatEnd set. Track what each running combo has already counted so diamonds are
  // added once, as the combo grows, and the page can update a single reaction per combo.
  const combos = new Map(); // `${userId}:${giftId}` -> { id, counted }

  // One bad event must not crash the stream: log it and keep going.
  const on = (event, handler) =>
    source.on(event, (d) => {
      try {
        handler(d || {});
      } catch (err) {
        log('ERROR', `bad ${event} event skipped: ${err.message}`);
      }
    });

  on(WebcastEvent.CHAT, (d) => {
    const raw = (d.content ?? d.comment ?? '').trim();
    const text = raw || (d.emotes?.length ? '[emote]' : '[empty]');
    log('CHAT', `${who(d.user)}: ${text}`);
    emit({ type: 'chat', user: who(d.user), nick: nick(d.user), userId: uid(d.user), text });
  });

  on(WebcastEvent.GIFT, (d) => {
    const g = d.gift || {};
    const name = g.name || d.giftDetails?.giftName || `gift#${d.giftId}`;
    const rawDiamonds = Number(g.diamondCount ?? d.giftDetails?.diamondCount ?? 0);
    const diamonds = Number.isFinite(rawDiamonds) && rawDiamonds > 0 ? rawDiamonds : 0;
    const count = Number(d.repeatCount) || 1;
    const streakable = (g.type ?? d.giftDetails?.giftType) === 1 || g.combo === true;
    const streaking = streakable && !d.repeatEnd;

    let comboId;
    let newUnits;
    if (streakable) {
      const key = `${d.user?.id ?? who(d.user)}:${d.giftId}`;
      let c = combos.get(key);
      // A lower count than already counted means the old combo's end was missed: start fresh.
      if (!c || count < c.counted) c = { id: `c${++comboSeq}`, counted: 0 };
      newUnits = count - c.counted;
      c.counted = count;
      comboId = c.id;
      if (streaking) combos.set(key, c);
      else combos.delete(key);
    } else {
      newUnits = count;
      comboId = `g${++comboSeq}`;
    }
    sessionDiamonds += newUnits * diamonds;

    const value = diamonds * count;
    const tag = streaking ? 'GIFT..' : 'GIFT';
    log(tag, `${who(d.user)} sent ${name} x${count} (${diamonds} diamonds each, ${value} total)${streaking ? ' [streak in progress]' : ''}`);
    emit({
      type: 'gift',
      user: who(d.user),
      nick: nick(d.user),
      userId: uid(d.user),
      gift: name,
      diamonds,
      count,
      value,
      delta: newUnits * diamonds, // diamonds this event adds (a combo step adds only its new units)
      comboId,
      final: !streaking,
      total: sessionDiamonds,
    });
  });

  on(WebcastEvent.LIKE, (d) => {
    const count = Number(d.count ?? d.likeCount) || 1;
    const total = d.total ?? d.totalLikeCount;
    log('LIKE', `${who(d.user)} sent ${count} like(s) (room total ${total})`);
    emit({ type: 'like', user: who(d.user), nick: nick(d.user), count, total: Number(total) || null });
  });

  on(WebcastEvent.FOLLOW, (d) => {
    log('FOLLOW', `${who(d.user)} followed`);
    emit({ type: 'follow', user: who(d.user), nick: nick(d.user), userId: uid(d.user) });
  });

  // How many people are watching right now (shown on the game screen; sets how chatty greetings are).
  on(WebcastEvent.ROOM_USER, (d) => {
    const count = Number(d.viewerCount ?? d.total);
    if (Number.isFinite(count) && count >= 0) emit({ type: 'viewers', count });
  });

  on(WebcastEvent.MEMBER, (d) => {
    log('JOIN', `${who(d.user)} joined`);
    emit({ type: 'join', user: who(d.user), nick: nick(d.user), userId: uid(d.user), viewers: Number(d.memberCount) || null });
  });
}

async function main() {
  const user = (process.env.TIKTOK_USER || '').replace(/^@/, '').trim();
  if (!user) {
    console.error('Set TIKTOK_USER, e.g.  TIKTOK_USER=someone npm start');
    process.exit(1);
  }

  const overlay = startOverlayServer();
  try {
    await overlay.ready;
  } catch (err) {
    console.error(err.code === 'EADDRINUSE'
      ? `Port ${process.env.PORT || 4370} is already in use (is another copy running?). Stop it or set PORT.`
      : `Overlay server failed to start: ${err.message}`);
    process.exit(1);
  }
  log('STATUS', `overlay running at ${overlay.url}`);

  // Pass {} explicitly: v2.5.0 crashes when options is undefined.
  const connection = new TikTokLiveConnection(user, {});
  wire(connection, overlay.broadcast);

  let delay = MIN_DELAY;
  let retryTimer = null;
  let stopping = false;

  const status = (text) => {
    log('STATUS', text);
    overlay.broadcast({ type: 'status', text });
  };

  connection.on(WebcastEvent.STREAM_END, () => status(`@${user} ended the stream`));

  connection.on(ControlEvent.DISCONNECTED, ({ code, reason } = {}) => {
    if (stopping) return;
    status(`disconnected (code ${code ?? '?'}${reason ? `, ${reason}` : ''})`);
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
      status(`connected to @${user} (room ${state.roomId})`);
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

  async function shutdown() {
    stopping = true;
    clearTimeout(retryTimer);
    log('STATUS', 'stopping');
    try { connection.disconnect(); } catch {}
    await overlay.close();
    process.exit(0);
  }
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  connect();
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();

// The game's voice: Colin's saved JARVIS voice (Kokoro bm_daniel), rendered on this Mac by the
// server (GET /api/tts) and played here, so LIVE Studio's Chrome audio capture puts it on stream.
// (The Mac's built-in speech voice was dropped 2026-12-14: "it loses everybody".)
// A small priority queue: big moments cut in, chat is sampled so it never runs minutes behind.
//   prio 3 = BREAK / VIP entrance / dethroned / tier up  (interrupts anything lower)
//   prio 2 = gifts, round start and end, vote results
//   prio 1 = taunts, chat (chat reading is off by default; '💬 Read chat aloud' on the control page)

import { speakableChat, speakableName } from './rules.js';

const CHAT_GAP_MS = 3500;
const MAX_QUEUE = 4;
const REPEAT_MS = 20_000; // the same line twice within 20s is dropped
const STALE_MS = 8000; // a line still waiting after this is dropped (prio < 3); render takes ~1s
const STUCK_MS = 20_000;

export const ttsUrl = (text) => `/api/tts?text=${encodeURIComponent(text)}`;

export function createVoice() {
  const canPlay = typeof Audio !== 'undefined';
  let enabled = true;
  let readChat = false;
  let unlocked = false; // Chrome only plays sound after one click or key on the page
  let current = null; // { prio, at, audio }
  const queue = []; // { text, prio, queuedAt }
  let lastChatAt = 0;
  let lastSaidAt = 0;
  const log = []; // last lines spoken, for checking without speakers
  const recent = new Map(); // text -> last time said

  // A lost "ended" event must never jam the queue.
  setInterval(() => {
    if (current && Date.now() - current.at > STUCK_MS) stopCurrent();
  }, 2000);

  function stopCurrent() {
    if (!current) return;
    const a = current.audio;
    current = null;
    try { a?.pause(); } catch {}
    next();
  }

  function next() {
    if (!canPlay || !enabled || !unlocked || current) return;
    // Commentary that waited too long is stale ("Halfway!" after Colin already broke): drop it.
    while (queue.length && queue[0].prio < 3 && Date.now() - queue[0].queuedAt > STALE_MS) queue.shift();
    const item = queue.shift();
    if (!item) return;
    const audio = new Audio(ttsUrl(item.text));
    current = { ...item, at: Date.now(), audio };
    const mine = current;
    const done = () => {
      if (current !== mine) return;
      current = null;
      next();
    };
    audio.onended = done;
    audio.onerror = done;
    log.push(item.text);
    if (log.length > 30) log.shift();
    lastSaidAt = Date.now();
    audio.play().catch(done);
  }

  function say(textToSay, prio = 2) {
    if (!textToSay || !enabled) return;
    const text = String(textToSay).replace(/\s+/g, ' ').trim().slice(0, 220);
    const now = Date.now();
    if (now - (recent.get(text) || 0) < REPEAT_MS) return;
    recent.set(text, now);
    if (recent.size > 50) recent.delete(recent.keys().next().value);
    lastSaidAt = now;
    const item = { text, prio, queuedAt: now };
    if (current && prio > current.prio && prio >= 3) {
      // Cut in: drop everything quieter, stop what's playing.
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].prio < prio) queue.splice(i, 1);
      queue.unshift(item);
      stopCurrent();
      return;
    }
    // Keep the queue short: drop the lowest-priority item to make room.
    if (queue.length >= MAX_QUEUE) {
      let low = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i].prio < queue[low].prio) low = i;
      if (queue[low].prio > prio) return;
      queue.splice(low, 1);
    }
    const at = queue.findIndex((q) => q.prio < prio);
    if (at < 0) queue.push(item);
    else queue.splice(at, 0, item);
    next();
  }

  return {
    say,
    /** Read a chat line aloud, rate-limited. */
    chat(user, msg) {
      if (!readChat) return;
      const t = speakableChat(msg);
      if (!t) return;
      const now = performance.now();
      if (now - lastChatAt < CHAT_GAP_MS || queue.length > 0) return;
      lastChatAt = now;
      say(`${speakableName(user)} says: ${t}`, 1);
    },
    unlock() {
      unlocked = true;
      next();
    },
    setReadChat(on) {
      readChat = !!on;
    },
    setEnabled(on) {
      enabled = !!on;
      if (!enabled) {
        queue.length = 0;
        stopCurrent();
      }
    },
    get enabled() {
      return enabled;
    },
    get available() {
      return canPlay;
    },
    /** ms since the voice last said (or queued) anything: the game taunts when it's quiet. */
    get quietMs() {
      return current || queue.length ? 0 : Date.now() - lastSaidAt;
    },
    spoken: () => [...log],
  };
}

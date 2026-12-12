// Text-to-speech through the browser's built-in voice (free, offline, no API key).
// A small priority queue: big moments cut in, chat is sampled so it never runs minutes behind.
//   prio 3 = BREAK / VIP entrance / dethroned / tier up  (interrupts anything lower)
//   prio 2 = gifts, round start and end, vote results
//   prio 1 = chat (off by default: Colin found a voice reading every line annoying)
// The voice only speaks for moments that matter; everything else is on screen only.

import { speakableChat, speakableName } from './rules.js';

const CHAT_GAP_MS = 3500;
const MAX_QUEUE = 4;
const REPEAT_MS = 20_000; // the same line twice within 20s is dropped
const READ_CHAT = false;
const VOICE_ON = false; // Colin, 2026-12-11: no audio, ever. The game never speaks.
const STALE_MS = 6000;

export function createVoice() {
  const synth = typeof speechSynthesis !== 'undefined' ? speechSynthesis : null;
  let enabled = VOICE_ON;
  let unlocked = false; // Chrome only speaks after one click on the page
  let current = null; // { prio }
  const queue = []; // { text, prio, rate, pitch }
  let lastChatAt = 0;
  let voice = null;
  const log = []; // last lines spoken, for checking without speakers

  const recent = new Map(); // text -> last time said
  // Most natural first: macOS Premium/Enhanced voices, then Google's, then the old defaults.
  const PREFER = [/\(Premium\)/i, /\(Enhanced\)/i, /^Google US English$/i, /^(Ava|Zoe|Evan|Nathan|Samantha)\b/i, /^Daniel\b/i];
  function pickVoice() {
    if (!synth) return;
    const en = synth.getVoices().filter((v) => /^en[-_]?(US|GB)?/i.test(v.lang));
    voice = null;
    for (const re of PREFER) {
      voice = en.find((v) => re.test(v.name) && /^en[-_]US/i.test(v.lang)) || en.find((v) => re.test(v.name));
      if (voice) break;
    }
    voice = voice || en[0] || null;
  }
  if (synth) {
    pickVoice();
    synth.addEventListener?.('voiceschanged', pickVoice);
  }

  // Chrome sometimes never fires onend (long lines, a busy tab). Don't let one lost line
  // jam the queue: anything still "speaking" after 15s is treated as finished.
  const STUCK_MS = 15_000;
  setInterval(() => {
    if (current && Date.now() - current.at > STUCK_MS) {
      current = null;
      synth?.cancel();
      next();
    }
  }, 2000);

  function next() {
    if (!synth || !enabled || !unlocked || current) return;
    // Commentary that waited too long is stale ("Halfway!" after Colin already broke): drop it.
    while (queue.length && queue[0].prio < 3 && Date.now() - queue[0].queuedAt > STALE_MS) queue.shift();
    const item = queue.shift();
    if (!item) return;
    const u = new SpeechSynthesisUtterance(item.text);
    if (voice) u.voice = voice;
    u.rate = item.rate ?? 1;
    u.pitch = item.pitch ?? 1;
    current = item;
    item.at = Date.now();
    const done = () => {
      if (current === item) current = null;
      next();
    };
    u.onend = done;
    u.onerror = done;
    log.push(item.text);
    if (log.length > 30) log.shift();
    synth.speak(u);
  }

  function say(textToSay, prio = 2, opts = {}) {
    if (!textToSay || !enabled) return;
    const now = Date.now();
    if (now - (recent.get(textToSay) || 0) < REPEAT_MS) return;
    recent.set(textToSay, now);
    if (recent.size > 50) recent.delete(recent.keys().next().value);
    const item = { text: String(textToSay).slice(0, 220), prio, queuedAt: now, ...opts };
    if (current && prio > current.prio && prio >= 3) {
      // Cut in: drop everything quieter, stop what's playing.
      for (let i = queue.length - 1; i >= 0; i--) if (queue[i].prio < prio) queue.splice(i, 1);
      queue.unshift(item);
      current = null;
      synth?.cancel();
      setTimeout(next, 30);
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
      if (!READ_CHAT) return;
      const t = speakableChat(msg);
      if (!t) return;
      const now = performance.now();
      if (now - lastChatAt < CHAT_GAP_MS || queue.length > 0) return;
      lastChatAt = now;
      say(`${speakableName(user)} says: ${t}`, 1, { rate: 1.12 });
    },
    unlock() {
      unlocked = true;
      next();
    },
    setEnabled(on) {
      enabled = VOICE_ON && !!on;
      if (!enabled) {
        queue.length = 0;
        current = null;
        synth?.cancel();
      }
    },
    get enabled() {
      return enabled;
    },
    get available() {
      return !!synth;
    },
    spoken: () => [...log],
  };
}

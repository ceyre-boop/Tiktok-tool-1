// Jarvis voice for the game: renders a line to mp3 with Colin's saved JARVIS voice (Kokoro
// bm_daniel, free, on this Mac) and caches it, so a line said twice renders once.
// One Python worker (tools/jarvis_tts.py) keeps the model loaded; jobs run one at a time.
// The browser can't run Kokoro, so the page asks GET /api/tts?text=... and plays the mp3.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VOICE_DIR = process.env.BUDDY_VOICE_DIR || path.join(os.homedir(), 'northbound/buddy-voice');
const JOB_TIMEOUT_MS = 20_000;
export const MAX_TTS_CHARS = 220;

/** The text as it will be spoken: one line, trimmed, capped. Empty -> null. */
export function cleanTtsText(text) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_TTS_CHARS);
  return /[a-z0-9]/i.test(t) ? t : null;
}
export const ttsKey = (text) => crypto.createHash('sha1').update(`jarvis|${text}`).digest('hex').slice(0, 20);

export function createTts({ cacheDir, python = path.join(VOICE_DIR, '.venv/bin/python'), script = path.join(root, 'tools/jarvis_tts.py') } = {}) {
  fs.mkdirSync(cacheDir, { recursive: true });
  let worker = null;
  let lines = null;
  const waiting = new Map(); // out path -> { resolve, reject, timer }
  const pending = new Map(); // out path -> promise (two asks for the same line share one render)

  const available = () => fs.existsSync(python) && fs.existsSync(script);

  function startWorker() {
    if (worker) return;
    worker = spawn(python, [script], { env: { ...process.env, BUDDY_VOICE_DIR: VOICE_DIR }, stdio: ['pipe', 'pipe', 'pipe'] });
    worker.stderr.on('data', () => {}); // model warnings; results come on stdout
    lines = readline.createInterface({ input: worker.stdout });
    lines.on('line', (line) => {
      let msg;
      try { msg = JSON.parse(line); } catch { return; }
      const w = msg.out && waiting.get(msg.out);
      if (!w) return;
      waiting.delete(msg.out);
      clearTimeout(w.timer);
      if (msg.ok) w.resolve(msg.out);
      else w.reject(new Error(msg.error || 'tts failed'));
    });
    worker.on('exit', () => {
      worker = null;
      for (const [out, w] of waiting) {
        clearTimeout(w.timer);
        w.reject(new Error('tts worker stopped'));
        waiting.delete(out);
      }
    });
    worker.on('error', () => {});
  }

  /** Path to the mp3 for this line, rendering it first if needed. */
  function render(text) {
    const t = cleanTtsText(text);
    if (!t) return Promise.reject(new Error('nothing to say'));
    const out = path.join(cacheDir, `${ttsKey(t)}.mp3`);
    if (fs.existsSync(out)) return Promise.resolve(out);
    if (pending.has(out)) return pending.get(out);
    if (!available()) return Promise.reject(new Error('jarvis voice not installed'));
    startWorker();
    const p = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(out);
        reject(new Error('tts timed out'));
      }, JOB_TIMEOUT_MS);
      waiting.set(out, { resolve, reject, timer });
      worker.stdin.write(`${JSON.stringify({ text: t, out })}\n`);
    }).finally(() => pending.delete(out));
    pending.set(out, p);
    return p;
  }

  return {
    render,
    available,
    /** Render fixed lines ahead of time so the first time they're said has no wait. */
    warm(texts) {
      if (!available()) return Promise.resolve();
      return texts.reduce((chain, t) => chain.then(() => render(t).catch(() => {})), Promise.resolve());
    },
    close() {
      worker?.stdin.end();
      worker?.kill();
    },
  };
}

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTts, cleanTtsText, ttsKey, MAX_TTS_CHARS } from '../src/tts.js';
import { SOUNDBOARD, TAUNTS, pickTaunt, soundById } from '../public/game/rules.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tts-'));

// A worker that speaks the same line protocol as tools/jarvis_tts.py, minus Kokoro.
function fakeWorker(dir) {
  const f = path.join(dir, 'fake_worker.py');
  fs.writeFileSync(f, [
    'import json, sys',
    'print(json.dumps({"ready": True}), flush=True)',
    'for line in sys.stdin:',
    '    job = json.loads(line)',
    '    if "FAIL" in job["text"]:',
    '        print(json.dumps({"out": job["out"], "ok": False, "error": "boom"}), flush=True); continue',
    '    open(job["out"], "w").write(job["text"])',
    '    print(json.dumps({"out": job["out"], "ok": True}), flush=True)',
  ].join('\n'));
  return f;
}

test('cleanTtsText trims, joins lines, caps, rejects empty', () => {
  assert.equal(cleanTtsText('  hi \n there  '), 'hi there');
  assert.equal(cleanTtsText('🔥🔥'), null);
  assert.equal(cleanTtsText(''), null);
  assert.equal(cleanTtsText('x'.repeat(500)).length, MAX_TTS_CHARS);
  assert.equal(ttsKey('a'), ttsKey('a'));
  assert.notEqual(ttsKey('a'), ttsKey('b'));
});

test('tts worker: renders, caches, shares a pending render, survives a failed line', async () => {
  const dir = tmp();
  const tts = createTts({ cacheDir: path.join(dir, 'cache'), python: '/usr/bin/python3', script: fakeWorker(dir) });
  try {
    const [a, b] = await Promise.all([tts.render('Hello chat'), tts.render(' Hello   chat ')]);
    assert.equal(a, b);
    assert.equal(fs.readFileSync(a, 'utf8'), 'Hello chat');
    await assert.rejects(tts.render('FAIL please'), /boom/);
    const c = await tts.render('Still alive');
    assert.equal(fs.readFileSync(c, 'utf8'), 'Still alive');
    fs.writeFileSync(a, 'cached'); // a second ask is served from the cache, not re-rendered
    assert.equal(fs.readFileSync(await tts.render('Hello chat'), 'utf8'), 'cached');
  } finally {
    tts.close();
  }
});

test('tts: missing voice install rejects instead of hanging', async () => {
  const dir = tmp();
  const tts = createTts({ cacheDir: dir, python: path.join(dir, 'nope'), script: path.join(dir, 'nope.py') });
  await assert.rejects(tts.render('hi'), /not installed/);
  assert.equal(tts.available(), false);
});

test('soundboard and taunts', () => {
  assert.equal(new Set(SOUNDBOARD.map((s) => s.id)).size, SOUNDBOARD.length);
  for (const s of SOUNDBOARD) assert.ok(!!s.sfx !== !!s.say, s.id);
  assert.equal(soundById('airhorn').sfx, 'airhorn');
  assert.equal(soundById('not-a-sound'), null);
  for (let i = 0; i < 20; i++) assert.notEqual(pickTaunt(TAUNTS[0]), TAUNTS[0]);
  assert.ok(TAUNTS.every((t) => !/gift/i.test(t))); // taunts never ask for gifts
});

test('every soundboard sfx exists in sound.js', async () => {
  const src = fs.readFileSync(new URL('../public/game/sound.js', import.meta.url), 'utf8');
  for (const s of SOUNDBOARD.filter((x) => x.sfx)) assert.match(src, new RegExp(`\\n    ${s.sfx}\\(t\\)`), s.sfx);
});

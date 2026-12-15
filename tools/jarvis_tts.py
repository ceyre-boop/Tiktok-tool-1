"""Jarvis voice worker for the game server (Kokoro bm_daniel, Colin's saved JARVIS voice).

Loads the model once, then reads one JSON job per line on stdin:
    {"text": "...", "out": "/abs/path/file.mp3"}
and answers one JSON line per job on stdout:
    {"out": "...", "ok": true}   or   {"out": "...", "ok": false, "error": "..."}

Runs with the buddy-voice venv (see src/tts.js). Same settings as speak.py's JARVIS preset.
"""
import json, os, subprocess, sys, tempfile

VOICE_DIR = os.environ.get("BUDDY_VOICE_DIR", os.path.expanduser("~/northbound/buddy-voice"))

import soundfile as sf
from kokoro_onnx import Kokoro

k = Kokoro(f"{VOICE_DIR}/model/kokoro-v1.0.onnx", f"{VOICE_DIR}/model/voices-v1.0.bin")
print(json.dumps({"ready": True}), flush=True)

for line in sys.stdin:
    try:
        job = json.loads(line)
    except Exception:
        continue
    out = job.get("out", "")
    try:
        y, sr = k.create(job["text"], voice="bm_daniel", speed=1.08, lang="en-gb")
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as t:
            sf.write(t.name, y, sr)
        tmp_out = out + ".part.mp3"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", t.name, "-b:a", "96k", tmp_out], check=True)
        os.replace(tmp_out, out)
        os.unlink(t.name)
        print(json.dumps({"out": out, "ok": True}), flush=True)
    except Exception as e:  # one bad line must never stop the voice
        print(json.dumps({"out": out, "ok": False, "error": str(e)[:200]}), flush=True)

"""Listens to the generated lines with a local speech recogniser (Whisper base.en) and compares them with voice.json. Usage: .venv/bin/python check.py <video-dir>"""
import json, os, re, sys, difflib
import librosa
from faster_whisper import WhisperModel
d = sys.argv[1]; L = json.load(open(os.path.join(d, "voice.json"))); m = WhisperModel("base.en", device="cpu", compute_type="int8", cpu_threads=4)
n = lambda s: re.sub(r"[^a-z0-9 ]", "", s.lower().replace("-", " ").replace("$20,000", "twenty thousand dollars")).split()
bad = 0
for k, t in L.items():
    h = " ".join(s.text for s in m.transcribe(librosa.load(os.path.join(d, f"voice-{k}.wav"), sr=16000)[0], language="en")[0]).strip(); r = difflib.SequenceMatcher(None, n(t), n(h)).ratio()
    bad += r < 0.72; print(k, f"{r:.2f}", "" if r >= 0.72 else "CHECK", "|", h)
sys.exit(1 if bad else 0)

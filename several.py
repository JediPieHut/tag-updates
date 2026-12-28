"""Listens to several made-up tracks at once with the app's own Python: a whole run, one that is stopped halfway, and one where
a process crashes.  <app>/resources/python/python.exe several.py [<app>/resources] [folder to work in]"""
import json, os, pathlib, shutil, subprocess, sys, tempfile, threading, time, urllib.parse

import numpy as np
import psutil
import soundfile

R = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else pathlib.Path(sys.executable).parent.parent).resolve()
HOME = pathlib.Path(sys.argv[2] if len(sys.argv) > 2 else tempfile.mkdtemp())
WIN, TRACKS, AT_ONCE = os.name == "nt", 12, 4
wrong = []
sys.stdout.reconfigure(encoding="utf-8", errors="replace")


def check(what, ok, more=""):
    print("OK  " if ok else "FAIL", what, more, flush=True)
    if not ok:
        wrong.append(what)


def music(folder):
    rate, t = 44100, np.arange(44100 * 110) / 44100
    for i in range(TRACKS):
        beat = 60 / (120 + 2 * i)
        k, h, on = t % beat, (t + beat / 2) % beat, (t > 25) & (t < 85)
        kick = np.sin(2 * np.pi * (50 * k + 12 * (1 - np.exp(-k * 30)))) * np.exp(-k * 9) * on
        hat = (np.random.default_rng(i).random(len(t)) - .5) * np.exp(-h * 60)
        tone = sum(np.sin(2 * np.pi * 110 * 2 ** ((i + n) / 12) * t) for n in (0, 3, 7)) * np.exp(-(t % (beat * 1.5)) * 4)
        soundfile.write(folder / f"Närkä {i:02} & 日.{'flac' if i % 2 else 'wav'}", (.45 * kick + .15 * hat + .1 * tone).astype("float32"), rate)


def library(home, songs):
    shutil.rmtree(home, ignore_errors=True)
    home.mkdir(parents=True)
    shutil.copy(R / "genres.yaml", home)
    shutil.copytree(R / "models", home / "models")
    rows = "".join(f'<TRACK TrackID="{i}" Name="Song {i}" Artist="Tester" Genre="Techno" TotalTime="110" Location="file://localhost/{urllib.parse.quote(str(p).replace(os.sep, "/").lstrip("/"), safe="/:")}"/>' for i, p in enumerate(songs, 1))
    keys = "".join(f'<TRACK Key="{i}"/>' for i in range(1, len(songs) + 1))
    (home / "lib.xml").write_text(f'<?xml version="1.0" encoding="UTF-8"?><DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="6.8"/><COLLECTION Entries="{len(songs)}">{rows}</COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="1"><NODE Name="Set" Type="1" KeyType="0" Entries="{len(songs)}">{keys}</NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>', "utf-8")


def run(home, *args, halfway=None, limit=420):
    """As the app runs it. ``halfway(process, its children)`` is called once, after three tracks."""
    p = subprocess.Popen([sys.executable, "-B", "-m", "djtagger.cli", *args], cwd=home, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace",
                         env={**os.environ, "PYTHONPATH": str(R / "src"), "PYTHONUTF8": "1", "PYTHONUNBUFFERED": "1", "PYTHONIOENCODING": "utf-8", "DJTAG_LISTEN": "1", "DJTAG_NICE": "10",
                              "DJTAG_FFMPEG": str(R / "bin" / ("ffmpeg.exe" if WIN else "ffmpeg")), "TAG_PEOPLE_URL": "http://127.0.0.1:9"})
    out, most, everyone, t = [], 0, {}, time.time()
    hung = threading.Timer(limit, lambda: [q.kill() for q in [*psutil.Process(p.pid).children(recursive=True), p]])
    hung.start()
    done = 0
    for line in p.stdout:
        out.append(line)
        done += "→" in line
        here = psutil.Process(p.pid).children() if p.poll() is None else []
        everyone.update({c.pid: c for c in here})
        most = max(most, len(here))
        if halfway and done == 3:
            halfway(p, here)
            halfway, since = None, time.time()
            t = since
    p.wait()
    took = time.time() - t
    late = not hung.is_alive()
    hung.cancel()
    left = psutil.wait_procs(list(everyone.values()), timeout=15)[1]
    print(f"     {' '.join(args)}: exit {p.returncode}, {took:.0f} s{' after the third track' if done and halfway is None and args[-1] == '--halfway' else ''}, {most} processes, last line: {(''.join(out).strip().splitlines() or [''])[-1][:160]}", flush=True)
    check("nothing hangs or stays behind", not late and not left, str(left or ""))
    return p.returncode, "".join(out), most


def analysed(home):
    code, out, _ = run(home, "status")
    import sqlite3
    c = sqlite3.connect(home / "djtagger.db")
    return c.execute("SELECT count(*) FROM predictions WHERE status='ok'").fetchone()[0]


songs_in = HOME / "music"
songs_in.mkdir(parents=True, exist_ok=True)
music(songs_in)
songs = sorted(songs_in.iterdir())
print("processors", os.cpu_count(), "memory", psutil.virtual_memory().total >> 30, "GB", R)
N = ["--workers", str(AT_ONCE)]

a = HOME / "whole"
library(a, songs)
check("import", run(a, "scan", "lib.xml")[0] == 0)
code, out, most = run(a, "analyze", "--all", *N)
check("analyse all, several at once", code == 0 and analysed(a) == TRACKS and most >= AT_ONCE, f"{analysed(a)} of {TRACKS}, {most} processes")
if code:
    print(out[-3000:])
for args in (["keys", "listen"], ["phrases", "find"], ["quality", "check"], ["duplicates", "find"]):
    code, out, most = run(a, *args, *N)
    check(" ".join(args), code == 0 and "error" not in out.lower().replace("0 error", ""), "" if code == 0 else out[-1500:])

b = HOME / "stopped"
library(b, songs)
run(b, "scan", "lib.xml")
code, out, _ = run(b, "analyze", "--all", *N, halfway=lambda p, c: (p.stdin.write("stop\n"), p.stdin.close()))
n = analysed(b)
check("stopped halfway, what was done is kept", 3 <= n < TRACKS, f"{n} of {TRACKS}, exit {code}")
code, out, _ = run(b, "analyze", "--all", *N)
check("and carried on", code == 0 and analysed(b) == TRACKS, f"{analysed(b)} of {TRACKS}")

c = HOME / "crashed"
library(c, songs)
run(c, "scan", "lib.xml")
code, out, _ = run(c, "analyze", "--all", *N, halfway=lambda p, c: max(c, key=lambda x: x.create_time()).kill())
n = analysed(c)
check("a crash ends it with a plain message", code not in (0, None) and "Traceback" not in out and "stopped" in out, out.strip().splitlines()[-1][:200])
check("what was done is kept", 3 <= n < TRACKS, f"{n} of {TRACKS}")
code, out, _ = run(c, "analyze", "--all", *N)
check("and carried on after a crash", code == 0 and analysed(c) == TRACKS, f"{analysed(c)} of {TRACKS}")

print("Wrong:" if wrong else "All fine", *wrong)
sys.exit(bool(wrong))

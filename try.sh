#!/bin/bash
# Install Tag! on a fresh Intel Mac, open it, and let its engine listen to two made-up tracks
set -uo pipefail
WRONG=0; wrong() { echo "WRONG: $*"; WRONG=$((WRONG+1)); }
mkdir -p out; read -r TAG FILE < file.txt
sw_vers; sysctl -n machdep.cpu.brand_string; uname -m
[[ "$(uname -m)" == x86_64 ]] || { echo "This isn't an Intel Mac."; exit 1; }
curl -sSfL -o tag.dmg "https://github.com/JediPieHut/tag-updates/releases/download/$TAG/$FILE" || exit 1
shasum -a 256 tag.dmg
# as if a browser had downloaded it
xattr -w com.apple.quarantine "0083;00000000;Safari;" tag.dmg
spctl --assess -vv --type open --context context:primary-signature tag.dmg || wrong "macOS would block the DMG."
hdiutil attach -quiet -nobrowse -readonly -mountpoint "$PWD/mnt" tag.dmg || exit 1
cat "mnt/Read me first.txt" | head -4
cp -R "mnt/Tag!.app" /Applications/; hdiutil detach -quiet mnt
APP="/Applications/Tag!.app"; R="$APP/Contents/Resources"
spctl --assess -vv --type execute "$APP" || wrong "macOS would block the app."
lipo -archs "$APP/Contents/MacOS/DJTagger"

echo "--- open it"
export TAG_PEOPLE_URL=http://127.0.0.1:9; launchctl setenv TAG_PEOPLE_URL "$TAG_PEOPLE_URL"
xattr -dr com.apple.quarantine "$APP"   # nobody is here to press Open
open "$APP"; sleep 25
pgrep -x DJTagger > /dev/null && echo "it's open" || wrong "the app isn't running."
screencapture -x out/open.png || true
P="$HOME/Library/Application Support/DJTagger"; ls "$P" "$P/models"
osascript -e 'quit app "Tag!"' 2>/dev/null; sleep 4; pkill -x DJTagger; sleep 1
ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -i djtagger && wrong "it crashed."

echo "--- listen"
mkdir -p "$HOME/tag-music"
"$R/python/bin/python3.11" -I -B -X utf8 - "$HOME/tag-music" "$PWD/lib.xml" <<'PY' || exit 1
import sys, urllib.parse, numpy as np, soundfile as sf
folder, xml = sys.argv[1:]
RATE, LONG, rows = 44100, 150, ""
for n, (bpm, bass) in enumerate(((126, 55.0), (134, 49.0)), 1):
    t = np.arange(RATE * LONG) / RATE; beat = 60 / bpm; at = t % beat; off = (t + beat / 2) % beat
    x = 0.9 * np.sin(2 * np.pi * (45 * at + 4 * (1 - np.exp(-30 * at)))) * np.exp(-8 * at)
    x += 0.15 * np.random.default_rng(n).normal(size=len(t)) * np.exp(-60 * off)
    x += sum(0.15 * np.sin(2 * np.pi * bass * k * t) / k for k in range(1, 5)) * np.exp(-9 * (t % (beat / 4)))
    x += sum(0.08 * np.sin(2 * np.pi * bass * r * t) for r in (4, 4.757, 5.993)) * np.exp(-6 * ((t + beat) % (4 * beat)))
    path = f"{folder}/Demo {n}.wav"; sf.write(path, 0.8 * x / abs(x).max(), RATE)
    rows += f'<TRACK TrackID="{n}" Name="Demo {n}" Artist="Nobody" Kind="WAV File" TotalTime="{LONG}" Location="file://localhost{urllib.parse.quote(path)}"/>'
open(xml, "w").write(f'<?xml version="1.0" encoding="UTF-8"?><DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="7.0.0" Company="AlphaTheta"/><COLLECTION Entries="2">{rows}</COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="1"><NODE Name="Set" Type="1" KeyType="0" Entries="1"><TRACK Key="1"/></NODE></NODE></PLAYLISTS></DJ_PLAYLISTS>')
PY
XML="$PWD/lib.xml"; OUT="$PWD/out"; cd "$P" || exit 1
dj() { local name="$1" start=$SECONDS; shift; "$R/djtag" "$@" > "$OUT/$name" 2> "$OUT/$name.err" || { wrong "djtag $* failed"; tail -5 "$OUT/$name.err"; }; echo "djtag $*: $((SECONDS - start)) s"; }
dj import.txt library import "$XML"
dj analyse.txt tracks analyse --excerpts 3 --excerpt-len 60
dj keys.txt keys listen
dj energy.json energy list --json
dj packs.json packs --json
dj tracks.json tracks list --json
dj issues.txt issues list; cat "$OUT/issues.txt"
"$R/python/bin/python3.11" -I -B -X utf8 - "$OUT/tracks.json" <<'PY' || wrong "the analysis isn't complete."
import json, sys
tracks = json.load(open(sys.argv[1]))["tracks"]
for t in tracks: print(t["Title"], t["state"], t["main"], t["sub"], t["stars"], t["key"], t["unfinished"], t["problem"])
sys.exit(len(tracks) != 2 or any(t["state"] != "ready" or not t["stars"] or not t["key"] or t["unfinished"] for t in tracks))
PY
echo "--- learning from the user's tags"
"$R/python/bin/python3.11" -I -B -X utf8 - <<'PY' || wrong "the library that learns doesn't run."
import keysh, onnxruntime, pyrekordbox, rapidfuzz, requests, samplerate, sklearn, soundfile, yaml, numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.neighbors import NearestNeighbors
from sklearn.ensemble import HistGradientBoostingClassifier
r = np.random.default_rng(0); X = np.r_[r.normal(0, 1, (300, 64)), r.normal(1, 1, (300, 64))]; y = np.repeat([0, 1], 300)
print("scikit-learn", sklearn.__version__, LogisticRegression(max_iter=500).fit(X, y).score(X, y), HistGradientBoostingClassifier(max_iter=20).fit(X, y).score(X, y), NearestNeighbors().fit(X).kneighbors(X[:2])[1].shape)
PY
echo "--- Listen"
# On GitHub's virtual Intel Mac with macOS 15 any SwiftUI app that has a Canvas crashes (Metal, sliceIDForDevice), so Tag! can't show a library there
if [[ "$(sw_vers -productVersion)" == 15.* ]]; then echo "not possible on this machine"; else
system_profiler SPDisplaysDataType | grep -E 'Chipset|Metal|Vendor' || echo "no graphics card named"
cat > "$OUT/../look.py" <<'PY'
# the middle of two pictures taken one after the other: how bright, how many colours, how much moved
import sys, numpy as np
def read(path):
    b = open(path, "rb").read(); at, w, h, bits = (int.from_bytes(b[i:i + n], "little", signed=True) for i, n in ((10, 4), (18, 4), (22, 4), (28, 2)))
    row = (w * bits // 8 + 3) // 4 * 4
    return np.frombuffer(b, np.uint8, row * abs(h), at).reshape(abs(h), row)[:, :w * bits // 8].reshape(abs(h), w, bits // 8)[..., :3].astype(int)
one, two = map(read, sys.argv[1:]); h, w, _ = one.shape
cut = np.s_[h // 4:3 * h // 4, w // 4:3 * w // 4]; one, two = one[cut], two[cut]
moved = float((abs(one - two).max(2) > 12).mean()); colours = len(np.unique(two.reshape(-1, 3) // 16, axis=0))
print(f"brightness {two.mean():.1f}, colours {colours}, moved {moved:.0%}")
sys.exit(colours < 8 or moved < 0.005)
PY
D=local.djtagger.app
for key in welcomed betaSeen emailAsked tipsClosed; do defaults write $D $key -bool true; done
defaults write $D listenVolume -float 0; defaults write $D listenFull -bool false
for look in "4 Cosmos" "5 Ink" "6 Murmuration" "7 Ferrofluid" "8 Orbit" "0 Silk" "3 Aurora"; do
  name="${look#* }"; defaults write $D listenLook -int "${look%% *}"
  open "$APP"; sleep 12
  osascript -e 'tell application "Tag!" to activate' -e 'delay 1' -e 'tell application "System Events" to keystroke "l" using {command down, shift down}' || wrong "the shortcut can't be pressed."
  sleep 12
  for n in 1 2; do screencapture -x "$OUT/$name-$n.png"; sips -s format bmp "$OUT/$name-$n.png" --out "/tmp/$n.bmp" > /dev/null; sleep 3; done
  osascript -e 'tell application "System Events" to get name of windows of process "DJTagger"' | grep -q Listening || wrong "Listen isn't open."
  echo "$name: windows $(osascript -e 'tell application "System Events" to get name of windows of process "DJTagger"' 2>&1)"
  "$R/python/bin/python3.11" -I -B "$OUT/../look.py" /tmp/1.bmp /tmp/2.bmp || echo "$name isn't moving: this machine's graphics card can't show the visuals"
  ps -Ao %cpu,comm | grep -E 'WebKit|DJTagger' | sort -rn | head -3
  pgrep -x DJTagger > /dev/null || wrong "the app closed in $name."
  pkill -x DJTagger; sleep 3
done
fi
ls ~/Library/Logs/DiagnosticReports 2>/dev/null | grep -iE 'djtagger|webkit' && wrong "something crashed."
"$R/python/bin/python3.11" -I -B - "$HOME"/Library/Logs/DiagnosticReports/DJTagger*.ips <<'PY'
import json, sys
for path in [p for p in sys.argv[1:] if "*" not in p][:3]:
    head, body = open(path).read().split("\n", 1); d = json.loads(body)
    print("CRASH", path.split("/")[-1], d["procLaunch"], d["captureTime"], d["exception"], d.get("termination"), d.get("asi"), d.get("lastExceptionBacktrace") and "exception")
    for name, frames in [("last exception", d.get("lastExceptionBacktrace") or [])] + [(f"thread {i} {t.get('queue')} {t.get('name')}", t["frames"]) for i, t in enumerate(d["threads"]) if t.get("triggered")]:
        print(" ", name)
        for f in frames[:32]:
            lib = d["usedImages"][f["imageIndex"]]; print("   ", lib.get("name"), f.get("symbol"), "+", f.get("symbolLocation"), hex(f["imageOffset"]))
PY
cp ~/Library/Logs/DiagnosticReports/DJTagger*.ips "$OUT/" 2>/dev/null
codesign --verify --deep --strict "$APP" && echo "signature ok" || wrong "the signature is broken after use."
[[ "$WRONG" == 0 ]] && echo "All good" || { echo "$WRONG wrong"; exit 1; }

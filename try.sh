#!/bin/bash
# For once: does a tiny app that draws with SwiftUI on the graphics card crash on this machine too? And does 1.4.0 with tracks in it?
set -uo pipefail
mkdir -p out; sw_vers -productVersion; system_profiler SPDisplaysDataType 2>/dev/null | grep -E 'Chipset|Metal'
cat > tiny.swift <<'S'
import SwiftUI
let way = CommandLine.arguments[1]
struct Tiny: View {
    var body: some View {
        switch way {
        case "text": Text("Hello").padding(50)
        case "group": Text("Hello").padding(50).drawingGroup()
        case "async": Canvas(rendersAsynchronously: true) { c, s in c.fill(Path(ellipseIn: CGRect(origin: .zero, size: s)), with: .color(.orange)) }.frame(width: 300, height: 200)
        default: Canvas { c, s in c.fill(Path(ellipseIn: CGRect(origin: .zero, size: s)), with: .color(.orange)) }.frame(width: 300, height: 200)
        }
    }
}
let app = NSApplication.shared
app.setActivationPolicy(.regular)
let window = NSWindow(contentRect: NSRect(x: 100, y: 100, width: 400, height: 300), styleMask: [.titled], backing: .buffered, defer: false)
window.contentView = NSHostingView(rootView: Tiny())
window.makeKeyAndOrderFront(nil); app.activate(ignoringOtherApps: true)
DispatchQueue.main.asyncAfter(deadline: .now() + 6) { print(way, "is fine"); exit(0) }
app.run()
S
mv tiny.swift main.swift; swiftc -parse-as-library main.swift -o tiny 2>/dev/null || swiftc main.swift -o tiny || exit 1
for way in text canvas async group; do ./tiny $way 2>&1 | tail -3; echo "$way: exit ${PIPESTATUS[0]}"; done
D=local.djtagger.app; export TAG_PEOPLE_URL=http://127.0.0.1:9; launchctl setenv TAG_PEOPLE_URL "$TAG_PEOPLE_URL"
for key in welcomed betaSeen emailAsked tipsClosed; do defaults write $D $key -bool true; done
P="$HOME/Library/Application Support/DJTagger"; mkdir -p "$HOME/tag-music"
for v in 1.4.0 1.5.0; do
  curl -sSfL -o tag.dmg "https://github.com/JediPieHut/tag-updates/releases/download/intel/Tag-$v-intel.dmg"; hdiutil attach -quiet -nobrowse -readonly -mountpoint "$PWD/mnt" tag.dmg
  rm -rf "/Applications/Tag!.app"; cp -R "mnt/Tag!.app" /Applications/; hdiutil detach -quiet mnt; R="/Applications/Tag!.app/Contents/Resources"
  if [[ ! -f lib.xml ]]; then
    open "/Applications/Tag!.app"; sleep 20; pgrep -x DJTagger > /dev/null && echo "$v, empty library: open" || echo "$v, empty library: closed"; pkill -x DJTagger; sleep 2
    "$R/python/bin/python3.11" -I -B -c "import sys, numpy as np, soundfile as sf; sf.write(sys.argv[1], 0.3*np.sin(np.arange(44100*60)/20), 44100)" "$HOME/tag-music/Demo 1.wav"
    echo '<?xml version="1.0" encoding="UTF-8"?><DJ_PLAYLISTS Version="1.0.0"><PRODUCT Name="rekordbox" Version="7.0.0" Company="AlphaTheta"/><COLLECTION Entries="1"><TRACK TrackID="1" Name="Demo 1" Artist="Nobody" Kind="WAV File" TotalTime="60" Location="file://localhost'"$HOME"'/tag-music/Demo%201.wav"/></COLLECTION><PLAYLISTS><NODE Type="0" Name="ROOT" Count="0"></NODE></PLAYLISTS></DJ_PLAYLISTS>' > lib.xml
    (X="$PWD/lib.xml"; cd "$P" && "$R/djtag" library import "$X")
  fi
  open "/Applications/Tag!.app"; sleep 20; pgrep -x DJTagger > /dev/null && echo "$v, one track: open" || echo "$v, one track: closed"; screencapture -x "out/$v.png"; pkill -x DJTagger; sleep 2
done
ls ~/Library/Logs/DiagnosticReports | grep -iE 'tiny|djtag'
for f in ~/Library/Logs/DiagnosticReports/tiny*.ips; do [[ -f "$f" ]] && grep -oE 'sliceIDForDevice[^"]*|load_library_archive' "$f" | sort -u; done

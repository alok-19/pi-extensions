#!/usr/bin/env bash
# Smoke test the extensions in a real Pi, in a Rex side pane you can watch.
#
#   npm run smoke              # all editor scenarios, no model calls
#   npm run smoke -- --agent   # also send one short prompt to the model
#
# Loads this working copy with `pi -ne -e <repo>`, so it tests what you are about to push,
# not the installed package. Needs Rex and Pi. Exits non-zero if any scenario fails.
set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd)
AGENT=0
[[ "${1:-}" == "--agent" ]] && AGENT=1
for tool in rex pi python3; do
	command -v "$tool" >/dev/null || { echo "smoke: needs $tool on PATH" >&2; exit 2; }
done

WORK=$(mktemp -d)
# notify reads this config, so a smoke run never pops banners or plays sounds.
echo '{ "enabled": false }' >"$WORK/pi-notify.json"
B=$(cd "$WORK" && rex run --split=right --focus=false --interactive -- env PI_NOTIFY_CONFIG="$WORK/pi-notify.json" pi -ne -e "$ROOT" | tail -1)
[[ "$B" == block:* ]] || { echo "smoke: could not open a Rex pane: $B" >&2; exit 2; }
trap 'rex block close "$B" >/dev/null 2>&1; rm -rf "$WORK"' EXIT

T=/var/folders/zz/T # fake temp paths: the scenarios only echo them
pass=0
fail=0

send() { rex send -b "$B" "$1"; sleep 0.25; }
paste() { rex send -b "$B" $'\e[200~'"$1"$'\e[201~'; sleep 0.6; }
key() { rex send -b "$B" "$1"; sleep 0.5; }
# Alt keys go through Rex's key encoder; raw ESC+letter is not read as Alt by Pi.
press() { rex send-key -b "$B" "$1"; sleep 0.5; }
enter() { rex send-key -b "$B" enter; sleep "${1:-2}"; }
clear_editor() { key $'\x05'; key $'\x15'; key $'\x15'; }
screen() { rex capture -b "$B" --trim; }
flat() { screen | tr '\n' ' ' | tr -s ' '; }
# The editor is the text between the last two horizontal rules. Chips use a no-break space; show it as a space.
editor() {
	screen | python3 -c '
import sys
lines = [l.rstrip("\n") for l in sys.stdin]
rules = [i for i, l in enumerate(lines) if l and set(l) == {"─"}]
print("\n".join(lines[rules[-2] + 1:rules[-1]]).replace(" ", " ") if len(rules) >= 2 else "")'
}
check() { # name, actual, expected
	if [[ "$2" == "$3" ]]; then echo "PASS  $1"; pass=$((pass + 1)); else echo "FAIL  $1: got [$2] want [$3]"; fail=$((fail + 1)); fi
}
contains() { # name, haystack, needle
	if [[ "$2" == *"$3"* ]]; then echo "PASS  $1"; pass=$((pass + 1)); else echo "FAIL  $1: missing [$3]"; fail=$((fail + 1)); fi
}

for _ in $(seq 60); do
	screen | grep -q "image-chips" && break
	sleep 0.5
done
screen | grep -q "image-chips" || { echo "smoke: Pi did not start with image-chips"; screen | tail -20; exit 1; }
# Pi lists a local folder as `image-chips, notify` and an installed package as
# `alok-19/pi-extensions:image-chips, alok-19/pi-extensions:notify`.
listed='image-chips, ([^ ]+:)?notify'
if [[ "$(flat)" =~ $listed ]]; then check "notify loads" yes yes; else check "notify loads" "not listed next to image-chips" "listed"; fi
sleep 1

# Editing
send 'look at '; paste "$T/rex-clipboard-ONE.png"
check "paste becomes a chip" "$(editor)" "look at [Image #1]"
key $'\x7f'; check "backspace deletes the whole chip" "$(editor)" "look at"
key $'\x1f'; check "undo brings it back" "$(editor)" "look at [Image #1]"
key $'\x17'; check "ctrl+w deletes the whole chip" "$(editor)" "look at"
key $'\x1f'
key $'\e[D'; send 'X'; check "left jumps over the chip" "$(editor)" "look at X[Image #1]"
key $'\e[3~'; check "delete removes the whole chip" "$(editor)" "look at X"
clear_editor
send 'a '; paste "$T/rex-clipboard-ONE.png"; send ' b'
press alt+b; press alt+b; send 'Y'; check "alt+b stops at the chip edge" "$(editor)" "a Y[Image #1] b"
press alt+d; check "alt+d deletes the whole chip" "$(editor)" "a Y b"
clear_editor
send 'topics:'; paste "$T/rex-clipboard-ONE.png"
check "paste right after a colon becomes a chip" "$(editor)" "topics:[Image #1]"
clear_editor

# Several chips
paste "$T/rex-clipboard-ONE.png"; paste "$T/pi-clipboard-TWO.png"
check "two pastes in a row are two chips" "$(editor)" "[Image #1] [Image #2]"
key $'\e[D'; key $'\e[3~'; check "delete between chips removes only the second" "$(editor)" "[Image #1]"
clear_editor
paste "$T/rex-clipboard-A.png"; paste "$T/rex-clipboard-B.png"
key $'\x7f'; key $'\x7f'; key $'\x7f'
paste "$T/rex-clipboard-C.png"; paste "$T/rex-clipboard-D.png"; paste "$T/rex-clipboard-E.png"
check "after deleting chips, new ones start at 1" "$(editor)" "[Image #1] [Image #2] [Image #3]"
key $'\x01'; key $'\e[3~'; check "deleting the first chip renumbers the rest" "$(editor)" " [Image #1] [Image #2]"
key $'\x1f'; check "undo restores the numbering" "$(editor)" "[Image #1] [Image #2] [Image #3]"
key $'\x05'; send ' '; key $'\x01'; send '!echo UNDO '; enter
contains "undo kept the right paths" "$(flat)" "UNDO $T/rex-clipboard-C.png $T/rex-clipboard-D.png $T/rex-clipboard-E.png"

# Sending
send '!echo BASH '; paste "$T/rex-clipboard-ONE.png"; send ' typed [Image #1]'
check "bash command shows a chip" "$(editor)" "!echo BASH [Image #1] typed [Image #1]"
enter
contains "bash gets the real path, typed [Image #1] stays" "$(flat)" "BASH $T/rex-clipboard-ONE.png typed [Image #1]"
send '!echo NEXT '; paste "$T/pi-clipboard-TWO.png"
check "the next message starts at [Image #1]" "$(editor)" "!echo NEXT [Image #1]"
enter
contains "the next message gets its own path" "$(flat)" "NEXT $T/pi-clipboard-TWO.png"
send '!echo THREE '; paste "$T/rex-clipboard-A.png"; paste "$T/rex-clipboard-B.png"; paste "$T/rex-clipboard-C.png"
check "three pastes show three chips" "$(editor)" "!echo THREE [Image #1] [Image #2] [Image #3]"
enter
contains "three pastes send three separate paths" "$(flat)" "THREE $T/rex-clipboard-A.png $T/rex-clipboard-B.png $T/rex-clipboard-C.png"

# History and kill ring
key $'\e[A'; check "history recall shows chips" "$(editor)" "!echo THREE [Image #1] [Image #2] [Image #3]"
key $'\x05'; send ' AGAIN'; enter
contains "recalled command sends real paths" "$(flat)" "$T/rex-clipboard-C.png AGAIN"
send '!echo YANK '; paste "$T/rex-clipboard-F.png"; key $'\x17'
paste "$T/rex-clipboard-G.png"; send ' '; key $'\x19'; key $'\x05'
check "ctrl+w then ctrl+y gives the chip back" "$(editor)" "!echo YANK [Image #1] [Image #2]"
enter
contains "the yanked chip keeps its own path" "$(flat)" "YANK $T/rex-clipboard-G.png $T/rex-clipboard-F.png"

# Commands
send '/name smoke '; paste "$T/rex-clipboard-ONE.png"; enter
contains "/name gets the real path" "$(screen)" "smoke $T/rex-clipboard-ONE.png"
# The first enter takes the autocomplete pick, the second runs the command.
send '/notify status'; enter 0.3; enter 1
contains "/notify reads its config" "$(flat)" "notify: off · $(basename "$WORK") · config"

if ((AGENT)); then
	send 'Reply with only the exact file path from this message, no other words: '; paste "$T/rex-clipboard-AGENT.png"
	enter 30
	reply=$(screen | python3 -c 'import sys; t = sys.stdin.read(); print(t[t.rfind("no other words"):])')
	contains "transcript shows the chip, not the path" "$reply" "no other words: [Image #1]"
	contains "the agent got the real path" "$reply" "rex-clipboard-AGENT.png"
fi

echo "---- $pass passed, $fail failed"
((fail == 0))

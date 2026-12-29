#!/bin/sh
# The emulators, and beside them the clock that sends what is due. Both stop together.
node server/clock.js & clock=$!
trap 'kill $clock 2>/dev/null' EXIT INT TERM
sh firebase.sh emulators:start --import=data/emulator --export-on-exit=data/emulator

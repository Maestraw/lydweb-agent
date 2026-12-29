#!/bin/sh
# Runs the Firebase tools against a made-up project on this computer, so the real one is never touched.
# The emulators need Java 21 or later; Android Studio's copy works.
[ -d "$HOME/android-studio/jbr" ] && export JAVA_HOME="$HOME/android-studio/jbr" PATH="$HOME/android-studio/jbr/bin:$PATH"
cmd=$1; shift
exec firebase "$cmd" --project demo-lydweb-agent "$@"

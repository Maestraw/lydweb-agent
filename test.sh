#!/bin/sh
# Runs the tests against emulators that are already running: sh test.sh [files]
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8115 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9130 GCLOUD_PROJECT=demo-lydweb-agent TEST_DATABASE=demo-test-$$ # an empty database of its own, away from what npm start holds
exec node --test --test-force-exit --test-timeout=50000 ${@:-server/*.test.js connector/*.test.js}

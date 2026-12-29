#!/bin/bash
# What the always-on machine does each time it starts: gets its key and the program from Google, and runs it.
# A new version: build the image, then restart the machine (see README).
M=http://metadata.google.internal/computeMetadata/v1
get() { curl -sf --retry 10 --retry-connrefused --retry-delay 3 -H 'Metadata-Flavor: Google' "$M/$1"; }
P=$(get project/project-id); IMAGE=$(get instance/attributes/image)
TOKEN=$(get instance/service-accounts/default/token | sed -E 's/.*"access_token":"([^"]+)".*/\1/')
KEY=$(curl -sf --retry 10 --retry-delay 3 -H "Authorization: Bearer $TOKEN" "https://secretmanager.googleapis.com/v1/projects/$P/secrets/AGENT_SESSION_KEY/versions/latest:access" | tr -d '\n ' | sed -E 's/.*"data":"([^"]+)".*/\1/' | base64 -d)
[ ${#KEY} -eq 64 ] || { echo "no session key"; exit 1; }
export HOME=/var/lib/lydweb; mkdir -p $HOME
( umask 077; printf 'GOOGLE_CLOUD_PROJECT=%s\nSESSION_KEY=%s\nMOST_LINKS=30\n' "$P" "$KEY" > /run/connector.env )
docker-credential-gcr configure-docker --registries=us-central1-docker.pkg.dev
for i in 1 2 3 4 5; do docker pull "$IMAGE" && break; sleep 10; done
# Two programs: the live one, and one for the test server, which may never take the memory of the live one.
start() { docker stop -t 20 "$1" 2>/dev/null; docker rm -f "$1" 2>/dev/null; docker run -d --name "$1" --restart always --log-opt max-size=5m --log-opt max-file=2 --env-file /run/connector.env "${@:2}" "$IMAGE"; }
start connector --memory 500m
start connector-test --memory 220m --env DATABASE=lydweb-test --env MOST_LINKS=5
docker image prune -af

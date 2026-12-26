#!/usr/bin/env bash
# Compila la app de la tablet y la deja en downloads/ para que el servidor la sirva en /app.
# Requiere: Node 24, JDK 21, Android SDK (ANDROID_HOME) y el keystore de firma (fuera del repo).
set -euo pipefail
cd "$(dirname "$0")/../tablet"
npm ci --include=dev
npx vite build
npx cap sync android
(cd android && ./gradlew assembleRelease --no-daemon -q)
APK=android/app/build/outputs/apk/release/app-release.apk
CODE=$(grep -m1 versionCode android/app/build.gradle | awk '{print $2}')
NAME=$(grep -m1 versionName android/app/build.gradle | awk -F'"' '{print $2}')
cp "$APK" ../downloads/adaggio-tablet.apk
printf '{\n  "versionCode": %s,\n  "versionName": "%s",\n  "published": "%s"\n}\n' "$CODE" "$NAME" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > ../downloads/version.json
echo "APK $NAME ($CODE) listo en downloads/"

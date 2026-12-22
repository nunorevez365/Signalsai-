#!/usr/bin/env bash
set -euo pipefail

echo "1/4 A instalar dependências e Capacitor Android..."
npm install
npm install @capacitor/core @capacitor/cli @capacitor/android

echo "2/4 A compilar bundle web SignalsAI..."
npm run build

echo "3/4 A preparar projeto Android nativo..."
if [ ! -d "android" ]; then
  npx cap add android
fi

cp public/pwa-512x512.png android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png || true
cp public/pwa-512x512.png android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png || true
npx cap sync android

echo "4/4 A compilar APK nativo..."
cd android
chmod +x gradlew
./gradlew assembleDebug

echo "APK gerado com sucesso em: android/app/build/outputs/apk/debug/app-debug.apk"

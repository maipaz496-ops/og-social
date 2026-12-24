#!/bin/bash
# Arma OG.ipa sin firmar (SideInstaller / AltStore la firman al instalarla). Necesita una Mac con Xcode.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/Payload/OG.app
APP=build/Payload/OG.app
xcrun --sdk iphoneos swiftc -swift-version 5 -parse-as-library -O -target arm64-apple-ios15.0 \
  -sdk "$(xcrun --sdk iphoneos --show-sdk-path)" App.swift -o "$APP/OG"
cp Info.plist "$APP/Info.plist"
plutil -convert binary1 "$APP/Info.plist"
printf 'APPL????' > "$APP/PkgInfo"
cp icons/*.png "$APP/"
cp -R www "$APP/www"
file "$APP/OG" | grep -q arm64
(cd build && zip -qry OG.ipa Payload)
unzip -l build/OG.ipa | grep -q "Payload/OG.app/www/index.html"
ls -la build/OG.ipa

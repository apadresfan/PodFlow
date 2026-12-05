#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
if [[ "$(uname -s)" != Darwin ]]; then echo "This script needs a Mac."; exit 1; fi
if ! command -v node >/dev/null || ! command -v npm >/dev/null; then echo "Install Node.js 22 or newer from https://nodejs.org/"; exit 1; fi
if [[ "$(node -p 'Number(process.versions.node.split(".")[0])')" -lt 22 ]]; then echo "Node.js 22 or newer is required."; exit 1; fi
XCODE="$(xcodebuild -version 2>/dev/null)" || { echo "Install and open full Xcode, accept its license, and select it in Xcode Settings > Locations."; exit 1; }
MAJOR="$(printf '%s\n' "$XCODE" | awk '/^Xcode / {split($2,v,"."); print v[1]}')"
if [[ -z "$MAJOR" || "$MAJOR" -lt 26 ]]; then echo "Capacitor 8 requires Xcode 26 or newer."; exit 1; fi
npm install
npm run build
if [[ ! -d ios ]]; then npx cap add ios; fi
npx cap sync ios
# Install local plugin source into the generated Xcode project.
cp PodFlowAudioPlugin.swift PodFlowBridgeViewController.swift ios/App/App/
ruby - <<'RUBY'
p='ios/App/App.xcodeproj/project.pbxproj'
s=File.read(p)
# Older Capacitor projects use explicit PBX source references; newer synchronized
# groups automatically include Swift files.
unless s.include?('PBXFileSystemSynchronizedRootGroup') || s.include?('PodFlowAudioPlugin.swift')
  files=[['PodFlowAudioPlugin.swift','F10A00000000000000000001','F10A00000000000000000002'],['PodFlowBridgeViewController.swift','F10A00000000000000000003','F10A00000000000000000004']]
  files.each do |name,ref,build|
    s.sub!('/* End PBXFileReference section */', "#{ref} /* #{name} */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = #{name}; sourceTree = \"<group>\"; };\n/* End PBXFileReference section */") or abort 'Missing file references'
    s.sub!('/* End PBXBuildFile section */', "#{build} /* #{name} in Sources */ = {isa = PBXBuildFile; fileRef = #{ref} /* #{name} */; };\n/* End PBXBuildFile section */") or abort 'Missing build references'
    s.sub!(/(\w+ \/\* AppDelegate.swift \*\/[^\n]*,\n)/, "\\1\t\t\t\t#{ref} /* #{name} */,\n") or abort 'Missing App source group'
    s.sub!(/(\w+ \/\* AppDelegate.swift in Sources \*\/[^\n]*,\n)/, "\\1\t\t\t\t#{build} /* #{name} in Sources */,\n") or abort 'Missing Sources phase'
  end
  File.write(p,s)
end
story='ios/App/App/Base.lproj/Main.storyboard'
s=File.read(story)
unless s.include?('PodFlowBridgeViewController')
  s.sub!(/customClass="CAPBridgeViewController"[^>]*?(?=\/?>)/,'customClass="PodFlowBridgeViewController" customModule="App" customModuleProvider="target"') or abort 'Could not locate Capacitor bridge in Main.storyboard'
  File.write(story,s)
end
RUBY
PLIST="ios/App/App/Info.plist"
/usr/libexec/PlistBuddy -c "Add :UIBackgroundModes array" "$PLIST" 2>/dev/null || true
if ! /usr/libexec/PlistBuddy -c "Print :UIBackgroundModes" "$PLIST" | grep -q 'audio'; then
  /usr/libexec/PlistBuddy -c "Add :UIBackgroundModes:0 string audio" "$PLIST"
fi
/usr/libexec/PlistBuddy -c "Set :NSLocationWhenInUseUsageDescription PodFlow uses speed while open and charging to activate driving mode." "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :NSLocationWhenInUseUsageDescription string PodFlow uses speed while open and charging to activate driving mode." "$PLIST"
/usr/libexec/PlistBuddy -c "Set :NSLocationAlwaysAndWhenInUseUsageDescription PodFlow requests location only while the app is in use for driving mode." "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :NSLocationAlwaysAndWhenInUseUsageDescription string PodFlow requests location only while the app is in use for driving mode." "$PLIST"
/usr/libexec/PlistBuddy -c "Set :NSSpeechRecognitionUsageDescription PodFlow transcribes downloaded episodes on this device to find commercials, show who is mentioned, and build transcripts. Audio never leaves your iPhone." "$PLIST" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :NSSpeechRecognitionUsageDescription string PodFlow transcribes downloaded episodes on this device to find commercials, show who is mentioned, and build transcripts. Audio never leaves your iPhone." "$PLIST"
ICON_DIR="ios/App/App/Assets.xcassets/AppIcon.appiconset"
if [[ -d "$ICON_DIR" ]]; then
  # Remove obsolete generated icon images before writing the universal icon.
  find "$ICON_DIR" -maxdepth 1 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.jpeg' \) -delete
  sips -s format png -z 1024 1024 ../podflow-icon-512.png --out "$ICON_DIR/AppIcon-1024.png" >/dev/null
  node --input-type=module -e 'import fs from "node:fs";fs.writeFileSync(process.argv[1],JSON.stringify({images:[{filename:"AppIcon-1024.png",idiom:"universal",platform:"ios",size:"1024x1024"}],info:{author:"xcode",version:1}},null,2))' "$ICON_DIR/Contents.json"
fi
npx cap open ios
echo "In Xcode select your personal Team and iPhone, then click Run."

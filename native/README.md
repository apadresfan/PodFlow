# PodFlow 3.0 — personal iPhone build

This folder packages the existing website locally with Capacitor 8. The public website is unchanged. It is a starter build, not a signed IPA.

## Requirements
- A Mac supporting Xcode 26 or later (full Xcode, not just command-line tools).
- Node.js 22 or later.
- An Apple Account; free personal signing is sufficient for testing on your own iPhone.

## First build
In Terminal at the repository root:
```sh
bash native/build-ios.command
```
This prepares bundled files, installs dependencies, generates the iOS project, applies the existing icon and opens Xcode. The generated project and npm lockfile remain on your Mac.

## Install
1. Connect and unlock your iPhone. Trust the Mac if prompted.
2. In Xcode Settings > Accounts add your Apple Account.
3. Select App target > Signing & Capabilities, enable Automatically manage signing, select your Personal Team. If the bundle identifier conflicts, change it to a unique value and preserve it for future builds.
4. Select your iPhone in the device selector. Enable Developer Mode on the iPhone if prompted (Settings > Privacy & Security > Developer Mode, then restart and confirm).
5. Press Run. Follow any signing or trust prompts.
6. Free personal provisioning generally expires after seven days. Rebuild/run using the same bundle identifier and team; do not uninstall to avoid losing local data.

## Updates
Run git pull from the repository root, then bash native/build-ios.command again. Keep the same generated project, bundle identifier and signing team.

## Data and limitations
Export a backup from the website Settings, save to Files, and import it in the installed app. Backups contain library and listening data, not downloaded audio or IndexedDB transcripts; redownload and regenerate as needed. Private RSS URLs can be sensitive.
The web interface and assets are bundled, so startup does not need a server. Browser-style audio, IndexedDB, CORS, AI models and media controls still require device testing in WKWebView. Native background playback, CarPlay, native filesystem downloads and iCloud are not implemented. Do not assume the web version's service worker works in the native container. The dashboard treats the bundled shell as available but audio must be downloaded separately. No signing or physical-device tests have been completed here.

## Double-clickable Mac updater
Run `bash native/install-updater.command` once from the repository root. This creates `~/Applications/PodFlow Updater.app`. Double-click it to open Terminal, pull main with fast-forward only, rebuild/sync Capacitor, and open Xcode. Then select your iPhone and press Run. It refuses to overwrite tracked local changes. macOS may ask permission to control Terminal. If the repository moves, rerun the installer from its new location. The updater does not uninstall your iPhone app or change signing settings.

## Automatic driving mode (3.3)
Enable in Settings while parked and grant While Using location access. Requires the app open, charging detected by iOS, and two valid GPS readings over 2 mph. Stops immediately on loss of charging (next 3-second poll), or after 90 seconds without valid movement; stays on through short stops. Manual exit suppresses auto reentry until stationary/unplugged. Manual driving mode also keeps the screen awake while foregrounded. No background location, location storage or transmission. Charging includes wireless power; iOS does not reliably distinguish cable from wireless with this API. This cannot launch the app or unlock an already locked device. GPS and wake behavior need real iPhone testing. Use controls only when safe/parked.

## Apple speech recognition for ad detection
The iPhone build transcribes episodes with Apple's on-device speech recognizer (`PodFlowSpeechPlugin.swift`) instead of the Whisper-tiny model that the website uses. The same ad-detection rules then run on the better transcript. Audio never leaves the phone: recognition is forced on-device.

- **Permission:** the first time ads are analyzed iOS asks for Speech Recognition access. If you decline, enable it in Settings > PodFlow.
- **Fallback:** if the iPhone cannot recognize English on-device, or Apple recognition keeps failing, the build uses Whisper as before and remembers that for the episode. The transcript shows which engine made it.
- **Old transcripts:** episodes transcribed earlier with Whisper are transcribed again the next time ad skipping analyzes them.
- **How it works:** the audio is processed in 45-second windows that overlap by 3 seconds, starting at the playhead, so skipping can begin before the whole episode is done.
- **Not tested here:** the Swift code could not be compiled in the environment where it was written, so the first build in Xcode may report errors to fix. Run `node --test tests/*.cjs` for the JavaScript checks.

# Local Android builds

Development and preview APKs are built on the PC. EAS Build is kept for release builds (store and GAMMA), which need the EAS signing key.

## One-time setup (Windows)

- **Java 17:** `winget install EclipseAdoptium.Temurin.17.JDK`. React Native's build asks for 17. If it is installed somewhere other than `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot`, set `JAVA_HOME_17` to its folder.
- **Windows long paths** must be on (`LongPathsEnabled` = 1 under `HKLM\SYSTEM\CurrentControlSet\Control\FileSystem`); the worktree folders are deep.
- **Android SDK** in `%LOCALAPPDATA%\Android\Sdk` (Android Studio installs it). With the SDK manager, add `platforms;android-37.0`, `build-tools;37.0.0`, `ndk;27.1.12297006` and `cmake;3.31.6`. The versions come from `node_modules/react-native/gradle/libs.versions.toml`, except CMake: the script uses 3.31.6 (`cmake.dir`) because the default 3.22.1 fails on long paths. Check them after a React Native upgrade.

## Building

In `mobile/`:

| Command | Builds | API and update channel |
| --- | --- | --- |
| `npm run build:dev` | Development client (loads JavaScript from Metro) | The `development` profile in `eas.json` |
| `npm run build:preview` | Test APK with the JavaScript built in; gets over-the-air updates from the `preview` channel | The `preview` profile in `eas.json` |

The APK is copied to `mobile/builds/`, which git ignores. The first build takes 15–25 minutes, because Gradle downloads its libraries; later builds take a few minutes.

The script runs `expo prebuild` (without `--clean`) and Gradle. The API addresses come from the matching `eas.json` profile, so the two kinds of build stay in step.

## Signing

Local APKs are signed with React Native's debug key. It is the same public key on every PC, so these APKs are for testing only.

- **Installing:** Android refuses to install one over an EAS-built app (a different key). Uninstall the app first. Its stored data, including the sign-in, goes with it.
- **The EAS key** is never downloaded; release builds stay on EAS.
- **App Links:** in local builds, website links (password reset, invitations) open in the browser, not the app. `web/public/.well-known/assetlinks.json` lists only the EAS key. Don't add the debug key there: it is public and the file is also served by production, so any APK signed with it could take over those links.

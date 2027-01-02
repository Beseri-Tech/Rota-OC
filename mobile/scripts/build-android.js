// Local Android builds on Windows: `npm run build:dev` (development client) or `npm run build:preview` (test APK).
// PC emulators (MuMu etc.) need x86_64: `npm run build:preview -- x86_64`. Without it the app closes at launch there.
// Release builds stay on EAS. Local APKs are signed with React Native's debug key, not the EAS key, so they
// cannot install over an EAS-built app (uninstall it first). See docs/mobile-local-builds.md.
const { execSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const [profile, arch] = process.argv.slice(2)
if (!['dev', 'preview'].includes(profile)) throw new Error('usage: node scripts/build-android.js dev|preview [x86_64]')
if (arch && !['arm64-v8a', 'x86_64'].includes(arch)) throw new Error('architecture: arm64-v8a or x86_64')

const root = path.join(__dirname, '..')
const eas = require(path.join(root, 'eas.json')).build[profile === 'dev' ? 'development' : 'preview']
const local = process.env.LOCALAPPDATA ?? ''
const env = {
  ...process.env,
  ...eas.env,                     // EXPO_PUBLIC_API_URL, EXPO_PUBLIC_WEB_URL, architectures: same as the EAS profile
  ...(arch && { ORG_GRADLE_PROJECT_reactNativeArchitectures: arch }),
  APP_CHANNEL: eas.channel,       // app.config.js sets the update channel EAS would set
  JAVA_HOME: process.env.JAVA_HOME_17 ?? 'C:\\Program Files\\Eclipse Adoptium\\jdk-17.0.21.10002-hotspot',
  ANDROID_HOME: process.env.ANDROID_HOME || path.join(local, 'Android', 'Sdk'),
  NODE_ENV: profile === 'dev' ? 'development' : 'production',
}
const run = (cmd, cwd = root) => execSync(cmd, { cwd, env, stdio: 'inherit' })

// prebuild rewrites package.json's android/ios scripts: put the file back as it was.
const pkgFile = path.join(root, 'package.json')
const pkg = fs.readFileSync(pkgFile)
try { run('npx expo prebuild --platform android --no-install') } finally { fs.writeFileSync(pkgFile, pkg) }
// CMake 3.31's ninja handles Windows long paths (on in this PC's registry: LongPathsEnabled); the default 3.22.1's
// ninja fails on this repo's deep worktree folders with "build.ninja still dirty after 100 tries".
const sdk = env.ANDROID_HOME
const cmake = path.join(sdk, 'cmake', '3.31.6')
if (!fs.existsSync(cmake)) throw new Error(`CMake 3.31.6 is missing: install it with the SDK manager ("cmake;3.31.6")`)
const slash = p => p.replace(/\\/g, '/')
fs.writeFileSync(path.join(root, 'android', 'local.properties'), `sdk.dir=${slash(sdk)}\ncmake.dir=${slash(cmake)}\n`)
const variant = profile === 'dev' ? 'Debug' : 'Release'
run(`"${path.join(root, 'android', 'gradlew.bat')}" assemble${variant}`, path.join(root, 'android'))

const apk = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', variant.toLowerCase(), `app-${variant.toLowerCase()}.apk`)
const out = path.join(root, 'builds')
fs.mkdirSync(out, { recursive: true })
const dest = path.join(out, `rota-oc-${profile}-${arch ? `${arch}-` : ''}${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '')}.apk`)
fs.copyFileSync(apk, dest)
console.log(`\nAPK: ${dest}`)

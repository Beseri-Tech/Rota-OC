// Adds the shared agency details (/agency.json, also used by the website) to app.json's config.
// APP_CHANNEL (set by scripts/build-android.js) gives a local build the update channel EAS builds get from eas.json.
module.exports = ({ config }) => ({
  ...config,
  extra: { ...config.extra, agency: require('../agency.json') },
  ...(process.env.APP_CHANNEL && {
    updates: { ...config.updates, requestHeaders: { ...config.updates?.requestHeaders, 'expo-channel-name': process.env.APP_CHANNEL } },
  }),
})

// Adds the shared agency details (/agency.json, also used by the website) to app.json's config.
module.exports = ({ config }) => ({ ...config, extra: { ...config.extra, agency: require('../agency.json') } })

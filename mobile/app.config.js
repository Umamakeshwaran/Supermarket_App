// Extends app.json at build time.
// - ALLOW_CLEARTEXT=true (eas.json "lan" profile only): lets a test APK call a plain-HTTP API on your Wi-Fi.
//   Never set it for store builds.
// - GOOGLE_SERVICES_JSON: path to Firebase's google-services.json (needed for Android push notifications).
//   On EAS, store it as a "file" environment variable:  eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json
//   Locally, you can simply place google-services.json in this folder (it is git-ignored).
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const localFile = path.join(__dirname, 'google-services.json');
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(localFile) ? './google-services.json' : undefined);
  const plugins = [...(config.plugins || [])];
  if (process.env.ALLOW_CLEARTEXT === 'true') {
    plugins.push(['expo-build-properties', { android: { usesCleartextTraffic: true } }]);
  }
  return {
    ...config,
    plugins,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};

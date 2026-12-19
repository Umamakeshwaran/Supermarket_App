// Extends app.json at build time.
// - GOOGLE_SERVICES_JSON: path to Firebase's google-services.json (needed for Android push notifications).
//   On EAS, store it as a "file" environment variable:  eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json
//   Locally, you can simply place google-services.json in this folder (it is git-ignored).
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const localFile = path.join(__dirname, 'google-services.json');
  const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || (fs.existsSync(localFile) ? './google-services.json' : undefined);
  return {
    ...config,
    android: {
      ...config.android,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
};

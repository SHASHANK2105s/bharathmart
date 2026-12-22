const appJson = require('./app.json');

module.exports = ({ config }) => {
  const baseExpo = (appJson && appJson.expo) || config || {};
  const envProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
  return {
    ...baseExpo,
    extra: {
      ...(baseExpo.extra || {}),
      eas: {
        ...((baseExpo.extra && baseExpo.extra.eas) || {}),
        projectId:
          envProjectId && envProjectId.trim().length > 0
            ? envProjectId.trim()
            : (baseExpo.extra && baseExpo.extra.eas && baseExpo.extra.eas.projectId) ||
              'REPLACE_WITH_EAS_PROJECT_ID',
      },
      apiUrl: process.env.EXPO_PUBLIC_API_URL || 'https://bharathmart.up.railway.app',
    },
  };
};

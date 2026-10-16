import type { ConfigContext, ExpoConfig } from "expo/config";

/** Local development identifiers; use Choof CV's actual identifiers for signed delivery builds. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "CHOOF CV",
  slug: "choof-cv",
  ...(process.env.CHOOFCV_WEB_BASE_PATH
    ? { experiments: { ...config.experiments, baseUrl: process.env.CHOOFCV_WEB_BASE_PATH } }
    : {}),
  android: {
    ...config.android,
    package: process.env.CHOOFCV_ANDROID_PACKAGE ?? "ma.choofcv.development",
    ...(process.env.CHOOFCV_GOOGLE_SERVICES_FILE
      ? { googleServicesFile: process.env.CHOOFCV_GOOGLE_SERVICES_FILE }
      : {}),
  },
  ios: {
    ...config.ios,
    bundleIdentifier: process.env.CHOOFCV_IOS_BUNDLE_ID ?? "ma.choofcv.development",
  },
});

import { Platform } from "react-native";
/** A separate build of the shared application, enabled only by the recruiter web commands. */
export const RECRUITER_WEB =
  Platform.OS === "web" && process.env.EXPO_PUBLIC_RECRUITER_WEB === "true";

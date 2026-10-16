import { apiClient } from "../api/index.ts";
import { createProfileApi } from "./profileApi.ts";

export * from "./completion.ts";
export { describeProfileError, type ProfileErrorView } from "./errors.ts";
export {
  EMPTY_FORM,
  formFromProfile,
  toProfileInput,
  validateProfileForm,
  type FieldErrors,
  type ProfileErrorKey,
  type ProfileField,
  type ProfileForm,
} from "./form.ts";
export * from "./types.ts";

/** Profil candidat de l'application (client du Lot 1, même adresse `EXPO_PUBLIC_API_URL`). */
export const profileApi = createProfileApi(apiClient);

import { useTranslation } from "react-i18next";
import { AppText } from "../../components/index.ts";
import type { AuthErrorView } from "../../services/auth/index.ts";

/** Message d'erreur général d'un formulaire d'authentification (annoncé aux lecteurs d'écran). */
export function FormError({ error }: { error: AuthErrorView | null }) {
  const { t } = useTranslation();
  if (error === null) {
    return null;
  }
  return (
    <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
      {t(error.key, error.params)}
    </AppText>
  );
}

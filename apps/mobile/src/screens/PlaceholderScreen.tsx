import { useTranslation } from "react-i18next";
import { AppText, Card, Screen } from "../components/index.ts";
import type { Space } from "../navigation/types.ts";

export type PlaceholderFeature = "jobs" | "applications" | "messaging" | "profile";

interface PlaceholderScreenProps {
  space: Space;
  feature: PlaceholderFeature;
}

/** Écran réservé d'un espace : annonce la fonctionnalité à venir, sans rien simuler. */
export function PlaceholderScreen({ space, feature }: PlaceholderScreenProps) {
  const { t } = useTranslation();
  return (
    <Screen edges={["left", "right"]}>
      <Card title={t(`navigation.tabs.${feature}`)}>
        <AppText>{t(`placeholders.${space}.${feature}`)}</AppText>
        <AppText variant="caption" tone="muted">
          {t("common.notImplemented")}
        </AppText>
      </Card>
      <AppText variant="caption" tone="muted">
        {t("common.preview")}
      </AppText>
    </Screen>
  );
}

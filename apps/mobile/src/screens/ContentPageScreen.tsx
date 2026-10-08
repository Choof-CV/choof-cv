import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppText, EmptyState, ErrorState, Loading, Screen } from "../components/index.ts";
import type { RootStackParamList } from "../navigation/types.ts";
import { formatDate } from "../services/jobs/index.ts";
import { type ContentPage, contentApi } from "../services/content/index.ts";
import { useLanguage } from "../state/LanguageProvider.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "ContentPage">;
type Load =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error" }
  | { status: "ready"; page: ContentPage };

/**
 * Contenu publié par l'administration (CDC §10 « FAQ, règles, aide, textes légaux ») dans la langue choisie ; repli
 * sur le français si la page n'existe pas dans cette langue. Aucun texte n'est fourni par l'application.
 */
export function ContentPageScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { kind } = route.params;
  const [load, setLoad] = useState<Load>({ status: "loading" });

  const fetchPage = useCallback(async () => {
    setLoad({ status: "loading" });
    const wanted = language === "ar" ? "ar" : "fr";
    let result = await contentApi.page(kind, wanted);
    if (
      !result.ok &&
      wanted === "ar" &&
      result.error.kind === "http" &&
      result.error.status === 404
    ) {
      result = await contentApi.page(kind, "fr");
    }
    if (result.ok) {
      setLoad({ status: "ready", page: result.data.page });
    } else {
      setLoad(
        result.error.kind === "http" && result.error.status === 404
          ? { status: "missing" }
          : { status: "error" },
      );
    }
  }, [kind, language]);

  useEffect(() => {
    void fetchPage();
  }, [fetchPage]);

  useLayoutEffect(() => {
    navigation.setOptions({ title: t(`content.kinds.${kind}`) });
  }, [navigation, kind, t]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "missing") {
    return (
      <Screen>
        <EmptyState
          icon="fileText"
          title={t("content.missingTitle")}
          message={t("content.missingMessage")}
        />
      </Screen>
    );
  }
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t("content.error")}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchPage()}
        />
      </Screen>
    );
  }
  return (
    <Screen>
      <AppText variant="h1" accessibilityRole="header">
        {load.page.title}
      </AppText>
      <AppText variant="caption" tone="muted">
        {t("content.version", {
          version: load.page.version,
          date: formatDate(load.page.publishedAt ?? load.page.updatedAt),
        })}
      </AppText>
      <AppText selectable>{load.page.body}</AppText>
    </Screen>
  );
}

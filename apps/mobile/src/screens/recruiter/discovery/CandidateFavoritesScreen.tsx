import { useFocusEffect } from "@react-navigation/native";
import { PrivateSource } from "../../usePrivateSource.tsx";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Image, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, TextLink } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  type CandidateFavorite,
  discoveryApi,
  favoriteChangeVersion,
  rememberFavorite,
} from "../../../services/discovery/index.ts";
import { formatDate } from "../../../services/jobs/index.ts";
import { describeRecruiterError } from "../../../services/recruiter/index.ts";
import { referentialLabel } from "../../../services/referentials/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, radius, shadow, spacing } from "../../../theme/tokens.ts";
import {
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterCandidateFavorites">;
const keyOf = (favorite: CandidateFavorite) => favorite.candidate.id;

/** Candidats enregistrés par le recruteur (§7.2 « enregistrer »), encore visibles ; profil, retrait. */
export function CandidateFavoritesScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fetchPage = useCallback(
    (cursor: string | null) => discoveryApi.favorites(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );

  // Au retour (ex. profil d'un candidat), recharge seulement si un favori a changé ailleurs.
  const seen = useRef(favoriteChangeVersion());
  useFocusEffect(
    useCallback(() => {
      const version = favoriteChangeVersion();
      if (version === seen.current) return;
      seen.current = version;
      void refresh();
    }, [refresh]),
  );

  const remove = async (favorite: CandidateFavorite) => {
    setRemoving(favorite.candidate.id);
    setError(null);
    const result = await discoveryApi.removeFavorite(token, favorite.candidate.id);
    setRemoving(null);
    if (!result.ok) {
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setError(t(view.key));
      return;
    }
    rememberFavorite(favorite.candidate.id, false);
    seen.current = favoriteChangeVersion();
    await refresh();
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => {
          const { candidate } = item;
          const thumbnail = discoveryApi.mediaUrl(candidate.id, "thumbnail");
          return (
            <View style={styles.card}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  navigation.navigate("RecruiterCandidateDetail", { videoCvId: candidate.id })
                }
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                {thumbnail === null ? null : (
                  <PrivateSource url={thumbnail} token={token}>
                    {(source) => (
                      <Image
                        source={source}
                        style={styles.thumbnail}
                        accessibilityLabel={t("discovery.video")}
                      />
                    )}
                  </PrivateSource>
                )}
                <View style={styles.text}>
                  <AppText variant="subtitle">
                    {`${candidate.candidate.firstName} ${candidate.candidate.lastName}`}
                  </AppText>
                  {candidate.candidate.headline === null ? null : (
                    <AppText>{candidate.candidate.headline}</AppText>
                  )}
                  {candidate.candidate.city === null ? null : (
                    <AppText tone="muted">
                      {referentialLabel(candidate.candidate.city, language)}
                    </AppText>
                  )}
                  <AppText variant="caption" tone="muted">
                    {t("jobs.favorites.savedOn", { date: formatDate(item.favoritedAt) })}
                  </AppText>
                </View>
              </Pressable>
              <Button
                label={t("jobs.favorites.remove")}
                variant="secondary"
                loading={removing === candidate.id}
                disabled={removing !== null}
                onPress={() => void remove(item)}
              />
            </View>
          );
        }}
        ListHeaderComponent={
          <View style={jobStyles.header}>
            <TextLink
              label={t("discovery.dismissedLink")}
              onPress={() => navigation.navigate("RecruiterCandidateDismissals")}
            />
            {error === null ? null : (
              <AppText tone="danger" accessibilityRole="alert">
                {error}
              </AppText>
            )}
            <ListStatus
              state={state}
              loadingLabel={t("discovery.loading")}
              emptyLabel={t("discovery.favoritesEmpty")}
              onRetry={() => void reload()}
            />
          </View>
        }
        ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        refreshControl={
          <RefreshControl
            refreshing={state.status === "ready" && state.refreshing}
            onRefresh={() => void refresh()}
            tintColor={colors.primary}
          />
        }
        contentContainerStyle={jobStyles.list}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    ...shadow.soft,
    padding: spacing.md,
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    gap: spacing.md,
  },
  pressed: {
    opacity: 0.7,
  },
  thumbnail: {
    width: 54,
    height: 96,
    borderRadius: radius.sm,
    backgroundColor: colors.border,
  },
  text: {
    flex: 1,
    gap: spacing.xs,
  },
});

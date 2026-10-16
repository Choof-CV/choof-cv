import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  describeJobsError,
  type Favorite,
  formatDate,
  jobsApi,
  type JobsErrorView,
  markJobsChanged,
} from "../../../services/jobs/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors } from "../../../theme/tokens.ts";
import {
  JobCard,
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
  useRefreshOnChanges,
} from "./JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "Favorites">;
const keyOf = (favorite: Favorite) => favorite.job.id;

/** Mes favoris (CDC §6.4 « enregistrer une offre ») : offres enregistrées, détail, retrait. */
export function FavoritesScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<JobsErrorView | null>(null);
  const fetchPage = useCallback(
    (cursor: string | null) => jobsApi.favorites(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnChanges(refresh);

  const remove = async (favorite: Favorite) => {
    setRemoving(favorite.job.id);
    setError(null);
    const result = await jobsApi.removeFavorite(token, favorite.job.id);
    setRemoving(null);
    if (!result.ok) {
      const view = describeJobsError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setError(view);
      return;
    }
    markJobsChanged();
    await refresh();
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <JobCard
            job={item.job}
            language={language}
            onPress={() => navigation.navigate("JobDetail", { jobId: item.job.id })}
          >
            <AppText variant="caption" tone="muted">
              {t("jobs.favorites.savedOn", { date: formatDate(item.favoritedAt) })}
            </AppText>
            <Button
              label={t("jobs.favorites.remove")}
              variant="secondary"
              loading={removing === item.job.id}
              disabled={removing !== null}
              onPress={() => void remove(item)}
            />
          </JobCard>
        )}
        ListHeaderComponent={
          <>
            {error === null ? null : (
              <AppText tone="danger" accessibilityRole="alert">
                {t(error.key)}
              </AppText>
            )}
            <ListStatus
              state={state}
              loadingLabel={t("jobs.favorites.loading")}
              emptyLabel={t("jobs.favorites.empty")}
              onRetry={() => void reload()}
            />
          </>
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
});

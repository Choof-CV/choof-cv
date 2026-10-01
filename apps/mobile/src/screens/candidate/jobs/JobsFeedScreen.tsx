import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Input } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  activeFilterCount,
  EMPTY_FILTERS,
  type JobFilters,
  jobsApi,
  type JobSummary,
} from "../../../services/jobs/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors } from "../../../theme/tokens.ts";
import { JobFiltersPanel } from "./JobFiltersPanel.tsx";
import {
  JobCard,
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
  useRefreshOnChanges,
} from "./JobParts.tsx";

const keyOf = (job: JobSummary) => job.id;

/**
 * Fil des offres du candidat (CDC §6.4) : offres disponibles les plus récentes (la recommandation pondérée du
 * §8 relève d'un lot dédié), recherche par mot-clé, filtres, pagination, actualisation, état vide, erreurs.
 */
export function JobsFeedScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  /** Critères en cours de saisie, et critères appliqués à la liste. */
  const [draft, setDraft] = useState<JobFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<JobFilters>(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);

  const fetchPage = useCallback(
    (cursor: string | null) => jobsApi.search(token, filters, cursor),
    [token, filters],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnChanges(refresh);

  const apply = (next: JobFilters) => {
    setDraft(next);
    setFilters(next);
  };
  const searching = filters.q.trim().length >= 2 || activeFilterCount(filters) > 0;
  const count = activeFilterCount(draft);
  const termTooShort = draft.q.trim().length === 1;

  const header = (
    <View style={jobStyles.header}>
      <AppText variant="caption" tone="muted">
        {t("jobs.feedHint")}
      </AppText>
      <Input
        label={t("jobs.searchLabel")}
        placeholder={t("jobs.searchPlaceholder")}
        value={draft.q}
        onChangeText={(q) => setDraft({ ...draft, q })}
        onSubmitEditing={() => apply(draft)}
        returnKeyType="search"
        autoCorrect={false}
        maxLength={64}
        error={termTooShort ? t("jobs.searchHint") : undefined}
      />
      <View style={jobStyles.actions}>
        <Button label={t("jobs.search")} onPress={() => apply(draft)} />
        <Button
          label={count === 0 ? t("jobs.filters.toggle") : t("jobs.filters.toggleActive", { count })}
          variant="secondary"
          selected={showFilters}
          onPress={() => setShowFilters(!showFilters)}
        />
        <Button
          label={t("jobs.favoritesLink")}
          variant="secondary"
          onPress={() => navigation.navigate("Favorites")}
        />
      </View>
      {showFilters ? (
        <JobFiltersPanel
          token={token}
          language={language}
          value={draft}
          onChange={setDraft}
          onApply={() => {
            apply(draft);
            setShowFilters(false);
          }}
          onReset={() => apply(EMPTY_FILTERS)}
        />
      ) : null}
      {searching && state.status === "ready" && state.page.items.length === 0 ? (
        <Button
          label={t("jobs.clearSearch")}
          variant="secondary"
          onPress={() => apply(EMPTY_FILTERS)}
        />
      ) : null}
      <ListStatus
        state={state}
        loadingLabel={t("jobs.loading")}
        emptyLabel={searching ? t("jobs.empty") : t("jobs.emptyFeed")}
        onRetry={() => void reload()}
      />
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <JobCard
            job={item}
            language={language}
            onPress={() => navigation.navigate("JobDetail", { jobId: item.id })}
          />
        )}
        ListHeaderComponent={header}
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
        keyboardShouldPersistTaps="handled"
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

import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { AppText, Badge, Icon, LargeHeader } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  type Application,
  APPLICATION_STATUS_TONES,
  formatDate,
  jobsApi,
} from "../../../services/jobs/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors, radius, shadow, spacing } from "../../../theme/tokens.ts";
import {
  JobCard,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
  useRefreshOnChanges,
} from "./JobParts.tsx";

const keyOf = (application: Application) => application.id;

/** Mes candidatures (CDC §6.4 « suivi des statuts ») : offre, entreprise, date, statut ; ouvre le détail. */
export function ApplicationsScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const fetchPage = useCallback(
    (cursor: string | null) => jobsApi.applications(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnChanges(refresh);

  const open = (application: Application) =>
    navigation.navigate("ApplicationDetail", { applicationId: application.id });

  return (
    <View style={styles.screen}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <JobCard
              job={{ ...item.job, application: null }}
              language={language}
              onPress={() => open(item)}
            >
              <View style={styles.status}>
                <Badge
                  label={t(`jobs.status.${item.status}`)}
                  tone={APPLICATION_STATUS_TONES[item.status]}
                />
                <AppText variant="caption" tone="muted">
                  {t("jobs.applications.sentOn", { date: formatDate(item.createdAt) })}
                </AppText>
              </View>
            </JobCard>
          </View>
        )}
        ListHeaderComponent={
          <View style={styles.header}>
            <LargeHeader title={t("navigation.tabs.applications")} />
            <View style={styles.pad}>
              <Pressable
                accessibilityRole="button"
                onPress={() => navigation.navigate("Invitations")}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              >
                <View style={styles.rowIcon}>
                  <Icon name="send" size={20} color={colors.primary} />
                </View>
                <View style={styles.flex}>
                  <AppText variant="label">{t("invitations.link")}</AppText>
                  <AppText variant="caption" tone="muted">
                    {t("invitations.linkHint")}
                  </AppText>
                </View>
                <Icon name="chevronRight" size={20} color={colors.textTertiary} flipRtl />
              </Pressable>
              <ListStatus
                state={state}
                loadingLabel={t("jobs.applications.loading")}
                emptyLabel={t("jobs.applications.empty")}
                emptyIcon="inbox"
                emptyMessage={t("jobs.applications.emptyHint")}
                onRetry={() => void reload()}
              />
            </View>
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
        contentContainerStyle={styles.content}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.lg,
  },
  header: {
    paddingBottom: spacing.ms,
  },
  pad: {
    paddingHorizontal: spacing.ml,
    gap: spacing.ms,
  },
  item: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  status: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingTop: spacing.ms,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    padding: 14,
    borderRadius: radius.lg,
    ...shadow.soft,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: {
    backgroundColor: colors.background,
  },
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: {
    flex: 1,
  },
});

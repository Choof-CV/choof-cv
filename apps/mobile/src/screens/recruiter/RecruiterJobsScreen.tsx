import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Chip,
  ChipRow,
  EmptyState,
  ErrorState,
  Icon,
  LargeHeader,
  Loading,
  type BadgeTone,
  IconButton,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { BannerStrip } from "../account/BannerStrip.tsx";
import {
  describeRecruiterError,
  JOB_OFFER_STATUSES,
  type JobOfferStatus,
  recruiterApi,
  recruiterChangeVersion,
  type RecruiterErrorKey,
  type RecruiterJob,
} from "../../services/recruiter/index.ts";
import { colors, radius, shadow, spacing } from "../../theme/tokens.ts";
import {
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../candidate/jobs/JobParts.tsx";

const keyOf = (job: RecruiterJob) => job.id;

/**
 * Offres de l'entreprise (CDC §7.4). Mode « jobs » : gestion (création, détail). Mode « applications » : choix
 * d'une offre pour consulter ses candidatures reçues. Sans entreprise, invite à la créer d'abord.
 */
export function RecruiterJobsScreen({ mode }: { mode: "jobs" | "applications" }) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [status, setStatus] = useState<JobOfferStatus | null>(null);
  const [company, setCompany] = useState<
    | { status: "loading" }
    | { status: "none" }
    | { status: "ready" }
    | { status: "error"; key: RecruiterErrorKey }
  >({ status: "loading" });
  const [seen, setSeen] = useState(recruiterChangeVersion());

  const checkCompany = useCallback(async () => {
    setCompany({ status: "loading" });
    const result = await recruiterApi.company(token);
    if (!result.ok) {
      const view = describeRecruiterError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setCompany({ status: "error", key: view.key });
      return;
    }
    setCompany(result.data.company === null ? { status: "none" } : { status: "ready" });
  }, [token, onSessionExpired]);

  const fetchPage = useCallback(
    (cursor: string | null) => recruiterApi.jobs(token, { status: status ?? undefined, cursor }),
    [token, status],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );

  // Au retour sur l'écran : entreprise vérifiée à nouveau, liste rechargée seulement si une offre a changé.
  useFocusEffect(
    useCallback(() => {
      void checkCompany();
      const version = recruiterChangeVersion();
      if (version !== seen) {
        setSeen(version);
        void refresh();
      }
    }, [checkCompany, refresh, seen]),
  );

  const title = mode === "jobs" ? t("navigation.tabs.jobs") : t("navigation.tabs.applications");
  // Offres : création, et accès aux Speed Meetings de l'entreprise (Lot 9, §9.4).
  const createButton =
    mode === "jobs" && company.status === "ready" ? (
      <View style={styles.headerActions}>
        <IconButton
          icon="calendar"
          variant="tinted"
          label={t("speedMeetings.recruiter.title")}
          onPress={() => navigation.navigate("RecruiterSpeedMeetings")}
        />
        <Button
          label={t("recruiter.jobs.createShort")}
          size="sm"
          icon="plus"
          onPress={() => navigation.navigate("RecruiterJobEditor", {})}
        />
      </View>
    ) : undefined;

  if (company.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (company.status === "error" || company.status === "none") {
    return (
      <View style={styles.screen}>
        <LargeHeader title={title} />
        <View style={styles.pad}>
          {company.status === "error" ? (
            <ErrorState
              title={t(company.key)}
              retryLabel={t("common.retry")}
              onRetry={() => void checkCompany()}
            />
          ) : (
            <EmptyState
              icon="building"
              title={t("recruiter.company.createTitle")}
              message={t("recruiter.jobs.companyFirst")}
              actionLabel={t("recruiter.jobs.toCompany")}
              onAction={() => navigation.navigate("Recruiter", { screen: "Profile" })}
            />
          )}
        </View>
      </View>
    );
  }

  const header = (
    <View style={styles.header}>
      <LargeHeader
        title={title}
        eyebrow={mode === "jobs" ? undefined : t("recruiter.applications.hint")}
        right={createButton}
      />
      {mode === "jobs" ? <BannerStrip /> : null}
      <ChipRow>
        {(["", ...JOB_OFFER_STATUSES] as const).map((value) => (
          <Chip
            key={value === "" ? "all" : value}
            label={value === "" ? t("recruiter.jobs.all") : t(`recruiter.jobs.status.${value}`)}
            active={(status ?? "") === value}
            onPress={() => setStatus(value === "" ? null : value)}
          />
        ))}
      </ChipRow>
      <View style={styles.pad}>
        <ListStatus
          state={state}
          loadingLabel={t("recruiter.jobs.loading")}
          emptyLabel={t("recruiter.jobs.empty")}
          emptyIcon="briefcase"
          emptyActionLabel={mode === "jobs" ? t("recruiter.jobs.create") : undefined}
          onEmptyAction={
            mode === "jobs" ? () => navigation.navigate("RecruiterJobEditor", {}) : undefined
          }
          onRetry={() => void reload()}
        />
      </View>
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <View style={styles.item}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title}
              onPress={() =>
                mode === "jobs"
                  ? navigation.navigate("RecruiterJobDetail", { jobId: item.id })
                  : navigation.navigate("ReceivedApplications", {
                      jobId: item.id,
                      title: item.title,
                    })
              }
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              <View style={styles.cardTop}>
                <AppText variant="h3" style={styles.flex}>
                  {item.title}
                </AppText>
                <Icon name="chevronRight" size={20} color={colors.textTertiary} flipRtl />
              </View>
              <View style={styles.cardMeta}>
                <Badge
                  label={`${t(`recruiter.jobs.status.${item.status}`)}${
                    item.status === "PUBLISHED" && !item.open
                      ? ` · ${t("recruiter.jobs.expired")}`
                      : ""
                  }`}
                  tone={JOB_STATUS_TONES[item.status]}
                />
                <View style={styles.count}>
                  <Icon name="inbox" size={16} color={colors.textSecondary} />
                  <AppText variant="caption" tone="muted" style={styles.countText}>
                    {t("recruiter.jobs.applicationsShort", { total: item.applications.total })}
                  </AppText>
                </View>
                {item.applications.byStatus.SENT > 0 ? (
                  <Badge
                    label={t("recruiter.jobs.newCount", { count: item.applications.byStatus.SENT })}
                    tone="primary"
                  />
                ) : null}
              </View>
            </Pressable>
          </View>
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
        contentContainerStyle={styles.content}
      />
    </View>
  );
}

/** Teinte du badge de chaque statut d'offre. */
const JOB_STATUS_TONES = {
  DRAFT: "neutral",
  PUBLISHED: "success",
  PAUSED: "warning",
  CLOSED: "neutral",
  ARCHIVED: "neutral",
} as const satisfies Record<JobOfferStatus, BadgeTone>;

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingBottom: spacing.lg,
  },
  header: {
    paddingBottom: spacing.ms,
    gap: spacing.ms,
  },
  pad: {
    paddingHorizontal: spacing.ml,
  },
  item: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.lg,
    ...shadow.soft,
    padding: spacing.md,
    gap: spacing.ms,
  },
  pressed: {
    backgroundColor: colors.background,
  },
  cardTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.sm,
  },
  flex: {
    flex: 1,
  },
  cardMeta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  count: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  countText: {
    fontSize: 13,
  },
});

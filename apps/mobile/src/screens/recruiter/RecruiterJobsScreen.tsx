import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText, Button, Card, ErrorState, Loading } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  describeRecruiterError,
  JOB_OFFER_STATUSES,
  type JobOfferStatus,
  recruiterApi,
  recruiterChangeVersion,
  type RecruiterErrorKey,
  type RecruiterJob,
} from "../../services/recruiter/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { ChoiceChips } from "../candidate/ProfileFields.tsx";
import {
  jobStyles,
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
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);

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

  if (company.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (company.status === "error") {
    return (
      <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
        <View style={jobStyles.list}>
          <ErrorState
            title={t(company.key)}
            retryLabel={t("common.retry")}
            onRetry={() => void checkCompany()}
          />
        </View>
      </SafeAreaView>
    );
  }
  if (company.status === "none") {
    return (
      <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
        <View style={jobStyles.list}>
          <Card title={t("recruiter.company.createTitle")}>
            <AppText>{t("recruiter.jobs.companyFirst")}</AppText>
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  const header = (
    <View style={jobStyles.header}>
      <AppText variant="caption" tone="muted">
        {mode === "jobs" ? t("recruiter.jobs.hint") : t("recruiter.applications.hint")}
      </AppText>
      {mode === "jobs" ? (
        <Button
          label={t("recruiter.jobs.create")}
          onPress={() => navigation.navigate("RecruiterJobEditor", {})}
        />
      ) : null}
      <ChoiceChips
        options={["", ...JOB_OFFER_STATUSES]}
        selected={[status ?? ""]}
        onToggle={(value) => setStatus(value === "" ? null : value)}
        labelOf={(value) =>
          value === "" ? t("recruiter.jobs.all") : t(`recruiter.jobs.status.${value}`)
        }
      />
      <ListStatus
        state={state}
        loadingLabel={t("recruiter.jobs.loading")}
        emptyLabel={t("recruiter.jobs.empty")}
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={item.title}
            onPress={() =>
              mode === "jobs"
                ? navigation.navigate("RecruiterJobDetail", { jobId: item.id })
                : navigation.navigate("ReceivedApplications", { jobId: item.id, title: item.title })
            }
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          >
            <AppText variant="subtitle">{item.title}</AppText>
            <AppText variant="label" tone={item.open ? "success" : "muted"}>
              {t(`recruiter.jobs.status.${item.status}`)}
              {item.status === "PUBLISHED" && !item.open ? ` · ${t("recruiter.jobs.expired")}` : ""}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("recruiter.jobs.applicationsCount", {
                total: item.applications.total,
                unread: item.applications.byStatus.SENT,
              })}
            </AppText>
          </Pressable>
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
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  pressed: {
    opacity: 0.7,
  },
});

import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
  formatDate,
} from "../../services/jobs/index.ts";
import { referentialLabel } from "../../services/referentials/index.ts";
import {
  describeRecruiterError,
  recruiterApi,
  recruiterChangeVersion,
  type ReceivedApplication,
} from "../../services/recruiter/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, radius, shadow, spacing } from "../../theme/tokens.ts";
import { ChoiceChips } from "../candidate/ProfileFields.tsx";
import {
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../candidate/jobs/JobParts.tsx";
import { useFocusEffect } from "@react-navigation/native";
import { matchingApi } from "../../services/matching/index.ts";
import { LazyScoreBadge } from "../matching/MatchParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "ReceivedApplications">;
const keyOf = (application: ReceivedApplication) => application.id;

/** Score de correspondance du candidat pour l'offre (§8), chargé à l'affichage de la ligne. */
function ApplicationScore({ token, applicationId }: { token: string; applicationId: string }) {
  const load = useCallback(
    () => matchingApi.applicationMatch(token, applicationId),
    [token, applicationId],
  );
  return <LazyScoreBadge load={load} />;
}

/** Candidatures reçues pour une offre (§7.4) : candidat, date, statut ; filtre par statut ; détail. */
export function ReceivedApplicationsScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { jobId, title } = route.params;
  const [status, setStatus] = useState<ApplicationStatus | null>(null);
  const [seen, setSeen] = useState(recruiterChangeVersion());
  const fetchPage = useCallback(
    (cursor: string | null) =>
      recruiterApi.applications(token, jobId, { status: status ?? undefined, cursor }),
    [token, jobId, status],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeRecruiterError,
  );
  useFocusEffect(
    useCallback(() => {
      const version = recruiterChangeVersion();
      if (version !== seen) {
        setSeen(version);
        void refresh();
      }
    }, [refresh, seen]),
  );

  return (
    <SafeAreaView style={styles.safeArea} edges={["bottom", "left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              navigation.navigate("RecruiterApplicationDetail", { applicationId: item.id })
            }
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
          >
            <AppText variant="subtitle">
              {item.candidate === null
                ? t("recruiter.applications.withdrawnCandidate")
                : `${item.candidate.firstName} ${item.candidate.lastName}`}
            </AppText>
            {item.candidate?.headline == null ? null : <AppText>{item.candidate.headline}</AppText>}
            {item.candidate?.city == null ? null : (
              <AppText tone="muted">{referentialLabel(item.candidate.city, language)}</AppText>
            )}
            <AppText variant="label" tone={item.status === "SENT" ? "success" : "default"}>
              {t(`jobs.status.${item.status}`)}
            </AppText>
            {item.candidate === null ? null : (
              <ApplicationScore token={token} applicationId={item.id} />
            )}
            <AppText variant="caption" tone="muted">
              {t("jobs.applications.sentOn", { date: formatDate(item.createdAt) })}
              {item.hasCv ? ` · ${t("recruiter.applications.withCv")}` : ""}
            </AppText>
          </Pressable>
        )}
        ListHeaderComponent={
          <View style={jobStyles.header}>
            <AppText variant="subtitle">{title}</AppText>
            <ChoiceChips
              options={["", ...APPLICATION_STATUSES]}
              selected={[status ?? ""]}
              onToggle={(value) => setStatus(value === "" ? null : value)}
              labelOf={(value) =>
                value === "" ? t("recruiter.jobs.all") : t(`jobs.status.${value}`)
              }
            />
            <ListStatus
              state={state}
              loadingLabel={t("jobs.applications.loading")}
              emptyLabel={t("recruiter.applications.empty")}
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
    gap: spacing.xs,
  },
  pressed: {
    opacity: 0.7,
  },
});

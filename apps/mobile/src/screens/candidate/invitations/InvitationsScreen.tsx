import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  type CandidateInvitation,
  invitationsApi,
  invitationStatusKey,
} from "../../../services/invitations/index.ts";
import { formatDate } from "../../../services/jobs/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors } from "../../../theme/tokens.ts";
import {
  JobCard,
  jobStyles,
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../jobs/JobParts.tsx";
import { useRefreshOnInvitationChanges } from "./InvitationParts.tsx";

const keyOf = (invitation: CandidateInvitation) => invitation.id;

/**
 * Invitations reçues par le candidat (Lot 3.I, CDC §7.2, §7.4) : type, entreprise et offre, statut, date ; ouvre
 * le détail (accepter, refuser, répondre, postuler).
 */
export function InvitationsScreen() {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const fetchPage = useCallback(
    (cursor: string | null) => invitationsApi.list(token, cursor),
    [token],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetchPage, keyOf, onSessionExpired);
  useRefreshOnInvitationChanges(refresh);

  const open = (invitation: CandidateInvitation) =>
    navigation.navigate("InvitationDetail", { invitationId: invitation.id });

  return (
    <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <JobCard job={item.job} language={language} onPress={() => open(item)}>
            <AppText variant="label">{t(`invitations.kinds.${item.kind}`)}</AppText>
            <AppText tone={item.status === "PENDING" ? "default" : "muted"}>
              {t("invitations.statusLine", {
                status: t(invitationStatusKey(item.kind, item.status)),
              })}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("invitations.receivedOn", { date: formatDate(item.createdAt) })}
            </AppText>
          </JobCard>
        )}
        ListHeaderComponent={
          <ListStatus
            state={state}
            loadingLabel={t("invitations.loading")}
            emptyLabel={t("invitations.empty")}
            onRetry={() => void reload()}
          />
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

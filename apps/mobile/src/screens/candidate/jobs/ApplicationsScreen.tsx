import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { type Application, formatDate, jobsApi } from "../../../services/jobs/index.ts";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { colors } from "../../../theme/tokens.ts";
import {
  JobCard,
  jobStyles,
  LinkButton,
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
    <SafeAreaView style={styles.safeArea} edges={["left", "right"]}>
      <FlatList
        data={state.status === "ready" ? state.page.items : []}
        keyExtractor={keyOf}
        renderItem={({ item }) => (
          <JobCard job={item.job} language={language} onPress={() => open(item)}>
            <AppText variant="label">
              {`${t("jobs.applications.status")} : ${t(`jobs.status.${item.status}`)}`}
            </AppText>
            <AppText variant="caption" tone="muted">
              {t("jobs.applications.sentOn", { date: formatDate(item.createdAt) })}
            </AppText>
          </JobCard>
        )}
        ListHeaderComponent={
          <View style={jobStyles.header}>
            <View style={jobStyles.actions}>
              <LinkButton
                label={t("invitations.link")}
                onPress={() => navigation.navigate("Invitations")}
              />
            </View>
            <ListStatus
              state={state}
              loadingLabel={t("jobs.applications.loading")}
              emptyLabel={t("jobs.applications.empty")}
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
});

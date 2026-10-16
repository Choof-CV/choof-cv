import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, StyleSheet, View } from "react-native";
import {
  Badge,
  Card,
  Checkbox,
  SegmentedControl,
  useToast,
  SpeedMeetingAccent,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  type CandidateSpeedMeeting,
  describeSpeedMeetingError,
  speedMeetingsApi,
} from "../../services/speedMeetings/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../theme/tokens.ts";
import {
  ListFooter,
  ListStatus,
  useCandidateSession,
  usePagedList,
} from "../candidate/jobs/JobParts.tsx";
import { REGISTRATION_TONES, SpeedMeetingCard } from "./SpeedMeetingParts.tsx";

const keyOf = (meeting: CandidateSpeedMeeting) => meeting.id;

/**
 * Speed Meetings dans le fil professionnel du candidat (CDC §9.4 « Diffusion ») : événements à venir les plus
 * proches d'abord, ou mes inscriptions et invitations ; consentement aux alertes de recrutement urgent (désactivé
 * par défaut, activé par le candidat).
 */
export function CandidateSpeedMeetingsFeed({ header }: { header: ReactElement }) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useToast();
  const [mine, setMine] = useState(false);
  const [consent, setConsent] = useState<boolean | null>(null);

  useEffect(() => {
    void speedMeetingsApi.consent(token).then((result) => {
      if (result.ok) setConsent(result.data.enabled);
    });
  }, [token]);

  const toggleConsent = async (enabled: boolean) => {
    setConsent(enabled);
    const result = await speedMeetingsApi.setConsent(token, enabled);
    if (!result.ok) {
      setConsent(!enabled);
      const view = describeSpeedMeetingError(result.error);
      if (view.sessionExpired) onSessionExpired();
      showToast(t(view.key), { icon: "alert" });
      return;
    }
    showToast(enabled ? t("speedMeetings.consent.on") : t("speedMeetings.consent.off"));
  };

  const fetchPage = useCallback(
    (cursor: string | null) => speedMeetingsApi.feed(token, { cursor, mine }),
    [token, mine],
  );
  const { state, reload, refresh, loadMore } = usePagedList(
    fetchPage,
    keyOf,
    onSessionExpired,
    describeSpeedMeetingError,
  );

  return (
    <FlatList
      data={state.status === "ready" ? state.page.items : []}
      keyExtractor={keyOf}
      renderItem={({ item }) => (
        <View style={styles.item}>
          <SpeedMeetingCard
            meeting={item}
            company={item.company.name}
            language={language}
            onPress={() => navigation.navigate("SpeedMeetingDetail", { speedMeetingId: item.id })}
          >
            {item.registration === null ? null : (
              <Badge
                label={t(`speedMeetings.registration.${item.registration.status}`)}
                tone={REGISTRATION_TONES[item.registration.status]}
              />
            )}
          </SpeedMeetingCard>
        </View>
      )}
      ListHeaderComponent={
        <View>
          {header}
          <SpeedMeetingAccent>
            <View style={styles.pad}>
              <SegmentedControl
                label={t("speedMeetings.feed.label")}
                compact
                options={[
                  { value: "upcoming", label: t("speedMeetings.feed.upcoming") },
                  { value: "mine", label: t("speedMeetings.feed.mine") },
                ]}
                value={mine ? "mine" : "upcoming"}
                onChange={(value) => setMine(value === "mine")}
              />
              {consent === null ? null : (
                <Card>
                  <Checkbox
                    label={t("speedMeetings.consent.label")}
                    checked={consent}
                    onChange={(enabled) => void toggleConsent(enabled)}
                  />
                </Card>
              )}
              <ListStatus
                state={state}
                loadingLabel={t("speedMeetings.feed.loading")}
                emptyLabel={
                  mine ? t("speedMeetings.feed.emptyMine") : t("speedMeetings.feed.empty")
                }
                emptyMessage={mine ? undefined : t("speedMeetings.feed.emptyHint")}
                onRetry={() => void reload()}
              />
            </View>
          </SpeedMeetingAccent>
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
  );
}

const styles = StyleSheet.create({
  content: {
    paddingBottom: spacing.lg,
  },
  pad: {
    paddingHorizontal: spacing.ml,
    gap: spacing.ms,
    paddingBottom: spacing.ms,
  },
  item: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
});

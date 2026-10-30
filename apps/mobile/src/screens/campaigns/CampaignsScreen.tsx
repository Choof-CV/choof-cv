import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, View, type ListViewToken } from "react-native";
import { AppText, Avatar, Badge, Button, Card, useToast } from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  campaignsApi,
  describeCampaignMediaError,
  type Campaign,
  type Metrics,
} from "../../services/campaigns/index.ts";
import { apiClient } from "../../services/api/index.ts";
import { describeJobsError } from "../../services/jobs/index.ts";
import {
  useCandidateSession,
  usePagedList,
  ListStatus,
  ListFooter,
} from "../candidate/jobs/JobParts.tsx";
import { spacing } from "../../theme/tokens.ts";
import { ReportSheet } from "../messaging/MessagingParts.tsx";
import { CampaignMediaView } from "./CampaignMedia.tsx";
function CampaignCard({
  item,
  recruiter,
  changed,
}: {
  item: Campaign;
  recruiter: boolean;
  changed: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [expanded, setExpanded] = useState(false),
    [busy, setBusy] = useState(false),
    [metrics, setMetrics] = useState<Metrics | null>(null),
    [reporting, setReporting] = useState(false);
  // « Vue » (§7.5) : lecture réelle, une fois par carte (l'API compte un candidat une seule fois) : vidéo lue au
  // moins 2 s, image affichée au moins 1 s, ou texte ouvert pour une annonce sans média.
  const viewed = useRef(false);
  const markViewed = useCallback(() => {
    if (recruiter || viewed.current) return;
    viewed.current = true;
    void campaignsApi.event(token, item.id, "VIEW");
  }, [recruiter, token, item.id]);
  const hasMedia = item.media.image !== null || item.media.video?.status === "READY";
  const fail = (error: Parameters<typeof describeJobsError>[0]) => {
    const e = describeJobsError(error);
    if (e.sessionExpired) onSessionExpired();
    showToast(t(e.key));
  };
  const status = async (s: "PUBLISHED" | "PAUSED" | "CLOSED") => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await campaignsApi.state(token, item.id, s);
      if (r.ok) await changed();
      // Publication refusée à cause de la vidéo (en traitement ou en échec) : message dédié.
      else if (r.error.kind === "http" && r.error.problem?.errors?.[0]?.path === "video")
        showToast(t(describeCampaignMediaError(r.error).key));
      else fail(r.error);
    } finally {
      setBusy(false);
    }
  };
  const action = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await campaignsApi.event(token, item.id, "CLICK");
      if (!r.ok) {
        fail(r.error);
        return;
      }
      const a = item.action;
      if (a.kind === "JOB") navigation.navigate("JobDetail", { jobId: a.id });
      else if (a.kind === "SPEED_MEETING")
        navigation.navigate("SpeedMeetingDetail", { speedMeetingId: a.id });
      else navigation.navigate("CompanySpace", { companyId: a.id });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.sm }}>
        <Avatar
          name={item.company.name}
          size={40}
          source={
            !recruiter && item.company.hasLogo && apiClient.baseUrl
              ? {
                  uri: apiClient.baseUrl + "/v1/candidate/companies/" + item.company.id + "/logo",
                  headers: { Authorization: "Bearer " + token },
                }
              : undefined
          }
        />
        <AppText variant="label">{item.company.name}</AppText>
      </View>
      <CampaignMediaView
        campaign={item}
        scope={recruiter ? "recruiter" : "candidate"}
        token={token}
        onViewed={markViewed}
      />
      <Badge label={t(item.sponsored ? "campaigns.sponsored" : "campaigns.professional")} />
      <AppText variant="h2">{item.title}</AppText>
      <AppText tone="muted">{t(`campaigns.kinds.${item.kind}`)}</AppText>
      <AppText numberOfLines={expanded ? undefined : 3}>{item.body}</AppText>
      <Button
        variant="tertiary"
        label={t("campaigns.more")}
        onPress={() => {
          setExpanded(true);
          if (!hasMedia) markViewed();
        }}
      />
      <AppText variant="caption">
        {t("campaigns.until", { date: new Date(item.endsAt).toLocaleString() })}
      </AppText>
      {recruiter ? (
        <>
          <Badge label={t(`campaigns.status.${item.status}`)} />
          {item.status === "DRAFT" ? (
            <Button
              label={t("campaigns.edit")}
              onPress={() => navigation.navigate("CampaignEditor", { campaignId: item.id })}
            />
          ) : null}
          {item.status === "DRAFT" || item.status === "PAUSED" ? (
            <Button
              disabled={busy}
              label={t("campaigns.publish")}
              onPress={() => void status("PUBLISHED")}
            />
          ) : null}
          {item.status === "PUBLISHED" ? (
            <Button
              disabled={busy}
              label={t("campaigns.pause")}
              onPress={() => void status("PAUSED")}
            />
          ) : null}
          {["DRAFT", "PUBLISHED", "PAUSED"].includes(item.status) ? (
            <Button
              disabled={busy}
              variant="secondary"
              label={t("campaigns.close")}
              onPress={() => void status("CLOSED")}
            />
          ) : null}
          <Button
            disabled={busy}
            variant="secondary"
            label={t("campaigns.metrics")}
            onPress={() => {
              setBusy(true);
              void campaignsApi
                .metrics(token, item.id)
                .then((r) => {
                  if (r.ok) setMetrics(r.data);
                  else fail(r.error);
                })
                .finally(() => setBusy(false));
            }}
          />
          {metrics ? (
            <>
              <AppText>{t("campaigns.results", { ...metrics })}</AppText>
              <AppText variant="caption" tone="muted">
                {t("campaigns.unique")}
              </AppText>
            </>
          ) : null}
        </>
      ) : (
        <Button
          disabled={busy}
          label={t(`campaigns.actions.${item.action.kind}`)}
          onPress={() => void action()}
        />
      )}
      {recruiter ? null : (
        <>
          <Button
            variant="tertiary"
            label={t("campaigns.report")}
            onPress={() => setReporting(true)}
          />
          <ReportSheet
            visible={reporting}
            onClose={() => setReporting(false)}
            target={{ type: "CAMPAIGN", id: item.id }}
          />
        </>
      )}
    </Card>
  );
}
const keyOf = (c: Campaign) => c.id;
function CampaignList({ recruiter, companyId }: { recruiter: boolean; companyId?: string }) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const fetch = useCallback(
    (cursor: string | null) => campaignsApi.list(token, recruiter, cursor, companyId),
    [token, recruiter, companyId],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetch, keyOf, onSessionExpired);
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  const visibility = useMemo(
    () => ({
      onViewableItemsChanged: ({ viewableItems }: { viewableItems: ListViewToken[] }) => {
        if (recruiter) return;
        for (const row of viewableItems)
          if (row.isViewable)
            void campaignsApi.event(token, (row.item as Campaign).id, "IMPRESSION");
      },
      viewabilityConfig: { itemVisiblePercentThreshold: 60, minimumViewTime: 500 },
    }),
    [token, recruiter],
  );
  return (
    <FlatList
      data={state.status === "ready" ? state.page.items : []}
      keyExtractor={(c) => c.id}
      contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      renderItem={({ item }) => (
        <CampaignCard item={item} recruiter={recruiter} changed={refresh} />
      )}
      onViewableItemsChanged={visibility.onViewableItemsChanged}
      viewabilityConfig={visibility.viewabilityConfig}
      ListHeaderComponent={
        <View style={{ gap: spacing.md }}>
          {recruiter ? (
            <Button
              label={t("campaigns.create")}
              onPress={() => nav.navigate("CampaignEditor", {})}
            />
          ) : null}
          <ListStatus
            state={state}
            loadingLabel={t("common.loading")}
            emptyLabel={t("campaigns.empty")}
            onRetry={() => void reload()}
          />
        </View>
      }
      ListFooterComponent={<ListFooter state={state} onRetry={() => void loadMore()} />}
      onEndReached={() => void loadMore()}
      onEndReachedThreshold={0.4}
      refreshControl={
        <RefreshControl
          refreshing={state.status === "ready" && state.refreshing}
          onRefresh={() => void refresh()}
        />
      }
    />
  );
}
export function RecruiterCampaignsScreen() {
  return <CampaignList recruiter />;
}
export function CandidateCampaignsScreen({
  route,
}: NativeStackScreenProps<RootStackParamList, "CandidateCampaigns">) {
  return <CampaignList recruiter={false} companyId={route.params?.companyId} />;
}

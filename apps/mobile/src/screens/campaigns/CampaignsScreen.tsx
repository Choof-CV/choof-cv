import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { FlatList, RefreshControl, View, type ListViewToken } from "react-native";
import {
  AppText,
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { campaignsApi, type Campaign, type Metrics } from "../../services/campaigns/campaigns.ts";
import { apiClient } from "../../services/api/index.ts";
import { describeJobsError } from "../../services/jobs/index.ts";
import {
  useCandidateSession,
  usePagedList,
  ListStatus,
  ListFooter,
} from "../candidate/jobs/JobParts.tsx";
import { spacing } from "../../theme/tokens.ts";
import { CampaignMediaView, useCampaignForeground } from "./CampaignMedia.tsx";
import { CampaignPreview } from "./CampaignPreview.tsx";

function CampaignCard({
  item,
  recruiter,
  visible,
  changed,
}: {
  item: Campaign;
  recruiter: boolean;
  visible: boolean;
  changed: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [expanded, setExpanded] = useState(false),
    [busy, setBusy] = useState(false),
    [metrics, setMetrics] = useState<Metrics | null>(null),
    [preview, setPreview] = useState(false);
  const viewed = useRef(false);
  const markView = useCallback(() => {
    if (recruiter || viewed.current) return;
    viewed.current = true;
    void campaignsApi.event(token, item.id, "VIEW").then((result) => {
      if (!result.ok) viewed.current = false;
    });
  }, [recruiter, token, item.id]);
  useEffect(() => {
    if (recruiter || !visible || !expanded || item.media !== null) return;
    const timer = setTimeout(markView, 2000);
    return () => clearTimeout(timer);
  }, [recruiter, visible, expanded, item.media, markView]);
  const fail = (error: Parameters<typeof describeJobsError>[0]) => {
    const e = describeJobsError(error);
    if (e.sessionExpired) onSessionExpired();
    const mediaNotReady =
      error.kind === "http" &&
      error.problem?.errors?.some((issue) => issue.path === "media" && issue.code === "not_ready");
    showToast(t(mediaNotReady ? "campaigns.media.notReady" : e.key));
  };
  const status = async (next: "PUBLISHED" | "PAUSED" | "CLOSED") => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await campaignsApi.state(token, item.id, next);
      if (!result.ok) fail(result.error);
      else {
        setPreview(false);
        await changed();
      }
    } finally {
      setBusy(false);
    }
  };
  const action = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const result = await campaignsApi.event(token, item.id, "CLICK");
      if (!result.ok) {
        fail(result.error);
        return;
      }
      const target = item.action;
      if (target.kind === "JOB") navigation.navigate("JobDetail", { jobId: target.id });
      else if (target.kind === "SPEED_MEETING")
        navigation.navigate("SpeedMeetingDetail", { speedMeetingId: target.id });
      else navigation.navigate("CompanySpace", { companyId: target.id });
    } finally {
      setBusy(false);
    }
  };
  const mediaReady = item.media === null || item.media.status === "READY";
  const mediaUri = campaignsApi.mediaUrl(
    recruiter ? "recruiter" : "candidate",
    item.id,
    "content",
    item.media?.updatedAt,
  );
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
      <Badge label={t(item.sponsored ? "campaigns.sponsored" : "campaigns.professional")} />
      <AppText variant="h2">{item.title}</AppText>
      <AppText tone="muted">{t(`campaigns.kinds.${item.kind}`)}</AppText>
      {item.media ? (
        <CampaignMediaView
          media={item.media}
          uri={mediaUri}
          token={token}
          visible={visible && !preview}
          onView={markView}
        />
      ) : null}
      <AppText numberOfLines={expanded ? undefined : 3}>{item.body}</AppText>
      {!expanded ? (
        <Button variant="tertiary" label={t("campaigns.more")} onPress={() => setExpanded(true)} />
      ) : null}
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
              disabled={busy || !mediaReady}
              label={t("campaigns.previewPublish")}
              onPress={() => setPreview(true)}
            />
          ) : null}
          {!mediaReady ? (
            <AppText tone={item.media?.status === "FAILED" ? "danger" : "muted"}>
              {t(
                item.media?.status === "FAILED"
                  ? "campaigns.media.failedHint"
                  : "campaigns.media.notReady",
              )}
            </AppText>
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
                .then((result) => {
                  if (result.ok) setMetrics(result.data);
                  else fail(result.error);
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
          <BottomSheet
            visible={preview}
            title={t("campaigns.preview")}
            onClose={() => setPreview(false)}
            footer={
              <Button
                loading={busy}
                disabled={busy || !mediaReady}
                label={t("campaigns.publish")}
                onPress={() => void status("PUBLISHED")}
              />
            }
          >
            {preview ? <CampaignPreview campaign={item} mediaUri={mediaUri} token={token} /> : null}
          </BottomSheet>
        </>
      ) : (
        <Button
          disabled={busy}
          label={t(`campaigns.actions.${item.action.kind}`)}
          onPress={() => void action()}
        />
      )}
    </Card>
  );
}
const keyOf = (campaign: Campaign) => campaign.id;
function CampaignList({
  recruiter,
  companyId,
  header,
}: {
  recruiter: boolean;
  companyId?: string;
  header?: ReactNode;
}) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const foreground = useCampaignForeground();
  const fetch = useCallback(
    (cursor: string | null) => campaignsApi.list(token, recruiter, cursor, companyId),
    [token, recruiter, companyId],
  );
  const { state, reload, refresh, loadMore } = usePagedList(fetch, keyOf, onSessionExpired);
  const [visibleIds, setVisibleIds] = useState<Set<string>>(new Set());
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  const viewability = useRef({ itemVisiblePercentThreshold: 60, minimumViewTime: 500 }).current;
  const onViewableItemsChanged = useRef(
    ({ viewableItems }: { viewableItems: (ListViewToken & { item: Campaign })[] }) =>
      setVisibleIds(
        new Set(viewableItems.filter((item) => item.isViewable).map((item) => item.item.id)),
      ),
  ).current;
  const impressed = useRef(new Set<string>());
  useEffect(() => {
    impressed.current.clear();
  }, [token, recruiter]);
  useEffect(() => {
    if (recruiter || !foreground) return;
    for (const id of visibleIds) {
      if (impressed.current.has(id)) continue;
      impressed.current.add(id);
      void campaignsApi.event(token, id, "IMPRESSION").then((result) => {
        if (!result.ok) impressed.current.delete(id);
      });
    }
  }, [visibleIds, token, recruiter, foreground]);
  const processing =
    state.status === "ready" &&
    state.page.items.some((item) => item.media?.status === "PROCESSING");
  useEffect(() => {
    if (!foreground || !processing) return;
    const timer = setInterval(() => void refresh(), 4000);
    return () => clearInterval(timer);
  }, [foreground, processing, refresh]);
  return (
    <FlatList
      data={state.status === "ready" ? state.page.items : []}
      keyExtractor={keyOf}
      contentContainerStyle={{ padding: spacing.md, gap: spacing.md }}
      extraData={{ visibleIds, foreground }}
      renderItem={({ item }) => (
        <CampaignCard
          item={item}
          recruiter={recruiter}
          visible={foreground && visibleIds.has(item.id)}
          changed={refresh}
        />
      )}
      onViewableItemsChanged={onViewableItemsChanged}
      viewabilityConfig={viewability}
      ListHeaderComponent={
        <View style={{ gap: spacing.md }}>
          {header}
          {recruiter ? (
            <Button
              label={t("campaigns.create")}
              onPress={() => navigation.navigate("CampaignEditor", {})}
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
export function CandidateCampaignsFeed({ header }: { header?: ReactNode }) {
  return <CampaignList recruiter={false} header={header} />;
}
export function CandidateCampaignsScreen({
  route,
}: NativeStackScreenProps<RootStackParamList, "CandidateCampaigns">) {
  return <CampaignList recruiter={false} companyId={route.params?.companyId} />;
}

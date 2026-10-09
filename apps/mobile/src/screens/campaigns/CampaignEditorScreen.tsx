import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AppText,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Input,
  Loading,
  Screen,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  campaignsApi,
  CAMPAIGN_KINDS,
  EMPTY_CRITERIA,
  campaignEnd,
  type Campaign,
  type CampaignInput,
} from "../../services/campaigns/index.ts";
import { describeJobsError } from "../../services/jobs/index.ts";
import {
  referentialsApi,
  referentialLabel,
  type CityItem,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import { recruiterApi } from "../../services/recruiter/index.ts";
import { speedMeetingsApi } from "../../services/speedMeetings/index.ts";
import { createSingleFlight } from "../../services/singleFlight.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { ChoiceChips, CityPicker } from "../candidate/ProfileFields.tsx";
import { useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { SearchPicker, useSearch } from "../recruiter/RecruiterJobEditorScreen.tsx";
import { CampaignMediaEditor } from "./CampaignMedia.tsx";
type Props = NativeStackScreenProps<RootStackParamList, "CampaignEditor">;
const dateOf = (d: Date) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
export function CampaignEditorScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const mutation = useRef(createSingleFlight());
  const id = route.params.campaignId;
  const [saved, setSaved] = useState<Campaign | null>(null);
  const [form, setForm] = useState<CampaignInput>({
    title: "",
    body: "",
    kind: "RECRUITMENT",
    sponsored: false,
    endsAt: "",
    action: { kind: "COMPANY" },
    criteria: EMPTY_CRITERIA,
  });
  const [date, setDate] = useState(""),
    [time, setTime] = useState("18:00"),
    [city, setCity] = useState<CityItem | null>(null);
  const [occupation, setOccupation] = useState<ReferentialItem | null>(null),
    [skills, setSkills] = useState<ReferentialItem[]>([]),
    [contracts, setContracts] = useState<ReferentialItem[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [loadFailed, setLoadFailed] = useState(false),
    [revision, setRevision] = useState(0);
  const [targets, setTargets] = useState<{ id: string; title: string }[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [targetsBusy, setTargetsBusy] = useState(false);
  const criteria = (patch: Partial<CampaignInput["criteria"]>) =>
    setForm((current) => ({ ...current, criteria: { ...current.criteria, ...patch } }));
  const occupationSearch = useSearch(
    useCallback(
      async (q: string) => {
        const r = await referentialsApi.occupations(token, { q, limit: 20 });
        if (!r.ok) throw Error("Search failed");
        return r.data.items;
      },
      [token],
    ),
  );
  const skillSearch = useSearch(
    useCallback(
      async (q: string) => {
        const r = await referentialsApi.skills(token, { q, limit: 20 });
        if (!r.ok) throw Error("Search failed");
        return r.data.items;
      },
      [token],
    ),
  );
  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    void Promise.all([
      id ? campaignsApi.get(token, id) : Promise.resolve(null),
      referentialsApi.contractTypes(token),
      referentialsApi.cities(token, { limit: 100 }),
      referentialsApi.occupations(token, { limit: 100 }),
      referentialsApi.skills(token, { limit: 100 }),
    ])
      .then(([saved, ct, ci, oc, sk]) => {
        if (!active) return;
        const failed = [saved, ct, ci, oc, sk].find((r) => r !== null && !r.ok);
        if (failed && !failed.ok) {
          const e = describeJobsError(failed.error);
          if (e.sessionExpired) onSessionExpired();
          setError(t(e.key));
          setLoadFailed(true);
          return;
        }
        if (ct.ok) setContracts(ct.data.items);
        if (saved?.ok) {
          const c = saved.data.campaign;
          setSaved(c);
          setForm({
            title: c.title,
            body: c.body,
            kind: c.kind,
            sponsored: c.sponsored,
            endsAt: c.endsAt,
            action:
              c.action.kind === "COMPANY"
                ? { kind: "COMPANY" }
                : { kind: c.action.kind, id: c.action.id },
            criteria: c.criteria,
          });
          const d = new Date(c.endsAt);
          setDate(dateOf(d));
          setTime(
            String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"),
          );
          if (ci.ok) setCity(ci.data.items.find((v) => v.id === c.criteria.cityId) ?? null);
          if (oc.ok)
            setOccupation(oc.data.items.find((v) => v.id === c.criteria.occupationId) ?? null);
          if (sk.ok) setSkills(sk.data.items.filter((v) => c.criteria.skillIds.includes(v.id)));
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token, id, onSessionExpired, t, revision]);
  const actionKind = form.action.kind;
  const getTargets = useCallback(
    async (after: string | null) => {
      if (actionKind === "COMPANY") return;
      setTargetsBusy(true);
      try {
        const r =
          actionKind === "JOB"
            ? await recruiterApi.jobs(token, { cursor: after, status: "PUBLISHED" })
            : await speedMeetingsApi.list(token, after);
        if (!r.ok) {
          const e = describeJobsError(r.error);
          if (e.sessionExpired) onSessionExpired();
          setError(t(e.key));
          return;
        }
        const items = r.data.items
          .filter((i) => actionKind === "JOB" || i.status === "PUBLISHED" || i.status === "LIVE")
          .map((i) => ({ id: i.id, title: i.title }));
        setTargets((current) => (after ? [...current, ...items] : items));
        setCursor(r.data.nextCursor);
      } finally {
        setTargetsBusy(false);
      }
    },
    [actionKind, token, onSessionExpired, t],
  );
  useEffect(() => {
    setTargets([]);
    setCursor(null);
    void getTargets(null);
  }, [getTargets]);
  const save = () =>
    mutation.current.run(async () => {
      const endsAt = campaignEnd(date, time);
      if (
        !endsAt ||
        Date.parse(endsAt) <= Date.now() ||
        !form.title.trim() ||
        !form.body.trim() ||
        (form.action.kind !== "COMPANY" && !form.action.id)
      ) {
        setError(t("campaigns.invalid"));
        return;
      }
      setBusy(true);
      setError("");
      try {
        const r = await campaignsApi.save(token, { ...form, endsAt }, id);
        if (!r.ok) {
          const e = describeJobsError(r.error);
          if (e.sessionExpired) onSessionExpired();
          setError(t(e.key));
          return;
        }
        if (id === undefined) {
          // Nouvelle annonce : l'éditeur reste ouvert pour ajouter une image ou une vidéo (brouillon).
          showToast(t("campaigns.media.created"));
          navigation.setParams({ campaignId: r.data.campaign.id });
          return;
        }
        navigation.goBack();
      } finally {
        setBusy(false);
      }
    });
  if (loading) return <Loading fullScreen label={t("common.loading")} />;
  if (loadFailed)
    return (
      <Screen>
        <ErrorState
          title={error}
          retryLabel={t("common.retry")}
          onRetry={() => setRevision((v) => v + 1)}
        />
      </Screen>
    );
  return (
    <Screen>
      <Card title={t("campaigns.create")}>
        <Input
          label={t("speedMeetings.editor.title")}
          value={form.title}
          maxLength={120}
          onChangeText={(title) => setForm((c) => ({ ...c, title }))}
        />
        <Input
          label={t("campaigns.body")}
          value={form.body}
          maxLength={1000}
          multiline
          onChangeText={(body) => setForm((c) => ({ ...c, body }))}
        />
        <ChoiceChips
          options={CAMPAIGN_KINDS}
          selected={[form.kind]}
          labelOf={(k) => t(`campaigns.kinds.${k}`)}
          onToggle={(kind) => setForm((c) => ({ ...c, kind }))}
        />
        <Checkbox
          label={t("campaigns.sponsored")}
          checked={form.sponsored}
          onChange={(sponsored) => setForm((c) => ({ ...c, sponsored }))}
        />
        <AppText variant="caption" tone="muted">
          {t("campaigns.noBilling")}
        </AppText>
        <Input
          label={t("campaigns.endDate")}
          placeholder="AAAA-MM-JJ"
          value={date}
          maxLength={10}
          onChangeText={setDate}
        />
        <Input
          label={t("campaigns.endTime")}
          placeholder="HH:MM"
          value={time}
          maxLength={5}
          onChangeText={setTime}
        />
        <AppText variant="caption" tone="muted">
          {t("campaigns.clock")}
        </AppText>
      </Card>
      <Card title={t("campaigns.media.title")}>
        {saved !== null && saved.status === "DRAFT" ? (
          <CampaignMediaEditor
            campaign={saved}
            token={token}
            onChanged={setSaved}
            onSessionExpired={onSessionExpired}
          />
        ) : (
          <AppText variant="caption" tone="muted">
            {t("campaigns.media.saveFirst")}
          </AppText>
        )}
      </Card>
      <Card title={t("campaigns.action")}>
        <ChoiceChips
          options={["COMPANY", "JOB", "SPEED_MEETING"] as const}
          selected={[form.action.kind]}
          labelOf={(k) => t(`campaigns.actions.${k}`)}
          onToggle={(kind) =>
            setForm((c) => ({ ...c, action: kind === "COMPANY" ? { kind } : { kind, id: "" } }))
          }
        />
        {actionKind !== "COMPANY" ? (
          <>
            <ChoiceChips
              options={targets.map((i) => i.id)}
              selected={[form.action.id]}
              labelOf={(id) => targets.find((i) => i.id === id)?.title ?? ""}
              onToggle={(id) => setForm((c) => ({ ...c, action: { kind: actionKind, id } }))}
            />
            {targetsBusy ? <Loading label={t("common.loading")} /> : null}
            {cursor ? (
              <Button
                disabled={targetsBusy}
                label={t("campaigns.moreTargets")}
                onPress={() => void getTargets(cursor)}
              />
            ) : null}
            {!targetsBusy && targets.length === 0 ? (
              <AppText>{t("campaigns.noTargets")}</AppText>
            ) : null}
          </>
        ) : null}
      </Card>
      <Card title={t("campaigns.targeting")}>
        <AppText variant="caption">{t("campaigns.targetingHint")}</AppText>
        <CityPicker
          browse
          token={token}
          language={language}
          value={city}
          onChange={(v) => {
            setCity(v === null ? null : { ...v, sortOrder: 0 });
            criteria({ cityId: v?.id ?? null });
          }}
        />
        {occupation ? (
          <Button
            variant="tertiary"
            label={referentialLabel(occupation, language) + " ×"}
            onPress={() => {
              setOccupation(null);
              criteria({ occupationId: null });
            }}
          />
        ) : null}
        <SearchPicker
          label={t("jobs.filters.occupationSearch")}
          query={occupationSearch.query}
          onQuery={occupationSearch.setQuery}
          results={occupationSearch.results}
          onPick={(v) => {
            setOccupation(v);
            criteria({ occupationId: v.id });
            occupationSearch.setQuery("");
          }}
          language={language}
        />
        {skills.map((s) => (
          <Button
            key={s.id}
            variant="tertiary"
            label={referentialLabel(s, language) + " ×"}
            onPress={() => {
              setSkills((v) => v.filter((i) => i.id !== s.id));
              criteria({ skillIds: form.criteria.skillIds.filter((id) => id !== s.id) });
            }}
          />
        ))}
        {form.criteria.skillIds.length < 10 ? (
          <SearchPicker
            label={t("speedMeetings.editor.skillSearch")}
            query={skillSearch.query}
            onQuery={skillSearch.setQuery}
            results={
              skillSearch.results?.filter((v) => !form.criteria.skillIds.includes(v.id)) ?? null
            }
            onPick={(v) => {
              setSkills((s) => [...s, v]);
              criteria({ skillIds: [...form.criteria.skillIds, v.id] });
              skillSearch.setQuery("");
            }}
            language={language}
          />
        ) : null}
        {occupationSearch.failed || skillSearch.failed ? (
          <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText>
        ) : null}
        <Input
          label={t("speedMeetings.editor.minExperience")}
          keyboardType="number-pad"
          value={
            form.criteria.minExperienceYears === null
              ? ""
              : String(form.criteria.minExperienceYears)
          }
          onChangeText={(v) => criteria({ minExperienceYears: v === "" ? null : Number(v) })}
          maxLength={2}
        />
        <Input
          label={t("campaigns.availableBy")}
          placeholder="AAAA-MM-JJ"
          value={form.criteria.availableBy ?? ""}
          onChangeText={(v) => criteria({ availableBy: v || null })}
          maxLength={10}
        />
        <ChoiceChips
          options={["", ...contracts.map((c) => c.id)]}
          selected={[form.criteria.contractTypeId ?? ""]}
          labelOf={(id) => {
            const c = contracts.find((v) => v.id === id);
            return c ? referentialLabel(c, language) : t("speedMeetings.detail.any");
          }}
          onToggle={(id) => criteria({ contractTypeId: id || null })}
        />
      </Card>
      {error ? <AppText tone="danger">{error}</AppText> : null}
      <Button loading={busy} disabled={busy} label={t("common.save")} onPress={() => void save()} />
    </Screen>
  );
}

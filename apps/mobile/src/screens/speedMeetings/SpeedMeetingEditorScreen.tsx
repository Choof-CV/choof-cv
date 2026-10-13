import { createSingleFlight } from "../../services/singleFlight.ts";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import {
  AppText,
  Button,
  Card,
  Checkbox,
  ErrorState,
  Input,
  Loading,
  Screen,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import { localDate } from "../../services/recruiter/recruiter.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import {
  describeSpeedMeetingError,
  markSpeedMeetingsChanged,
  SPEED_MEETING_ACCESS,
  SPEED_MEETING_MODES,
  type SpeedMeetingErrorKey,
  type SpeedMeetingField,
  type SpeedMeetingForm,
  type SpeedMeetingFormError,
  speedMeetingFormFrom,
  speedMeetingsApi,
  slotCount,
  toSpeedMeetingInput,
  validateSpeedMeetingForm,
} from "../../services/speedMeetings/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { ChoiceChips, CityPicker } from "../candidate/ProfileFields.tsx";
import { jobStyles, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { Tag } from "../candidate/sections/SectionParts.tsx";
import { SearchPicker, useSearch } from "../recruiter/RecruiterJobEditorScreen.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "SpeedMeetingEditor">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: SpeedMeetingErrorKey }
  | { status: "ready"; regions: ReferentialItem[] };

/**
 * Création (brouillon) ou modification d'un Speed Meeting (CDC §9.4 « Création ») : poste, ville, mode présentiel
 * ou distant (lien de visio), accès, urgence, date et horaires (heure du Maroc), durée des entretiens, places
 * (une par créneau), critères (métier, région, expérience, compétences, disponibilité), portée de l'alerte.
 */
export function SpeedMeetingEditorScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const meetingId = route.params.speedMeetingId;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<SpeedMeetingForm>(speedMeetingFormFrom(null));
  const [errors, setErrors] = useState<Partial<Record<SpeedMeetingField, SpeedMeetingFormError>>>(
    {},
  );
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<SpeedMeetingErrorKey | null>(null);

  const occupationSearch = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.occupations(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
      },
      [token],
    ),
  );
  const skillSearch = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.skills(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
      },
      [token],
    ),
  );

  const fetchAll = useCallback(async () => {
    setLoad({ status: "loading" });
    const [regions, meeting] = await Promise.all([
      referentialsApi.regions(token),
      meetingId === undefined ? Promise.resolve(null) : speedMeetingsApi.get(token, meetingId),
    ]);
    if (meeting !== null && !meeting.ok) {
      const view = describeSpeedMeetingError(meeting.error);
      if (view.sessionExpired) onSessionExpired();
      setLoad({ status: "error", key: view.key });
      return;
    }
    if (!regions.ok) {
      const view = describeSpeedMeetingError(regions.error);
      if (view.sessionExpired) onSessionExpired();
      setLoad({ status: "error", key: view.key });
      return;
    }
    setForm(speedMeetingFormFrom(meeting === null ? null : meeting.data.speedMeeting));
    setLoad({ status: "ready", regions: regions.data.items });
  }, [token, meetingId, onSessionExpired]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen>
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }

  const edit = (patch: Partial<SpeedMeetingForm>) =>
    setForm((current) => ({ ...current, ...patch }));
  const errorOf = (field: SpeedMeetingField) => {
    const key = errors[field];
    return key === undefined ? undefined : t(key);
  };
  const slots = slotCount(form);

  const save = async () =>
    mutation.current.run(async () => {
      const found = validateSpeedMeetingForm(form, localDate(new Date().toISOString()));
      setErrors(found);
      if (Object.keys(found).length > 0) {
        setSaveError("speedMeetings.errors.invalidForm");
        return;
      }
      setSaving(true);
      setSaveError(null);
      const input = toSpeedMeetingInput(form);
      const result =
        meetingId === undefined
          ? await speedMeetingsApi.create(token, input)
          : await speedMeetingsApi.update(token, meetingId, input);
      setSaving(false);
      if (!result.ok) {
        const view = describeSpeedMeetingError(result.error);
        if (view.sessionExpired) onSessionExpired();
        setSaveError(view.key);
        return;
      }
      markSpeedMeetingsChanged();
      navigation.replace("RecruiterSpeedMeeting", { speedMeetingId: result.data.speedMeeting.id });
    });

  return (
    <Screen>
      {occupationSearch.failed || skillSearch.failed ? (
        <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText>
      ) : null}
      <Card
        title={
          meetingId === undefined
            ? t("speedMeetings.editor.createTitle")
            : t("speedMeetings.editor.editTitle")
        }
      >
        <Input
          label={t("speedMeetings.editor.title")}
          value={form.title}
          onChangeText={(title) => edit({ title })}
          maxLength={120}
          error={errorOf("title")}
        />
        <Input
          label={t("speedMeetings.editor.description")}
          value={form.description}
          onChangeText={(description) => edit({ description })}
          multiline
          maxLength={3000}
          error={errorOf("description")}
        />
        <Checkbox
          label={t("speedMeetings.editor.urgent")}
          checked={form.urgent}
          onChange={(urgent) => edit({ urgent })}
        />
        <AppText variant="label">{t("speedMeetings.editor.access")}</AppText>
        <ChoiceChips
          options={SPEED_MEETING_ACCESS}
          selected={[form.access]}
          onToggle={(access) => edit({ access })}
          labelOf={(access) => t(`speedMeetings.access.${access}`)}
        />
      </Card>

      <Card title={t("speedMeetings.editor.when")}>
        <CityPicker
          browse
          token={token}
          language={language}
          value={form.city}
          onChange={(city) => edit({ city })}
          error={errorOf("city")}
        />
        <AppText variant="label">{t("speedMeetings.editor.mode")}</AppText>
        <ChoiceChips
          options={SPEED_MEETING_MODES}
          selected={[form.mode]}
          onToggle={(mode) => edit({ mode })}
          labelOf={(mode) => t(`speedMeetings.mode.${mode}`)}
        />
        {form.mode === "REMOTE" ? (
          <Input
            label={t("speedMeetings.editor.visioUrl")}
            value={form.visioUrl}
            onChangeText={(visioUrl) => edit({ visioUrl })}
            autoCapitalize="none"
            keyboardType="url"
            maxLength={500}
            error={errorOf("visioUrl")}
          />
        ) : null}
        <Input
          label={t("speedMeetings.editor.address")}
          value={form.address}
          onChangeText={(address) => edit({ address })}
          maxLength={200}
          error={errorOf("address")}
        />
        <Input
          label={t("speedMeetings.editor.date")}
          value={form.date}
          onChangeText={(date) => edit({ date })}
          placeholder="AAAA-MM-JJ"
          maxLength={10}
          error={errorOf("date")}
        />
        <View style={jobStyles.actions}>
          <Input
            label={t("speedMeetings.editor.startTime")}
            value={form.startTime}
            onChangeText={(startTime) => edit({ startTime })}
            placeholder="HH:MM"
            maxLength={5}
            error={errorOf("startTime")}
          />
          <Input
            label={t("speedMeetings.editor.endTime")}
            value={form.endTime}
            onChangeText={(endTime) => edit({ endTime })}
            placeholder="HH:MM"
            maxLength={5}
            error={errorOf("endTime")}
          />
        </View>
        <Input
          label={t("speedMeetings.editor.interviewMinutes")}
          value={form.interviewMinutes}
          onChangeText={(interviewMinutes) => edit({ interviewMinutes })}
          keyboardType="number-pad"
          maxLength={2}
          error={errorOf("interviewMinutes")}
        />
        <Input
          label={t("speedMeetings.editor.places")}
          value={form.places}
          onChangeText={(places) => edit({ places })}
          keyboardType="number-pad"
          maxLength={3}
          error={errorOf("places")}
        />
        <AppText variant="caption" tone="muted">
          {t("speedMeetings.editor.slots", { count: slots })}
        </AppText>
      </Card>

      <Card title={t("speedMeetings.editor.criteria")}>
        <AppText variant="caption" tone="muted">
          {t("speedMeetings.editor.criteriaHint")}
        </AppText>
        <AppText variant="label">{t("jobs.detail.occupation")}</AppText>
        {form.occupation === null ? (
          <AppText tone="muted">{t("speedMeetings.detail.any")}</AppText>
        ) : (
          <View style={jobStyles.actions}>
            <Tag
              label={referentialLabel(form.occupation, language)}
              removeLabel={t("recruiter.editor.remove")}
              onRemove={() => edit({ occupation: null })}
            />
          </View>
        )}
        <SearchPicker
          label={t("jobs.filters.occupationSearch")}
          query={occupationSearch.query}
          onQuery={occupationSearch.setQuery}
          results={occupationSearch.results}
          onPick={(occupation) => edit({ occupation })}
          language={language}
        />
        <AppText variant="label">{t("speedMeetings.detail.region")}</AppText>
        <ChoiceChips
          options={["", ...load.regions.map((item) => item.id)]}
          selected={[form.regionId ?? ""]}
          onToggle={(id) => edit({ regionId: id === "" ? null : id })}
          labelOf={(id) => {
            const item = load.regions.find((region) => region.id === id);
            return item === undefined
              ? t("speedMeetings.detail.any")
              : referentialLabel(item, language);
          }}
        />
        <Input
          label={t("speedMeetings.editor.minExperience")}
          value={form.minExperienceYears}
          onChangeText={(minExperienceYears) => edit({ minExperienceYears })}
          keyboardType="number-pad"
          maxLength={2}
          error={errorOf("minExperienceYears")}
        />
        <AppText variant="label">{t("jobs.detail.skills")}</AppText>
        <View style={jobStyles.actions}>
          {form.skills.map((skill) => (
            <Tag
              key={skill.id}
              label={referentialLabel(skill, language)}
              removeLabel={t("recruiter.editor.remove")}
              onRemove={() => edit({ skills: form.skills.filter((item) => item.id !== skill.id) })}
            />
          ))}
        </View>
        {form.skills.length >= 10 ? null : (
          <SearchPicker
            label={t("speedMeetings.editor.skillSearch")}
            query={skillSearch.query}
            onQuery={skillSearch.setQuery}
            results={
              skillSearch.results?.filter(
                (item) => !form.skills.some((skill) => skill.id === item.id),
              ) ?? null
            }
            onPick={(skill) => edit({ skills: [...form.skills, skill] })}
            language={language}
          />
        )}
        <Checkbox
          label={t("speedMeetings.editor.availableByEvent")}
          checked={form.availableByEvent}
          onChange={(availableByEvent) => edit({ availableByEvent })}
        />
        {form.urgent ? (
          <Input
            label={t("speedMeetings.editor.alertReach")}
            value={form.alertReach}
            onChangeText={(alertReach) => edit({ alertReach })}
            keyboardType="number-pad"
            maxLength={4}
            error={errorOf("alertReach")}
          />
        ) : null}
      </Card>

      {saveError === null ? null : <AppText tone="danger">{t(saveError)}</AppText>}
      <Button label={t("speedMeetings.editor.save")} loading={saving} onPress={() => void save()} />
    </Screen>
  );
}

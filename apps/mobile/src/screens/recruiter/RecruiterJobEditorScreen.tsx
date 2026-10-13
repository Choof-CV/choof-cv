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
import type { Language } from "../../i18n/languages.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { LanguageLevel } from "../../services/jobs/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import {
  describeRecruiterError,
  type FormErrorKey,
  type JobField,
  type JobForm,
  jobFormFromJob,
  markRecruiterChanged,
  recruiterApi,
  type RecruiterErrorKey,
  toJobInput,
  validateJobForm,
} from "../../services/recruiter/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { ChoiceChips, CityPicker } from "../candidate/ProfileFields.tsx";
import { jobStyles, useCandidateSession } from "../candidate/jobs/JobParts.tsx";
import { localDate } from "../../services/recruiter/recruiter.ts";
import { Tag } from "../candidate/sections/SectionParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterJobEditor">;
type Load =
  | { status: "loading" }
  | { status: "error"; key: RecruiterErrorKey }
  | {
      status: "ready";
      contracts: ReferentialItem[];
      languages: ReferentialItem[];
      educationLevels: ReferentialItem[];
    };

const LEVELS: readonly LanguageLevel[] = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"];

/** Recherche serveur dans un référentiel (2 lettres au moins, une requête par pause de saisie). */
export function useSearch(search: (q: string) => Promise<ReferentialItem[]>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const term = query.trim();
  useEffect(() => {
    setFailed(false);
    if (term.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void search(term)
        .then((items) => {
          if (!cancelled) setResults(items);
        })
        .catch(() => {
          if (!cancelled) {
            setResults(null);
            setFailed(true);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, search]);
  return { query, setQuery, results, failed };
}

/** Choix dans un référentiel par recherche (métier, compétence). */
export function SearchPicker({
  label,
  results,
  query,
  onQuery,
  onPick,
  language,
}: {
  label: string;
  results: ReferentialItem[] | null;
  query: string;
  onQuery: (value: string) => void;
  onPick: (item: ReferentialItem) => void;
  language: Language;
}) {
  const { t } = useTranslation();
  return (
    <View style={jobStyles.block}>
      <Input
        label={label}
        value={query}
        onChangeText={onQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {results === null ? null : results.length === 0 ? (
        <AppText variant="caption" tone="muted">
          {t("jobs.filters.noResults")}
        </AppText>
      ) : (
        <View style={jobStyles.actions}>
          {results.map((item) => (
            <Button
              key={item.id}
              label={referentialLabel(item, language)}
              variant="secondary"
              onPress={() => {
                onPick(item);
                onQuery("");
              }}
            />
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * Création (brouillon) ou modification d'une offre (CDC §7.4) : intitulé, description, missions, métier, ville,
 * type de contrat, expérience, télétravail, mobilité, date limite, date de prise de poste et niveau de formation
 * (critères du matching, §8), critères obligatoires et souhaités (compétences, langues). Le statut change par les actions du détail de l'offre.
 */
export function RecruiterJobEditorScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const jobId = route.params.jobId;
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<JobForm>(jobFormFromJob(null));
  const [errors, setErrors] = useState<Partial<Record<JobField, FormErrorKey>>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<RecruiterErrorKey | null>(null);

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
    const [contracts, languages, educationLevels, job] = await Promise.all([
      referentialsApi.contractTypes(token),
      referentialsApi.languages(token),
      referentialsApi.educationLevels(token),
      jobId === undefined ? Promise.resolve(null) : recruiterApi.job(token, jobId),
    ]);
    if (job !== null && !job.ok) {
      const view = describeRecruiterError(job.error);
      if (view.sessionExpired) onSessionExpired();
      setLoad({ status: "error", key: view.key });
      return;
    }
    const referenceFailure = [contracts, languages, educationLevels].find((result) => !result.ok);
    if (referenceFailure !== undefined && !referenceFailure.ok) {
      const view = describeRecruiterError(referenceFailure.error);
      if (view.sessionExpired) onSessionExpired();
      setLoad({ status: "error", key: view.key });
      return;
    }
    setForm(jobFormFromJob(job === null ? null : job.data.job));
    setLoad({
      status: "ready",
      contracts: contracts.ok ? contracts.data.items : [],
      languages: languages.ok ? languages.data.items : [],
      educationLevels: educationLevels.ok ? educationLevels.data.items : [],
    });
  }, [token, jobId, onSessionExpired]);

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
  const { contracts, languages, educationLevels } = load;

  const edit = (patch: Partial<JobForm>) => setForm((current) => ({ ...current, ...patch }));
  const errorOf = (field: JobField) => {
    const key = errors[field];
    return key === undefined ? undefined : t(key);
  };

  const save = async () =>
    mutation.current.run(async () => {
      const found = validateJobForm(form, localDate(new Date().toISOString()));
      setErrors(found);
      if (Object.keys(found).length > 0) {
        setSaveError("recruiter.errors.invalidForm");
        return;
      }
      setSaving(true);
      setSaveError(null);
      const input = toJobInput(form);
      const result =
        jobId === undefined
          ? await recruiterApi.createJob(token, input)
          : await recruiterApi.updateJob(token, jobId, input);
      setSaving(false);
      if (!result.ok) {
        const view = describeRecruiterError(result.error);
        if (view.sessionExpired) onSessionExpired();
        setSaveError(view.key);
        return;
      }
      markRecruiterChanged();
      navigation.replace("RecruiterJobDetail", { jobId: result.data.job.id });
    });

  const chosenSkills = new Set(form.skills.map((item) => item.skill.id));
  const chosenLanguages = new Set(form.languages.map((item) => item.language.id));

  return (
    <Screen>
      <Card
        title={
          jobId === undefined ? t("recruiter.editor.createTitle") : t("recruiter.editor.editTitle")
        }
      >
        {occupationSearch.failed || skillSearch.failed ? (
          <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText>
        ) : null}
        <Input
          label={t("recruiter.editor.title")}
          value={form.title}
          onChangeText={(title) => edit({ title })}
          maxLength={120}
          error={errorOf("title")}
        />
        <Input
          label={t("recruiter.editor.description")}
          value={form.description}
          onChangeText={(description) => edit({ description })}
          multiline
          maxLength={5000}
          error={errorOf("description")}
        />
        <Input
          label={t("recruiter.editor.missions")}
          value={form.missions}
          onChangeText={(missions) => edit({ missions })}
          multiline
          maxLength={5000}
          error={errorOf("missions")}
        />
      </Card>

      <Card title={t("recruiter.editor.criteria")}>
        <AppText variant="caption" tone="muted">
          {t("recruiter.editor.publishHint")}
        </AppText>
        <AppText variant="label">{t("jobs.detail.occupation")}</AppText>
        {form.occupation === null ? (
          <AppText tone="muted">{t("jobs.detail.notSpecified")}</AppText>
        ) : (
          <View style={jobStyles.actions}>
            <Tag
              label={referentialLabel(form.occupation, language)}
              removeLabel={t("jobs.filters.occupationRemove")}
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
        <CityPicker
          token={token}
          language={language}
          value={form.city}
          onChange={(city) => edit({ city })}
        />
        <AppText variant="label">{t("jobs.detail.contract")}</AppText>
        <ChoiceChips
          options={["", ...contracts.map((item) => item.id)]}
          selected={[form.contractTypeId ?? ""]}
          onToggle={(id) => edit({ contractTypeId: id === "" ? null : id })}
          labelOf={(id) => {
            const item = contracts.find((contract) => contract.id === id);
            return item === undefined
              ? t("jobs.detail.notSpecified")
              : referentialLabel(item, language);
          }}
        />
        <Input
          label={t("recruiter.editor.experience")}
          value={form.experience}
          onChangeText={(experience) => edit({ experience })}
          keyboardType="number-pad"
          maxLength={2}
          error={errorOf("experience")}
        />
        <Checkbox
          label={t("recruiter.editor.remote")}
          checked={form.remotePossible}
          onChange={(remotePossible) => edit({ remotePossible })}
        />
        <Checkbox
          label={t("recruiter.editor.mobility")}
          checked={form.requiresMobility}
          onChange={(requiresMobility) => edit({ requiresMobility })}
        />
        <Input
          label={t("recruiter.editor.closesAt")}
          value={form.closesAt}
          onChangeText={(closesAt) => edit({ closesAt })}
          placeholder="AAAA-MM-JJ"
          maxLength={10}
          error={errorOf("closesAt")}
        />
        <Input
          label={t("recruiter.editor.startDate")}
          value={form.startDate}
          onChangeText={(startDate) => edit({ startDate })}
          placeholder="AAAA-MM-JJ"
          maxLength={10}
          error={errorOf("startDate")}
        />
        <AppText variant="label">{t("recruiter.editor.educationLevel")}</AppText>
        <ChoiceChips
          options={["", ...educationLevels.map((item) => item.id)]}
          selected={[form.educationLevelId ?? ""]}
          onToggle={(id) => edit({ educationLevelId: id === "" ? null : id })}
          labelOf={(id) => {
            const item = educationLevels.find((level) => level.id === id);
            return item === undefined
              ? t("jobs.detail.notSpecified")
              : referentialLabel(item, language);
          }}
        />
        <AppText variant="caption" tone="muted">
          {t("recruiter.editor.matchingHint")}
        </AppText>
      </Card>

      <Card title={t("jobs.detail.skills")}>
        {form.skills.map((item, index) => (
          <View key={item.skill.id} style={jobStyles.actions}>
            <Tag
              label={referentialLabel(item.skill, language)}
              removeLabel={t("recruiter.editor.remove")}
              onRemove={() => edit({ skills: form.skills.filter((_, i) => i !== index) })}
            />
            <Button
              label={item.required ? t("jobs.detail.required") : t("jobs.detail.preferred")}
              variant="secondary"
              selected={item.required}
              onPress={() =>
                edit({
                  skills: form.skills.map((skill, i) =>
                    i === index ? { ...skill, required: !skill.required } : skill,
                  ),
                })
              }
            />
          </View>
        ))}
        <SearchPicker
          label={t("videoCv.fields.skillSearch")}
          query={skillSearch.query}
          onQuery={skillSearch.setQuery}
          results={skillSearch.results?.filter((item) => !chosenSkills.has(item.id)) ?? null}
          onPick={(skill) => edit({ skills: [...form.skills, { skill, required: true }] })}
          language={language}
        />
      </Card>

      <Card title={t("jobs.detail.languages")}>
        {form.languages.map((item, index) => (
          <View key={item.language.id} style={jobStyles.block}>
            <Tag
              label={referentialLabel(item.language, language)}
              removeLabel={t("recruiter.editor.remove")}
              onRemove={() => edit({ languages: form.languages.filter((_, i) => i !== index) })}
            />
            <ChoiceChips
              options={["", ...LEVELS]}
              selected={[item.minLevel ?? ""]}
              onToggle={(level) =>
                edit({
                  languages: form.languages.map((entry, i) =>
                    i === index ? { ...entry, minLevel: level === "" ? null : level } : entry,
                  ),
                })
              }
              labelOf={(level) =>
                level === ""
                  ? t("recruiter.editor.anyLevel")
                  : t(`sections.languages.levels.${level}`)
              }
            />
            <Checkbox
              label={t("jobs.detail.required")}
              checked={item.required}
              onChange={(required) =>
                edit({
                  languages: form.languages.map((entry, i) =>
                    i === index ? { ...entry, required } : entry,
                  ),
                })
              }
            />
          </View>
        ))}
        <View style={jobStyles.actions}>
          {languages
            .filter((item) => !chosenLanguages.has(item.id))
            .map((item) => (
              <Button
                key={item.id}
                label={`+ ${referentialLabel(item, language)}`}
                variant="secondary"
                onPress={() =>
                  edit({
                    languages: [
                      ...form.languages,
                      { language: item, minLevel: null, required: false },
                    ],
                  })
                }
              />
            ))}
        </View>
      </Card>

      {saveError === null ? null : (
        <AppText tone="danger" accessibilityRole="alert">
          {t(saveError)}
        </AppText>
      )}
      <Button label={t("recruiter.editor.save")} loading={saving} onPress={() => void save()} />
    </Screen>
  );
}

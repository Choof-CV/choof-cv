import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, ErrorState, Input, Loading } from "../../../components/index.ts";
import {
  describeSectionError,
  EDUCATION_KINDS,
  type Education,
  type EducationErrors,
  type EducationField,
  type EducationForm,
  educationFormFrom,
  EMPTY_EDUCATION,
  sectionsApi,
  type SectionErrorKey,
  toEducationInput,
  validateEducationForm,
} from "../../../services/candidateSections/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import { ChoiceChips } from "../ProfileFields.tsx";
import {
  confirmDeletion,
  Feedback,
  ItemRow,
  type SectionProps,
  SectionStatus,
  sectionStyles,
  useSectionList,
} from "./SectionParts.tsx";

const FIELDS: readonly EducationField[] = [
  "kind",
  "title",
  "institution",
  "educationLevelId",
  "startYear",
  "endYear",
];

type Message = { key: SectionErrorKey | "sections.saved" | "sections.deleted"; ok: boolean };

/** Années d'une formation : « 2015 – 2018 », une seule année, ou rien si elles sont inconnues. */
function years(education: Education): string | null {
  const { startYear, endYear } = education;
  if (startYear !== null && endYear !== null && startYear !== endYear) {
    return `${String(startYear)} – ${String(endYear)}`;
  }
  const single = endYear ?? startYear;
  return single === null ? null : String(single);
}

/** Formations : diplômes et certifications (CDC §6.2), niveau du référentiel `education_levels`. */
export function EducationsSection({
  token,
  language,
  profileExists,
  onSessionExpired,
  onCount,
}: SectionProps) {
  const { t } = useTranslation();
  const fetch = useCallback(() => sectionsApi.educations.list(token), [token]);
  const { state, refresh, reload } = useSectionList<Education>(fetch, onSessionExpired, onCount);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<EducationForm>(EMPTY_EDUCATION);
  const [errors, setErrors] = useState<EducationErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  /** Niveaux d'études actifs : chargés une seule fois, à la première ouverture du formulaire. */
  const [levels, setLevels] = useState<ReferentialItem[] | null>(null);
  const [levelsError, setLevelsError] = useState<SectionErrorKey | null>(null);
  /** Niveau de la formation modifiée : reste affiché (et retirable) même s'il n'est plus actif. */
  const [currentLevel, setCurrentLevel] = useState<Education["educationLevel"]>(null);

  const loadLevels = async () => {
    if (levels !== null) return;
    setLevelsError(null);
    const result = await referentialsApi.educationLevels(token);
    if (result.ok) {
      setLevels(result.data.items);
      return;
    }
    const view = describeSectionError(result.error);
    if (view.sessionExpired) onSessionExpired();
    setLevelsError(view.key);
  };
  const open = (education: Education | null) => {
    setEditing(education === null ? null : education.id);
    setForm(education === null ? EMPTY_EDUCATION : educationFormFrom(education));
    setCurrentLevel(education?.educationLevel ?? null);
    setErrors({});
    setMessage(null);
    void loadLevels();
  };
  const edit = (patch: Partial<EducationForm>) => setForm((current) => ({ ...current, ...patch }));
  const fail = (error: Parameters<typeof describeSectionError>[0]) => {
    const view = describeSectionError(error, FIELDS);
    if (view.sessionExpired) onSessionExpired();
    if (view.key === "sections.errors.notFound") {
      setEditing(undefined);
      void refresh();
    }
    setErrors(view.fields);
    setMessage({ key: view.key, ok: false });
  };

  const save = async () => {
    const found = validateEducationForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setMessage({ key: "sections.errors.invalidForm", ok: false });
      return;
    }
    setBusy(true);
    const input = toEducationInput(form);
    const result =
      editing === null || editing === undefined
        ? await sectionsApi.educations.add(token, input)
        : await sectionsApi.educations.replace(token, editing, input);
    setBusy(false);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    setEditing(undefined);
    setMessage({ key: "sections.saved", ok: true });
    await refresh();
  };

  const remove = (education: Education) =>
    confirmDeletion(t, () => {
      void (async () => {
        setBusy(true);
        const result = await sectionsApi.educations.remove(token, education.id);
        setBusy(false);
        if (!result.ok) {
          fail(result.error);
          return;
        }
        setMessage({ key: "sections.deleted", ok: true });
        await refresh();
      })();
    });

  const error = (field: EducationField) => {
    const key = errors[field];
    return key === undefined ? undefined : t(key);
  };

  return (
    <Card
      title={t("sections.educations.title")}
      icon="grad"
      collapsible
      count={state.status === "ready" ? state.items.length : undefined}
    >
      {!profileExists ? (
        <AppText tone="muted">{t("sections.profileFirst")}</AppText>
      ) : state.status !== "ready" ? (
        <SectionStatus state={state} onRetry={() => void reload()} />
      ) : editing !== undefined ? (
        <View style={sectionStyles.form}>
          <AppText variant="label" accessibilityRole="header">
            {t(editing === null ? "sections.educations.addTitle" : "sections.educations.editTitle")}
          </AppText>
          <AppText variant="label">{t("sections.educations.fields.kind")}</AppText>
          <ChoiceChips
            options={EDUCATION_KINDS}
            selected={[form.kind]}
            onToggle={(kind) =>
              edit({ kind, educationLevelId: kind === "DEGREE" ? form.educationLevelId : null })
            }
            labelOf={(kind) => t(`sections.educations.kinds.${kind}`)}
          />
          <Input
            label={t("sections.educations.fields.title")}
            value={form.title}
            onChangeText={(title) => edit({ title })}
            maxLength={150}
            error={error("title")}
          />
          <Input
            label={t("sections.educations.fields.institution")}
            value={form.institution}
            onChangeText={(institution) => edit({ institution })}
            maxLength={150}
            error={error("institution")}
          />
          {form.kind !== "DEGREE" ? null : (
            <View style={sectionStyles.form}>
              <AppText variant="label">{t("sections.educations.fields.level")}</AppText>
              {levels === null && levelsError !== null ? (
                <ErrorState
                  title={t(levelsError)}
                  retryLabel={t("common.retry")}
                  onRetry={() => void loadLevels()}
                />
              ) : levels === null ? (
                <Loading label={t("sections.loading")} />
              ) : levels.length === 0 && currentLevel === null ? (
                <AppText tone="muted">{t("sections.educations.levelsEmpty")}</AppText>
              ) : (
                <ChoiceChips
                  options={[
                    ...levels.map((level) => level.id),
                    ...(currentLevel === null || levels.some((l) => l.id === currentLevel.id)
                      ? []
                      : [currentLevel.id]),
                  ]}
                  selected={form.educationLevelId === null ? [] : [form.educationLevelId]}
                  onToggle={(id) =>
                    edit({ educationLevelId: form.educationLevelId === id ? null : id })
                  }
                  labelOf={(id) => {
                    const level =
                      levels.find((item) => item.id === id) ??
                      (currentLevel?.id === id ? currentLevel : undefined);
                    return level === undefined ? "" : referentialLabel(level, language);
                  }}
                />
              )}
              {error("educationLevelId") === undefined ? null : (
                <AppText variant="caption" tone="danger">
                  {error("educationLevelId")}
                </AppText>
              )}
            </View>
          )}
          <Input
            label={t("sections.educations.fields.startYear")}
            placeholder={t("sections.educations.fields.yearPlaceholder")}
            value={form.startYear}
            onChangeText={(startYear) => edit({ startYear })}
            keyboardType="number-pad"
            maxLength={4}
            error={error("startYear")}
          />
          <Input
            label={t("sections.educations.fields.endYear")}
            placeholder={t("sections.educations.fields.yearPlaceholder")}
            value={form.endYear}
            onChangeText={(endYear) => edit({ endYear })}
            keyboardType="number-pad"
            maxLength={4}
            error={error("endYear")}
          />
          <Feedback message={message} />
          <View style={sectionStyles.actions}>
            <Button label={t("sections.save")} onPress={() => void save()} loading={busy} />
            <Button
              label={t("sections.cancel")}
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setEditing(undefined);
                setMessage(null);
              }}
            />
          </View>
        </View>
      ) : (
        <>
          {state.items.length === 0 ? (
            <AppText tone="muted">{t("sections.educations.empty")}</AppText>
          ) : (
            state.items.map((education) => {
              const period = years(education);
              return (
                <ItemRow key={education.id}>
                  <AppText variant="label">{education.title}</AppText>
                  <AppText tone="muted">
                    {education.educationLevel === null
                      ? t(`sections.educations.kinds.${education.kind}`)
                      : `${t(`sections.educations.kinds.${education.kind}`)} · ${referentialLabel(
                          education.educationLevel,
                          language,
                        )}`}
                  </AppText>
                  {education.institution === null ? null : (
                    <AppText>{education.institution}</AppText>
                  )}
                  {period === null ? null : (
                    <AppText variant="caption" tone="muted">
                      {period}
                    </AppText>
                  )}
                  <View style={sectionStyles.actions}>
                    <Button
                      label={t("sections.edit")}
                      variant="secondary"
                      disabled={busy}
                      accessibilityHint={education.title}
                      onPress={() => open(education)}
                    />
                    <Button
                      label={t("sections.delete")}
                      variant="secondary"
                      disabled={busy}
                      accessibilityHint={education.title}
                      onPress={() => remove(education)}
                    />
                  </View>
                </ItemRow>
              );
            })
          )}
          <Feedback message={message} />
          <Button label={t("sections.add")} disabled={busy} onPress={() => open(null)} />
        </>
      )}
    </Card>
  );
}

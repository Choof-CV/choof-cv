import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, Checkbox, Input } from "../../../components/index.ts";
import {
  describeSectionError,
  EMPTY_EXPERIENCE,
  type Experience,
  type ExperienceErrors,
  type ExperienceField,
  type ExperienceForm,
  experienceFormFrom,
  formatMonth,
  sectionsApi,
  type SectionErrorKey,
  toExperienceInput,
  validateExperienceForm,
} from "../../../services/candidateSections/index.ts";
import {
  confirmDeletion,
  Feedback,
  ItemRow,
  type SectionProps,
  SectionStatus,
  sectionStyles,
  useSectionList,
} from "./SectionParts.tsx";

const FIELDS: readonly ExperienceField[] = [
  "jobTitle",
  "companyName",
  "startMonth",
  "endMonth",
  "description",
];

type Message = { key: SectionErrorKey | "sections.saved" | "sections.deleted"; ok: boolean };

/** Expériences professionnelles (CDC §6.2 : postes, entreprises, dates, missions principales). */
export function ExperiencesSection({
  token,
  profileExists,
  onSessionExpired,
  onCount,
}: SectionProps) {
  const { t } = useTranslation();
  const fetch = useCallback(() => sectionsApi.experiences.list(token), [token]);
  const { state, refresh, reload } = useSectionList<Experience>(fetch, onSessionExpired, onCount);
  /** `undefined` : liste ; `null` : ajout ; identifiant : modification. */
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [form, setForm] = useState<ExperienceForm>(EMPTY_EXPERIENCE);
  const [errors, setErrors] = useState<ExperienceErrors>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const open = (experience: Experience | null) => {
    setEditing(experience === null ? null : experience.id);
    setForm(experience === null ? EMPTY_EXPERIENCE : experienceFormFrom(experience));
    setErrors({});
    setMessage(null);
  };
  const edit = (patch: Partial<ExperienceForm>) => setForm((current) => ({ ...current, ...patch }));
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
    const found = validateExperienceForm(form);
    setErrors(found);
    if (Object.keys(found).length > 0) {
      setMessage({ key: "sections.errors.invalidForm", ok: false });
      return;
    }
    setBusy(true);
    const input = toExperienceInput(form);
    const result =
      editing === null || editing === undefined
        ? await sectionsApi.experiences.add(token, input)
        : await sectionsApi.experiences.replace(token, editing, input);
    setBusy(false);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    setEditing(undefined);
    setMessage({ key: "sections.saved", ok: true });
    await refresh();
  };

  const remove = (experience: Experience) =>
    confirmDeletion(t, () => {
      void (async () => {
        setBusy(true);
        const result = await sectionsApi.experiences.remove(token, experience.id);
        setBusy(false);
        if (!result.ok) {
          fail(result.error);
          return;
        }
        setMessage({ key: "sections.deleted", ok: true });
        await refresh();
      })();
    });

  const error = (field: ExperienceField) => {
    const key = errors[field];
    return key === undefined ? undefined : t(key);
  };

  return (
    <Card
      title={t("sections.experiences.title")}
      icon="briefcase"
      collapsible
      defaultOpen
      count={state.status === "ready" ? state.items.length : undefined}
    >
      {!profileExists ? (
        <AppText tone="muted">{t("sections.profileFirst")}</AppText>
      ) : state.status !== "ready" ? (
        <SectionStatus state={state} onRetry={() => void reload()} />
      ) : editing !== undefined ? (
        <View style={sectionStyles.form}>
          <AppText variant="label" accessibilityRole="header">
            {t(
              editing === null ? "sections.experiences.addTitle" : "sections.experiences.editTitle",
            )}
          </AppText>
          <Input
            label={t("sections.experiences.fields.jobTitle")}
            value={form.jobTitle}
            onChangeText={(jobTitle) => edit({ jobTitle })}
            maxLength={120}
            error={error("jobTitle")}
          />
          <Input
            label={t("sections.experiences.fields.companyName")}
            value={form.companyName}
            onChangeText={(companyName) => edit({ companyName })}
            maxLength={120}
            error={error("companyName")}
          />
          <Input
            label={t("sections.experiences.fields.startMonth")}
            placeholder={t("sections.experiences.fields.monthPlaceholder")}
            value={form.startMonth}
            onChangeText={(startMonth) => edit({ startMonth })}
            keyboardType="numbers-and-punctuation"
            maxLength={7}
            error={error("startMonth")}
          />
          <Checkbox
            label={t("sections.experiences.fields.isCurrent")}
            checked={form.isCurrent}
            onChange={(isCurrent) => edit({ isCurrent })}
          />
          {form.isCurrent ? null : (
            <Input
              label={t("sections.experiences.fields.endMonth")}
              placeholder={t("sections.experiences.fields.monthPlaceholder")}
              value={form.endMonth}
              onChangeText={(endMonth) => edit({ endMonth })}
              keyboardType="numbers-and-punctuation"
              maxLength={7}
              error={error("endMonth")}
            />
          )}
          <Input
            label={t("sections.experiences.fields.description")}
            value={form.description}
            onChangeText={(description) => edit({ description })}
            multiline
            maxLength={2000}
            error={error("description")}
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
            <AppText tone="muted">{t("sections.experiences.empty")}</AppText>
          ) : (
            state.items.map((experience) => (
              <ItemRow key={experience.id}>
                <AppText variant="label">{experience.jobTitle}</AppText>
                {experience.companyName === null ? null : (
                  <AppText>{experience.companyName}</AppText>
                )}
                <AppText variant="caption" tone="muted">
                  {t("sections.experiences.period", {
                    start: formatMonth(experience.startMonth),
                    end:
                      experience.endMonth === null
                        ? t("sections.experiences.present")
                        : formatMonth(experience.endMonth),
                  })}
                </AppText>
                {experience.description === null ? null : (
                  <AppText numberOfLines={4}>{experience.description}</AppText>
                )}
                <View style={sectionStyles.actions}>
                  <Button
                    label={t("sections.edit")}
                    variant="secondary"
                    disabled={busy}
                    accessibilityHint={experience.jobTitle}
                    onPress={() => open(experience)}
                  />
                  <Button
                    label={t("sections.delete")}
                    variant="secondary"
                    disabled={busy}
                    accessibilityHint={experience.jobTitle}
                    onPress={() => remove(experience)}
                  />
                </View>
              </ItemRow>
            ))
          )}
          <Feedback message={message} />
          <Button label={t("sections.add")} disabled={busy} onPress={() => open(null)} />
        </>
      )}
    </Card>
  );
}

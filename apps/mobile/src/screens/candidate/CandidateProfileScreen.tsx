import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Screen,
} from "../../components/index.ts";
import {
  AVAILABILITIES,
  describeProfileError,
  formFromProfile,
  profileApi,
  toProfileInput,
  validateProfileForm,
  VISIBILITIES,
  WORK_TYPES,
  type CandidateProfile,
  type FieldErrors,
  type ProfileErrorView,
  type ProfileForm,
  type Visibility,
} from "../../services/candidateProfile/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { useSession } from "../../state/SessionProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { CvCard, PhotoCard } from "./media/ProfileMedia.tsx";
import { VideoCvCard } from "./video/VideoCvCard.tsx";
import { ChoiceChips, CityPicker } from "./ProfileFields.tsx";
import { EducationsSection } from "./sections/EducationsSection.tsx";
import { ExperiencesSection } from "./sections/ExperiencesSection.tsx";
import { LanguagesSection } from "./sections/LanguagesSection.tsx";
import { SkillsSection } from "./sections/SkillsSection.tsx";

type Load =
  | { status: "loading" }
  | { status: "error"; error: ProfileErrorView }
  | { status: "ready"; profile: CandidateProfile | null; regions: ReferentialItem[] };

/** Profil de base du candidat connecté (CDC §6.2) : consultation et modification. */
export function CandidateProfileScreen() {
  const { t } = useTranslation();
  const { state: session, signOut } = useSession();
  const { language } = useLanguage();
  const token = session.status === "signedIn" ? session.token : "";

  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<ProfileForm>(formFromProfile(null));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<ProfileErrorView | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const onSessionExpired = useCallback(() => {
    void signOut();
  }, [signOut]);

  const handleError = useCallback(
    (view: ProfileErrorView) => {
      if (view.sessionExpired) {
        void signOut();
      }
      return view;
    },
    [signOut],
  );

  const fetchAll = useCallback(async () => {
    setLoad({ status: "loading" });
    const [profile, regions] = await Promise.all([
      profileApi.get(token),
      referentialsApi.regions(token),
    ]);
    if (!profile.ok) {
      setLoad({ status: "error", error: handleError(describeProfileError(profile.error)) });
      return;
    }
    setForm(formFromProfile(profile.data.profile));
    setLoad({
      status: "ready",
      profile: profile.data.profile,
      regions: regions.ok ? regions.data.items : [],
    });
  }, [token, handleError]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const edit = (patch: Partial<ProfileForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setSaved(false);
  };
  const toggle = <T extends string>(list: readonly T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const save = async () => {
    const errors = validateProfileForm(form, new Date().toISOString().slice(0, 10));
    setFieldErrors(errors);
    setSaved(false);
    if (Object.keys(errors).length > 0 || form.visibility === null) {
      setSaveError({ key: "profile.errors.invalidForm", fields: errors, sessionExpired: false });
      return;
    }
    setSaving(true);
    setSaveError(null);
    const result = await profileApi.save(
      token,
      toProfileInput({ ...form, visibility: form.visibility }),
    );
    setSaving(false);
    if (result.ok) {
      setForm(formFromProfile(result.data.profile));
      setLoad((current) =>
        current.status === "ready" ? { ...current, profile: result.data.profile } : current,
      );
      setSaved(true);
      return;
    }
    const view = handleError(describeProfileError(result.error));
    setFieldErrors(view.fields);
    setSaveError(view);
  };

  if (load.status === "loading") {
    return <Loading fullScreen label={t("profile.loading")} />;
  }
  if (load.status === "error") {
    return (
      <Screen edges={["left", "right"]}>
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }

  const fieldError = (field: keyof FieldErrors) => {
    const key = fieldErrors[field];
    return key === undefined ? undefined : t(key);
  };
  const initials =
    `${form.firstName.trim().charAt(0)}${form.lastName.trim().charAt(0)}`.toUpperCase();

  return (
    <Screen edges={["left", "right"]}>
      {load.profile === null ? (
        <Card title={t("profile.emptyTitle")}>
          <AppText tone="muted">{t("profile.emptyBody")}</AppText>
        </Card>
      ) : (
        <Card>
          <AppText variant="subtitle" accessibilityRole="header">
            {`${load.profile.firstName} ${load.profile.lastName}`}
          </AppText>
          <AppText tone="muted">
            {load.profile.headline ?? t("profile.summaryHeadlineMissing")}
          </AppText>
          {load.profile.city === null ? null : (
            <AppText>{referentialLabel(load.profile.city, language)}</AppText>
          )}
          <AppText variant="caption" tone="muted">
            {t(`profile.visibility.${load.profile.visibility}`)}
          </AppText>
        </Card>
      )}

      <Card title={t("profile.sections.identity")}>
        <Input
          label={t("profile.fields.firstName")}
          value={form.firstName}
          onChangeText={(firstName) => edit({ firstName })}
          autoComplete="given-name"
          textContentType="givenName"
          maxLength={100}
          error={fieldError("firstName")}
        />
        <Input
          label={t("profile.fields.lastName")}
          value={form.lastName}
          onChangeText={(lastName) => edit({ lastName })}
          autoComplete="family-name"
          textContentType="familyName"
          maxLength={100}
          error={fieldError("lastName")}
        />
      </Card>

      {/* Lot 3.D : photo enregistrée immédiatement, indépendamment du bouton « Enregistrer ». */}
      <PhotoCard
        token={token}
        profileExists={load.profile !== null}
        initials={initials}
        onSessionExpired={onSessionExpired}
      />

      <Card title={t("profile.sections.headline")}>
        <Input
          label={t("profile.fields.headline")}
          placeholder={t("profile.fields.headlinePlaceholder")}
          value={form.headline}
          onChangeText={(headline) => edit({ headline })}
          maxLength={120}
          error={fieldError("headline")}
        />
      </Card>

      <Card title={t("profile.sections.location")}>
        <CityPicker
          token={token}
          language={language}
          value={form.city}
          onChange={(city) => edit({ city })}
          error={fieldError("cityId")}
        />
        <AppText variant="label">{t("profile.fields.mobility")}</AppText>
        {load.regions.length === 0 ? (
          <AppText tone="muted">{t("profile.regionsEmpty")}</AppText>
        ) : (
          <ChoiceChips
            options={load.regions.map((region) => region.id)}
            selected={form.mobilityRegionIds}
            onToggle={(id) => edit({ mobilityRegionIds: toggle(form.mobilityRegionIds, id) })}
            labelOf={(id) => {
              const region = load.regions.find((item) => item.id === id);
              return region === undefined ? id : referentialLabel(region, language);
            }}
          />
        )}
        {fieldError("mobilityRegionIds") === undefined ? null : (
          <AppText variant="caption" tone="danger">
            {fieldError("mobilityRegionIds")}
          </AppText>
        )}
      </Card>

      <Card title={t("profile.sections.availability")}>
        <ChoiceChips
          options={AVAILABILITIES}
          selected={form.availability === null ? [] : [form.availability]}
          onToggle={(availability) =>
            edit({ availability: form.availability === availability ? null : availability })
          }
          labelOf={(availability) => t(`profile.availability.${availability}`)}
        />
        {form.availability === "FROM_DATE" ? (
          <Input
            label={t("profile.fields.availableFrom")}
            placeholder={t("profile.fields.availableFromPlaceholder")}
            value={form.availableFrom}
            onChangeText={(availableFrom) => edit({ availableFrom })}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            error={fieldError("availableFrom")}
          />
        ) : null}
        <AppText variant="label">{t("profile.fields.workTypes")}</AppText>
        <ChoiceChips
          options={WORK_TYPES}
          selected={form.workTypes}
          onToggle={(workType) => edit({ workTypes: toggle(form.workTypes, workType) })}
          labelOf={(workType) => t(`profile.workTypes.${workType}`)}
        />
      </Card>

      <Card title={t("profile.sections.visibility")}>
        {VISIBILITIES.map((visibility: Visibility) => (
          <View key={visibility} style={styles.visibilityOption}>
            <Button
              label={t(`profile.visibility.${visibility}`)}
              variant="secondary"
              selected={form.visibility === visibility}
              onPress={() => edit({ visibility })}
            />
            <AppText variant="caption" tone="muted">
              {t(`profile.visibilityHints.${visibility}`)}
            </AppText>
          </View>
        ))}
        {fieldError("visibility") === undefined ? null : (
          <AppText variant="caption" tone="danger">
            {fieldError("visibility")}
          </AppText>
        )}
      </Card>

      {saveError === null ? null : (
        <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(saveError.key)}
        </AppText>
      )}
      {saved ? (
        <AppText tone="success" accessibilityLiveRegion="polite">
          {t("profile.saved")}
        </AppText>
      ) : null}
      <Button label={t("profile.save")} onPress={() => void save()} loading={saving} />

      {/* Lot 3.E : CV vidéo (§6.3), élément central du profil. */}
      <VideoCvCard
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />

      {/* Lot 3.C : rubriques enregistrées élément par élément, une fois le profil de base créé. */}
      <ExperiencesSection
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />
      <EducationsSection
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />
      <SkillsSection
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />
      <LanguagesSection
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />
      {/* Lot 3.D : CV PDF facultatif (§6.2 « Documents »). */}
      <CvCard
        token={token}
        language={language}
        profileExists={load.profile !== null}
        onSessionExpired={onSessionExpired}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  visibilityOption: {
    gap: spacing.xs,
  },
});

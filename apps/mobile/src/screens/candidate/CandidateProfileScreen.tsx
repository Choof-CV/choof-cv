import { createSingleFlight } from "../../services/singleFlight.ts";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Avatar,
  Badge,
  BottomSheet,
  Button,
  Card,
  ErrorState,
  Icon,
  IconButton,
  Input,
  LargeHeader,
  Loading,
  ProgressRing,
  Screen,
  useToast,
  type IconName,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  AVAILABILITIES,
  describeProfileError,
  formatProfileDate,
  formFromProfile,
  OPTIONAL_COMPLETION_ITEMS,
  profileApi,
  profileCompletion,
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
import type { VideoCvStatus } from "../../services/videoCv/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { useSession } from "../../state/SessionProvider.tsx";
import { colors, radius, spacing } from "../../theme/tokens.ts";
import { FactChip } from "./jobs/JobParts.tsx";
import { CvCard, PhotoCard } from "./media/ProfileMedia.tsx";
import { ChoiceChips, CityPicker } from "./ProfileFields.tsx";
import { EducationsSection } from "./sections/EducationsSection.tsx";
import { ExperiencesSection } from "./sections/ExperiencesSection.tsx";
import { LanguagesSection } from "./sections/LanguagesSection.tsx";
import { SkillsSection } from "./sections/SkillsSection.tsx";
import { VideoCvCard } from "./video/VideoCvCard.tsx";
import { SearchPreferencesCard } from "./SearchPreferencesCard.tsx";

type Load =
  | { status: "loading" }
  | { status: "error"; error: ProfileErrorView }
  | { status: "ready"; profile: CandidateProfile | null; regions: ReferentialItem[] };

const VISIBILITY_ICONS: Record<Visibility, IconName> = {
  VISIBLE: "eye",
  ON_APPLICATION_ONLY: "send",
  HIDDEN: "eyeOff",
};

/**
 * Profil du candidat connecté (CDC §6.2, §6.3) : identité et disponibilité en tête, CV vidéo mis en avant,
 * progression du profil, visibilité réglable en un geste (§5), rubriques repliables.
 */
/** Étapes de complétion affichées à la fois (les suivantes apparaissent quand celles-ci sont faites). */
const NEXT_STEPS = 3;

export function CandidateProfileScreen() {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { state: session, signOut } = useSession();
  const { language } = useLanguage();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useToast();
  const token = session.status === "signedIn" ? session.token : "";

  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<ProfileForm>(formFromProfile(null));
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [saveError, setSaveError] = useState<ProfileErrorView | null>(null);
  const [saving, setSaving] = useState(false);
  const [visibilitySheet, setVisibilitySheet] = useState(false);
  const [visibilitySaving, setVisibilitySaving] = useState<Visibility | null>(null);
  // Données des rubriques, remontées une fois chargées (indicateur de complétion).
  const [videoPublished, setVideoPublished] = useState<boolean | undefined>(undefined);
  const [photo, setPhoto] = useState<boolean | undefined>(undefined);
  const [cv, setCv] = useState<boolean | undefined>(undefined);
  const [experiences, setExperiences] = useState<number | undefined>(undefined);
  const [educations, setEducations] = useState<number | undefined>(undefined);
  const [skills, setSkills] = useState<number | undefined>(undefined);
  const [languages, setLanguages] = useState<number | undefined>(undefined);

  const onSessionExpired = useCallback(() => {
    void signOut("expired");
  }, [signOut]);
  const onVideoStatus = useCallback((status: VideoCvStatus | null) => {
    setVideoPublished(status === "PUBLISHED");
  }, []);

  const handleError = useCallback(
    (view: ProfileErrorView) => {
      if (view.sessionExpired) {
        void signOut("expired");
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
    if (!regions.ok) {
      setLoad({ status: "error", error: handleError(describeProfileError(regions.error)) });
      return;
    }
    setForm(formFromProfile(profile.data.profile));
    setLoad({
      status: "ready",
      profile: profile.data.profile,
      regions: regions.data.items,
    });
  }, [token, handleError]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  const settingsButton = (
    <IconButton
      icon="gear"
      variant="tinted"
      label={t("navigation.settings")}
      onPress={() => navigation.navigate("Settings")}
    />
  );

  if (load.status === "loading") {
    return <Loading fullScreen label={t("profile.loading")} />;
  }
  if (load.status === "error") {
    return (
      <Screen edges={["left", "right"]}>
        <LargeHeader bleed title={t("navigation.tabs.profile")} right={settingsButton} />
        <ErrorState
          title={t(load.error.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }

  const profile = load.profile;
  const edit = (patch: Partial<ProfileForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  };
  const toggle = <T extends string>(list: readonly T[], value: T) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const applySaved = (saved: CandidateProfile) => {
    setLoad((current) => (current.status === "ready" ? { ...current, profile: saved } : current));
  };

  const save = async () =>
    mutation.current.run(async () => {
      const errors = validateProfileForm(form, new Date().toISOString().slice(0, 10));
      setFieldErrors(errors);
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
        applySaved(result.data.profile);
        showToast(t("profile.saved"));
        return;
      }
      const view = handleError(describeProfileError(result.error));
      setFieldErrors(view.fields);
      setSaveError(view);
    });

  // Visibilité : enregistrée aussitôt, à partir du profil enregistré (jamais des saisies en cours).
  const changeVisibility = async (visibility: Visibility) =>
    mutation.current.run(async () => {
      if (profile === null || visibility === profile.visibility) {
        setVisibilitySheet(false);
        return;
      }
      setVisibilitySaving(visibility);
      const result = await profileApi.save(
        token,
        toProfileInput({ ...formFromProfile(profile), visibility }),
      );
      setVisibilitySaving(null);
      if (!result.ok) {
        const view = handleError(describeProfileError(result.error));
        showToast(t(view.key), { icon: "alert" });
        return;
      }
      applySaved(result.data.profile);
      setForm((current) => ({ ...current, visibility: result.data.profile.visibility }));
      setVisibilitySheet(false);
      showToast(t("profile.visibilitySaved"));
    });

  const fieldError = (field: keyof FieldErrors) => {
    const key = fieldErrors[field];
    return key === undefined ? undefined : t(key);
  };
  const name = profile === null ? "" : `${profile.firstName} ${profile.lastName}`;
  const initials =
    `${form.firstName.trim().charAt(0)}${form.lastName.trim().charAt(0)}`.toUpperCase();
  const completion = profileCompletion({
    profile,
    videoPublished,
    photo,
    cv,
    counts: { experiences, educations, skills, languages },
  });
  const percent = Math.round(completion.value * 100);

  return (
    <Screen edges={["left", "right"]}>
      <LargeHeader bleed title={t("navigation.tabs.profile")} right={settingsButton} />

      {profile === null ? (
        <Card title={t("profile.emptyTitle")} icon="user">
          <AppText tone="muted">{t("profile.emptyBody")}</AppText>
        </Card>
      ) : (
        <Card style={styles.hero}>
          <Avatar name={name} size={88} />
          <AppText variant="h2" style={styles.center}>
            {name}
          </AppText>
          <AppText
            tone={profile.headline === null ? "muted" : "default"}
            style={[styles.center, styles.headline]}
          >
            {profile.headline ?? t("profile.summaryHeadlineMissing")}
          </AppText>
          {profile.city === null ? null : (
            <FactChip icon="mapPin" label={referentialLabel(profile.city, language)} />
          )}
          {profile.availability === null ? null : (
            <Badge
              label={
                profile.availability === "IMMEDIATE"
                  ? t("profile.availableNow")
                  : t("profile.availableFrom", {
                      date: formatProfileDate(profile.availableFrom ?? ""),
                    })
              }
              tone={profile.availability === "IMMEDIATE" ? "accent" : "neutral"}
              style={styles.selfCenter}
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${t("profile.sections.visibility")} : ${t(`profile.visibility.${profile.visibility}`)}`}
            onPress={() => setVisibilitySheet(true)}
            style={({ pressed }) => [styles.visibility, pressed && styles.visibilityPressed]}
          >
            <Icon name={VISIBILITY_ICONS[profile.visibility]} size={16} color={colors.text} />
            <AppText variant="label" style={styles.visibilityText}>
              {t(`profile.visibility.${profile.visibility}`)}
            </AppText>
            <Icon name="chevronRight" size={16} color={colors.textSecondary} flipRtl />
          </Pressable>
        </Card>
      )}

      {profile === null ? null : (
        <Card padded={false}>
          <View style={styles.completion}>
            <ProgressRing
              value={completion.value}
              label={t("profile.completion.title", { percent })}
            />
            <View style={styles.flex}>
              <AppText variant="label" style={styles.completionTitle}>
                {completion.missing.length === 0
                  ? t("profile.completion.done")
                  : t("profile.completion.title", { percent })}
              </AppText>
              <AppText variant="caption" tone="muted" style={styles.caption}>
                {t("profile.completion.hint")}
              </AppText>
            </View>
          </View>
          {/* Les prochaines étapes seulement : une liste courte se termine, une longue décourage. */}
          {completion.missing.slice(0, NEXT_STEPS).map((item) => (
            <View key={item} style={styles.missing}>
              <View style={styles.plus}>
                <Icon name="plus" size={18} color={colors.primary} strokeWidth={2.2} />
              </View>
              <View style={styles.flex}>
                <AppText variant="label">{t(`profile.completion.items.${item}`)}</AppText>
                {item === "video" ? (
                  <AppText variant="caption" tone="muted">
                    {t("profile.completion.requiredToApply")}
                  </AppText>
                ) : OPTIONAL_COMPLETION_ITEMS.has(item) ? (
                  <AppText variant="caption" tone="muted">
                    {t("profile.completion.optional")}
                  </AppText>
                ) : null}
              </View>
            </View>
          ))}
          {completion.missing.length > NEXT_STEPS ? (
            <AppText variant="caption" tone="muted" style={styles.moreSteps}>
              {t("profile.completion.more", { count: completion.missing.length - NEXT_STEPS })}
            </AppText>
          ) : null}
        </Card>
      )}

      {/* Lot 3.E : CV vidéo (§6.3), élément central du profil, juste après la progression. */}
      <VideoCvCard
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onStatusChange={onVideoStatus}
      />
      <SearchPreferencesCard token={token} language={language} />

      <Card
        title={t("profile.sections.information")}
        icon="pencil"
        collapsible
        defaultOpen={profile === null}
      >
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
        <Input
          label={t("profile.fields.headline")}
          placeholder={t("profile.fields.headlinePlaceholder")}
          value={form.headline}
          onChangeText={(headline) => edit({ headline })}
          maxLength={120}
          error={fieldError("headline")}
        />
        <CityPicker
          token={token}
          language={language}
          value={form.city}
          onChange={(city) => edit({ city })}
          error={fieldError("cityId")}
        />
        <AppText variant="label">{t("profile.fields.mobility")}</AppText>
        {load.regions.length === 0 ? (
          <AppText variant="bodySmall" tone="muted">
            {t("profile.regionsEmpty")}
          </AppText>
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
        <AppText variant="label">{t("profile.sections.availability")}</AppText>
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
            icon="calendar"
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
        {profile === null ? (
          <>
            <AppText variant="label">{t("profile.sections.visibility")}</AppText>
            <ChoiceChips
              options={VISIBILITIES}
              selected={form.visibility === null ? [] : [form.visibility]}
              onToggle={(visibility) => edit({ visibility })}
              labelOf={(visibility) => t(`profile.visibility.${visibility}`)}
            />
            {form.visibility === null ? null : (
              <AppText variant="caption" tone="muted">
                {t(`profile.visibilityHints.${form.visibility}`)}
              </AppText>
            )}
            {fieldError("visibility") === undefined ? null : (
              <AppText variant="caption" tone="danger">
                {fieldError("visibility")}
              </AppText>
            )}
          </>
        ) : null}
        {saveError === null ? null : (
          <AppText tone="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {t(saveError.key)}
          </AppText>
        )}
        <Button
          label={t("profile.save")}
          icon="check"
          onPress={() => void save()}
          loading={saving}
        />
      </Card>

      {/* Lot 3.C : rubriques enregistrées élément par élément, une fois le profil de base créé. */}
      <ExperiencesSection
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onCount={setExperiences}
      />
      <SkillsSection
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onCount={setSkills}
      />
      <LanguagesSection
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onCount={setLanguages}
      />
      <EducationsSection
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onCount={setEducations}
      />
      {/* Lot 3.D : photo et CV PDF facultatifs, enregistrés immédiatement. */}
      <PhotoCard
        token={token}
        profileExists={profile !== null}
        initials={initials}
        onSessionExpired={onSessionExpired}
        onPresence={setPhoto}
      />
      <CvCard
        token={token}
        language={language}
        profileExists={profile !== null}
        onSessionExpired={onSessionExpired}
        onPresence={setCv}
      />

      <BottomSheet
        visible={visibilitySheet}
        onClose={() => setVisibilitySheet(false)}
        title={t("profile.visibilityTitle")}
      >
        <AppText tone="muted">{t("profile.visibilityIntro")}</AppText>
        <View style={styles.options} accessibilityRole="radiogroup">
          {VISIBILITIES.map((visibility) => {
            const selected = profile?.visibility === visibility;
            return (
              <Pressable
                key={visibility}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, busy: visibilitySaving === visibility }}
                disabled={visibilitySaving !== null}
                onPress={() => void changeVisibility(visibility)}
                style={({ pressed }) => [
                  styles.option,
                  selected && styles.optionSelected,
                  pressed && styles.pressed,
                ]}
              >
                <View style={[styles.radio, selected && styles.radioSelected]} />
                <View style={styles.flex}>
                  <AppText variant="label">{t(`profile.visibility.${visibility}`)}</AppText>
                  <AppText variant="caption" tone="muted" style={styles.caption}>
                    {t(`profile.visibilityHints.${visibility}`)}
                  </AppText>
                </View>
                {visibilitySaving === visibility ? <Loading /> : null}
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  center: {
    textAlign: "center",
  },
  headline: {
    fontWeight: "500",
    marginTop: -spacing.xs,
  },
  selfCenter: {
    alignSelf: "center",
  },
  visibility: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 36,
    paddingHorizontal: spacing.ms,
    marginTop: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceMuted,
  },
  visibilityPressed: {
    backgroundColor: colors.primaryTintStrong,
  },
  visibilityText: {
    fontSize: 13,
  },
  completion: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    padding: spacing.ml,
  },
  completionTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "700",
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
  },
  moreSteps: {
    paddingHorizontal: spacing.ml,
    paddingBottom: spacing.ms,
  },
  missing: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    paddingHorizontal: spacing.ml,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  plus: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  flex: {
    flex: 1,
  },
  options: {
    gap: spacing.sm,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.ms,
    padding: spacing.md,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  // Choix retenu : contour noir net (même langage que les tuiles de l'accueil).
  optionSelected: {
    borderColor: colors.primary,
  },
  pressed: {
    opacity: 0.85,
  },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  radioSelected: {
    borderWidth: 6.5,
    borderColor: colors.primary,
  },
});

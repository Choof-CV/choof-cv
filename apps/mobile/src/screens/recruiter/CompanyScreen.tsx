import { createSingleFlight } from "../../services/singleFlight.ts";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  ErrorState,
  IconButton,
  Input,
  LargeHeader,
  Loading,
  Monogram,
  Screen,
  useToast,
  type BadgeTone,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import type { ApiError } from "../../services/api/types.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import {
  type Company,
  COMPANY_SIZES,
  type CompanyField,
  type CompanyForm,
  checkLogo,
  companyFormFromCompany,
  describeLogoUploadError,
  describeRecruiterError,
  type FormErrorKey,
  recruiterApi,
  type RecruiterErrorKey,
  toCompanyInput,
  validateCompanyForm,
} from "../../services/recruiter/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { colors, spacing } from "../../theme/tokens.ts";
import { pickPhotoFromLibrary } from "../candidate/media/devicePickers.ts";
import { ChoiceChips, CityPicker } from "../candidate/ProfileFields.tsx";
import { useCandidateSession } from "../candidate/jobs/JobParts.tsx";

type Load =
  | { status: "loading" }
  | { status: "error"; key: RecruiterErrorKey }
  | { status: "ready"; company: Company | null; sectors: ReferentialItem[] };
type Message = {
  key:
    | RecruiterErrorKey
    | "recruiter.company.saved"
    | "recruiter.company.logoSaved"
    | "recruiter.company.logoRemoved";
  ok: boolean;
};

/**
 * Espace entreprise (CDC §7.1) : création par le représentant, fiche (raison sociale, secteur, ville, taille,
 * présentation, site, réseaux), logo, statut de vérification par l'administrateur et limites de publication.
 */
export function CompanyScreen() {
  const { t } = useTranslation();
  const mutation = useRef(createSingleFlight());
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<CompanyForm>(companyFormFromCompany(null));
  const [errors, setErrors] = useState<Partial<Record<CompanyField, FormErrorKey>>>({});
  const [busy, setBusy] = useState<"save" | "logo" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { showToast } = useToast();
  const header = (
    <LargeHeader
      bleed
      title={t("navigation.tabs.company")}
      right={
        <IconButton
          icon="gear"
          variant="tinted"
          label={t("navigation.settings")}
          onPress={() => navigation.navigate("Settings")}
        />
      }
    />
  );

  // Succès signalés par un message éphémère ; erreurs gardées à l'écran près du bouton.
  useEffect(() => {
    if (message?.ok === true) {
      showToast(t(message.key));
      setMessage(null);
    }
  }, [message, showToast, t]);

  const fail = useCallback(
    (error: ApiError) => {
      const view = describeRecruiterError(error);
      if (view.sessionExpired) onSessionExpired();
      return view.key;
    },
    [onSessionExpired],
  );

  const fetchAll = useCallback(async () => {
    setLoad({ status: "loading" });
    const [company, sectors] = await Promise.all([
      recruiterApi.company(token),
      referentialsApi.sectors(token),
    ]);
    if (!company.ok) {
      setLoad({ status: "error", key: fail(company.error) });
      return;
    }
    if (!sectors.ok) {
      setLoad({ status: "error", key: fail(sectors.error) });
      return;
    }
    setForm(companyFormFromCompany(company.data.company));
    setLoad({
      status: "ready",
      company: company.data.company,
      sectors: sectors.data.items,
    });
  }, [token, fail]);

  useFocusEffect(
    useCallback(() => {
      void fetchAll();
    }, [fetchAll]),
  );

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen edges={["left", "right"]}>
        {header}
        <ErrorState
          title={t(load.key)}
          retryLabel={t("common.retry")}
          onRetry={() => void fetchAll()}
        />
      </Screen>
    );
  }
  const { company, sectors } = load;

  const edit = (patch: Partial<CompanyForm>) => setForm((current) => ({ ...current, ...patch }));
  const errorOf = (field: CompanyField) => {
    const key = errors[field];
    return key === undefined ? undefined : t(key);
  };

  const save = async () =>
    mutation.current.run(async () => {
      const found = validateCompanyForm(form);
      setErrors(found);
      setMessage(null);
      if (Object.keys(found).length > 0) {
        setMessage({ key: "recruiter.errors.invalidForm", ok: false });
        return;
      }
      setBusy("save");
      const input = toCompanyInput(form);
      const result =
        company === null
          ? await recruiterApi.createCompany(token, input)
          : await recruiterApi.updateCompany(token, input);
      setBusy(null);
      if (!result.ok) {
        setMessage({ key: fail(result.error), ok: false });
        return;
      }
      setForm(companyFormFromCompany(result.data.company));
      setLoad({ ...load, company: result.data.company });
      setMessage({ key: "recruiter.company.saved", ok: true });
    });

  const changeLogo = async () =>
    mutation.current.run(async () => {
      setMessage(null);
      let picked: Awaited<ReturnType<typeof pickPhotoFromLibrary>>;
      try {
        picked = await pickPhotoFromLibrary();
      } catch {
        // Galerie impossible à ouvrir : signalé, jamais ignoré en silence.
        setMessage({ key: "recruiter.errors.pickerFailed", ok: false });
        return;
      }
      if (picked.status !== "picked") return;
      const invalid = checkLogo(picked.file);
      if (invalid !== undefined) {
        setMessage({ key: invalid, ok: false });
        return;
      }
      setBusy("logo");
      const result = await recruiterApi.uploadLogo(token, picked.file);
      setBusy(null);
      if (!result.ok) {
        const view = describeLogoUploadError(result.error);
        if (view.sessionExpired) onSessionExpired();
        setMessage({ key: view.key, ok: false });
        return;
      }
      setLoad({ ...load, company: result.data.company });
      setMessage({ key: "recruiter.company.logoSaved", ok: true });
    });

  const removeLogo = async () =>
    mutation.current.run(async () => {
      setBusy("logo");
      setMessage(null);
      const result = await recruiterApi.removeLogo(token);
      setBusy(null);
      if (!result.ok) {
        setMessage({ key: fail(result.error), ok: false });
        return;
      }
      await fetchAll();
      setMessage({ key: "recruiter.company.logoRemoved", ok: true });
    });

  const logoUrl = company === null ? null : recruiterApi.logoUrl(company);

  return (
    <Screen edges={["left", "right"]}>
      {header}
      <Button
        variant="secondary"
        icon="user"
        label={t("team.title")}
        onPress={() => navigation.navigate("RecruiterTeam")}
      />
      {load.company !== null ? (
        <Button
          variant="secondary"
          label={t("campaigns.title")}
          onPress={() => navigation.navigate("RecruiterCampaigns")}
        />
      ) : null}
      {company === null ? (
        <Card title={t("recruiter.company.createTitle")}>
          <AppText tone="muted">{t("recruiter.company.createHint")}</AppText>
        </Card>
      ) : (
        <Card style={styles.identity}>
          <Monogram
            name={company.name}
            size={88}
            source={
              logoUrl === null
                ? undefined
                : { uri: logoUrl, headers: { Authorization: `Bearer ${token}` } }
            }
          />
          <AppText variant="h2" style={styles.center}>
            {company.name}
          </AppText>
          <Badge
            label={t(`recruiter.company.verificationShort.${company.verificationStatus}`)}
            tone={VERIFICATION_TONES[company.verificationStatus]}
            icon={company.verificationStatus === "VERIFIED" ? "check" : undefined}
          />
          <AppText variant="bodySmall" tone="muted" style={styles.center}>
            {t(`recruiter.company.verification.${company.verificationStatus}`)}
          </AppText>
          {/* Motif d'un refus ou d'une restriction, écrit par l'administration (Lot 3.K). */}
          {company.verificationReason === null ? null : (
            <AppText
              variant="bodySmall"
              tone="danger"
              style={styles.center}
              accessibilityRole="alert"
            >
              {t("recruiter.company.verificationReason", { reason: company.verificationReason })}
            </AppText>
          )}
          <AppText variant="caption" tone="muted" style={styles.center}>
            {company.publication.unverifiedMaxOpenOffers === null
              ? t("recruiter.company.openOffers", { count: company.publication.openOffers })
              : t("recruiter.company.openOffersLimited", {
                  count: company.publication.openOffers,
                  max: company.publication.unverifiedMaxOpenOffers,
                })}
          </AppText>
          {company.membershipRole !== "MEMBER" ? (
            <View style={styles.logoActions}>
              <Button
                label={
                  company.logo === null
                    ? t("recruiter.company.changeLogo")
                    : t("recruiter.company.replaceLogo")
                }
                variant="secondary"
                size="sm"
                icon="image"
                loading={busy === "logo"}
                disabled={busy !== null}
                onPress={() => void changeLogo()}
              />
              {company.logo === null ? null : (
                <Button
                  label={t("recruiter.company.removeLogo")}
                  variant="tertiary"
                  size="sm"
                  disabled={busy !== null}
                  onPress={() => void removeLogo()}
                />
              )}
            </View>
          ) : null}
        </Card>
      )}

      {company?.membershipRole === "MEMBER" ? (
        <AppText tone="muted">{t("team.readOnly")}</AppText>
      ) : (
        <>
          <Card title={t("recruiter.company.formTitle")}>
            <AppText variant="caption" tone="muted">
              {t("recruiter.company.requiredNote")}
            </AppText>
            <Input
              label={t("recruiter.company.name")}
              value={form.name}
              onChangeText={(name) => edit({ name })}
              maxLength={150}
              error={errorOf("name")}
            />
            <AppText variant="label">{t("recruiter.company.sector")}</AppText>
            {sectors.length === 0 ? (
              <AppText tone="muted">{t("recruiter.company.noSectors")}</AppText>
            ) : (
              <ChoiceChips
                options={sectors.map((item) => item.id)}
                selected={form.sector === null ? [] : [form.sector.id]}
                onToggle={(id) => edit({ sector: sectors.find((item) => item.id === id) ?? null })}
                labelOf={(id) => {
                  const item = sectors.find((sector) => sector.id === id);
                  return item === undefined ? id : referentialLabel(item, language);
                }}
              />
            )}
            {errorOf("sector") === undefined ? null : (
              <AppText variant="caption" tone="danger">
                {errorOf("sector")}
              </AppText>
            )}
            <CityPicker
              token={token}
              language={language}
              value={form.city}
              onChange={(city) => edit({ city })}
              error={errorOf("city")}
            />
            <AppText variant="label">{t("recruiter.company.size")}</AppText>
            <ChoiceChips
              options={["", ...COMPANY_SIZES]}
              selected={[form.sizeRange ?? ""]}
              onToggle={(size) => edit({ sizeRange: size === "" ? null : size })}
              labelOf={(size) =>
                size === ""
                  ? t("recruiter.company.sizeUnknown")
                  : t(`recruiter.company.sizes.${size}`)
              }
            />
            <Input
              label={t("recruiter.company.description")}
              value={form.description}
              onChangeText={(description) => edit({ description })}
              multiline
              maxLength={3000}
              error={errorOf("description")}
            />
            <Input
              label={t("recruiter.company.website")}
              value={form.websiteUrl}
              onChangeText={(websiteUrl) => edit({ websiteUrl })}
              autoCapitalize="none"
              keyboardType="url"
              placeholder="https://"
              error={errorOf("websiteUrl")}
            />
            <Input
              label={t("recruiter.company.socials")}
              value={form.socialUrls}
              onChangeText={(socialUrls) => edit({ socialUrls })}
              autoCapitalize="none"
              multiline
              placeholder="https://"
              error={errorOf("socialUrls")}
            />
          </Card>

          <Card title={t("recruiter.company.representative")}>
            <AppText variant="caption" tone="muted">
              {t("recruiter.company.representativeNote")}
            </AppText>
            <Input
              label={t("recruiter.company.firstName")}
              value={form.firstName}
              onChangeText={(firstName) => edit({ firstName })}
              maxLength={100}
              error={errorOf("firstName")}
            />
            <Input
              label={t("recruiter.company.lastName")}
              value={form.lastName}
              onChangeText={(lastName) => edit({ lastName })}
              maxLength={100}
              error={errorOf("lastName")}
            />
            <Input
              label={t("recruiter.company.jobTitle")}
              value={form.jobTitle}
              onChangeText={(jobTitle) => edit({ jobTitle })}
              maxLength={100}
              error={errorOf("jobTitle")}
            />
            <Input
              label={t("recruiter.company.email")}
              value={form.professionalEmail}
              onChangeText={(professionalEmail) => edit({ professionalEmail })}
              autoCapitalize="none"
              keyboardType="email-address"
              error={errorOf("professionalEmail")}
            />
            <Input
              label={t("recruiter.company.phone")}
              value={form.professionalPhone}
              onChangeText={(professionalPhone) => edit({ professionalPhone })}
              keyboardType="phone-pad"
              error={errorOf("professionalPhone")}
            />
          </Card>

          {message === null ? null : (
            <AppText
              tone={message.ok ? "success" : "danger"}
              accessibilityRole={message.ok ? undefined : "alert"}
              accessibilityLiveRegion="polite"
            >
              {t(message.key)}
            </AppText>
          )}
          <Button
            icon="check"
            label={company === null ? t("recruiter.company.create") : t("recruiter.company.save")}
            loading={busy === "save"}
            disabled={busy !== null}
            onPress={() => void save()}
          />
        </>
      )}
    </Screen>
  );
}

/** Teinte du badge de vérification de l'entreprise. */
const VERIFICATION_TONES = {
  PENDING: "warning",
  VERIFIED: "success",
  REJECTED: "error",
  RESTRICTED: "error",
} as const satisfies Record<string, BadgeTone>;

const styles = StyleSheet.create({
  identity: {
    alignItems: "center",
    gap: spacing.sm,
    paddingVertical: spacing.lg,
  },
  center: {
    textAlign: "center",
  },
  logoActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: spacing.sm,
    marginTop: spacing.xs,
    paddingTop: spacing.ms,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    alignSelf: "stretch",
  },
});

import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Screen,
} from "../../components/index.ts";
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
  companyFormFromCompany,
  describeRecruiterError,
  type FormErrorKey,
  recruiterApi,
  type RecruiterErrorKey,
  toCompanyInput,
  validateCompanyForm,
} from "../../services/recruiter/index.ts";
import { useLanguage } from "../../state/LanguageProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { pickPhotoFromLibrary } from "../candidate/media/devicePickers.ts";
import { ChoiceChips, CityPicker } from "../candidate/ProfileFields.tsx";
import { jobStyles, useCandidateSession } from "../candidate/jobs/JobParts.tsx";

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
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [form, setForm] = useState<CompanyForm>(companyFormFromCompany(null));
  const [errors, setErrors] = useState<Partial<Record<CompanyField, FormErrorKey>>>({});
  const [busy, setBusy] = useState<"save" | "logo" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);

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
    setForm(companyFormFromCompany(company.data.company));
    setLoad({
      status: "ready",
      company: company.data.company,
      sectors: sectors.ok ? sectors.data.items : [],
    });
  }, [token, fail]);

  useEffect(() => {
    void fetchAll();
  }, [fetchAll]);

  if (load.status === "loading") return <Loading fullScreen label={t("common.loading")} />;
  if (load.status === "error") {
    return (
      <Screen edges={["left", "right"]}>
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

  const save = async () => {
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
  };

  const changeLogo = async () => {
    setMessage(null);
    const picked = await pickPhotoFromLibrary().catch(() => ({ status: "canceled" as const }));
    if (picked.status !== "picked") return;
    setBusy("logo");
    const result = await recruiterApi.uploadLogo(token, picked.file);
    setBusy(null);
    if (!result.ok) {
      setMessage({ key: fail(result.error), ok: false });
      return;
    }
    setLoad({ ...load, company: result.data.company });
    setMessage({ key: "recruiter.company.logoSaved", ok: true });
  };

  const removeLogo = async () => {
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
  };

  const logoUrl = company === null ? null : recruiterApi.logoUrl(company);

  return (
    <Screen edges={["left", "right"]}>
      {company === null ? (
        <Card title={t("recruiter.company.createTitle")}>
          <AppText tone="muted">{t("recruiter.company.createHint")}</AppText>
        </Card>
      ) : (
        <Card title={company.name}>
          <AppText
            variant="label"
            tone={company.verificationStatus === "VERIFIED" ? "success" : "default"}
          >
            {t(`recruiter.company.verification.${company.verificationStatus}`)}
          </AppText>
          <AppText variant="caption" tone="muted">
            {company.publication.unverifiedMaxOpenOffers === null
              ? t("recruiter.company.openOffers", { count: company.publication.openOffers })
              : t("recruiter.company.openOffersLimited", {
                  count: company.publication.openOffers,
                  max: company.publication.unverifiedMaxOpenOffers,
                })}
          </AppText>
          {logoUrl === null ? (
            <AppText tone="muted">{t("recruiter.company.noLogo")}</AppText>
          ) : (
            <Image
              source={{ uri: logoUrl, headers: { Authorization: `Bearer ${token}` } }}
              style={styles.logo}
              accessibilityLabel={t("recruiter.company.logo")}
            />
          )}
          <View style={jobStyles.actions}>
            <Button
              label={t("recruiter.company.changeLogo")}
              variant="secondary"
              loading={busy === "logo"}
              disabled={busy !== null}
              onPress={() => void changeLogo()}
            />
            {company.logo === null ? null : (
              <Button
                label={t("recruiter.company.removeLogo")}
                variant="secondary"
                disabled={busy !== null}
                onPress={() => void removeLogo()}
              />
            )}
          </View>
        </Card>
      )}

      <Card title={t("recruiter.company.formTitle")}>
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
            size === "" ? t("recruiter.company.sizeUnknown") : t(`recruiter.company.sizes.${size}`)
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
        label={company === null ? t("recruiter.company.create") : t("recruiter.company.save")}
        loading={busy === "save"}
        disabled={busy !== null}
        onPress={() => void save()}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  logo: {
    width: 96,
    height: 96,
    borderRadius: spacing.sm,
  },
});

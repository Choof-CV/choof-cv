import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, Loading } from "../../components/index.ts";
import { apiClient } from "../../services/api/index.ts";
import {
  preferencesApi,
  type SearchPreferences,
} from "../../services/candidateProfile/preferences.ts";
import {
  referentialsApi,
  referentialLabel,
  type ReferentialItem,
} from "../../services/referentials/index.ts";
import type { Language } from "../../i18n/languages.ts";
import { ChoiceChips } from "./ProfileFields.tsx";
const api = preferencesApi(apiClient);
export function SearchPreferencesCard({ token, language }: { token: string; language: Language }) {
  const { t } = useTranslation();
  const labelOf = (items: ReferentialItem[], id: string) => {
    const item = items.find((reference) => reference.id === id);
    return item ? referentialLabel(item, language) : t("searchPreferences.referenceUnavailable");
  };
  const [value, setValue] = useState<SearchPreferences>();
  const [lists, setLists] = useState<{
    sectors: ReferentialItem[];
    contracts: ReferentialItem[];
    responsibilities: ReferentialItem[];
    domains: ReferentialItem[];
  }>({
    sectors: [],
    contracts: [],
    responsibilities: [],
    domains: [],
  });
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setError(false);
    setValue(undefined);
    void Promise.all([
      api.get(token),
      referentialsApi.sectors(token),
      referentialsApi.contractTypes(token),
      referentialsApi.responsibilityLevels(token),
      referentialsApi.educationDomains(token),
    ]).then(([result, sectors, contracts, responsibilities, domains]) => {
      if (!active) return;
      if (!result.ok || !sectors.ok || !contracts.ok || !responsibilities.ok || !domains.ok) {
        setError(true);
        return;
      }
      setValue(result.data.preferences);
      setLists({
        sectors: sectors.data.items,
        contracts: contracts.data.items,
        responsibilities: responsibilities.data.items,
        domains: domains.data.items,
      });
    });
    return () => {
      active = false;
    };
  }, [token, revision]);
  return (
    <Card>
      <AppText variant="h3">{t("searchPreferences.title")}</AppText>
      {error ? (
        <View>
          <AppText tone="danger">{t("profile.errors.unavailable")}</AppText>
          <Button label={t("common.retry")} onPress={() => setRevision((v) => v + 1)} />
        </View>
      ) : null}
      {!value && !error ? <Loading /> : null}
      {value ? (
        <View pointerEvents={saving ? "none" : "auto"}>
          <AppText>{t("searchPreferences.sector")}</AppText>
          <ChoiceChips
            options={["", ...lists.sectors.map((item) => item.id)]}
            selected={[value.sectorId ?? ""]}
            labelOf={(id) => (id === "" ? t("jobs.filters.any") : labelOf(lists.sectors, id))}
            onToggle={(id) => setValue({ ...value, sectorId: id || null })}
          />
          {(
            [
              ["responsibilityLevelId", "responsibilities", "responsibility"],
              ["educationDomainId", "domains", "domain"],
            ] as const
          ).map(([field, list, label]) => (
            <View key={field}>
              <AppText>{t(`searchPreferences.${label}`)}</AppText>
              <ChoiceChips
                options={["", ...lists[list].map((item) => item.id)]}
                selected={[value[field] ?? ""]}
                labelOf={(id) => (id === "" ? t("jobs.filters.any") : labelOf(lists[list], id))}
                onToggle={(id) => setValue({ ...value, [field]: id || null })}
              />
              {lists[list].length === 0 ? (
                <AppText tone="muted">{t("searchPreferences.criteriaEmpty")}</AppText>
              ) : null}
            </View>
          ))}
          <AppText>{t("searchPreferences.remote")}</AppText>
          <ChoiceChips
            options={["", "true", "false"]}
            selected={[value.remoteWork === null ? "" : String(value.remoteWork)]}
            labelOf={(id) =>
              t(id === "" ? "jobs.filters.any" : id === "true" ? "common.yes" : "common.no")
            }
            onToggle={(id) => setValue({ ...value, remoteWork: id === "" ? null : id === "true" })}
          />
          <AppText>{t("searchPreferences.contracts")}</AppText>
          {lists.contracts.length === 0 ? (
            <AppText tone="muted">{t("searchPreferences.empty")}</AppText>
          ) : null}
          <ChoiceChips
            options={lists.contracts.map((item) => item.id)}
            selected={value.contractTypeIds}
            labelOf={(id) => labelOf(lists.contracts, id)}
            onToggle={(id) =>
              setValue({
                ...value,
                contractTypeIds: value.contractTypeIds.includes(id)
                  ? value.contractTypeIds.filter((item) => item !== id)
                  : [...value.contractTypeIds, id],
              })
            }
          />
          <Button
            label={t("common.save")}
            loading={saving}
            onPress={() => {
              setSaving(true);
              setError(false);
              void api.save(token, value).then((result) => {
                setSaving(false);
                if (result.ok) setValue(result.data.preferences);
                else setError(true);
              });
            }}
          />
        </View>
      ) : null}
    </Card>
  );
}

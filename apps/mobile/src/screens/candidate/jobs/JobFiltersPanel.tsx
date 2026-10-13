import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Badge,
  Checkbox,
  IconButton,
  Input,
  Loading,
  OptionChip,
  OptionGroup,
} from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import { EXPERIENCE_CHOICES, type JobFilters } from "../../../services/jobs/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type OccupationItem,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import { spacing } from "../../../theme/tokens.ts";
import { ChoiceChips, CityPicker } from "../ProfileFields.tsx";

/**
 * Filtres de la recherche d'offres (CDC §6.4) : métier (référentiel des métiers, familles incluses), ville,
 * type de contrat, expérience demandée, télétravail. Contenu de la feuille de filtres : les choix ne
 * s'appliquent qu'avec le bouton de la feuille.
 */
export function JobFiltersPanel({
  token,
  language,
  value,
  onChange,
}: {
  token: string;
  language: Language;
  value: JobFilters;
  onChange: (filters: JobFilters) => void;
}) {
  const { t } = useTranslation();
  const [contractsFailed, setContractsFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [contracts, setContracts] = useState<ReferentialItem[]>([]);
  const [query, setQuery] = useState("");
  const [occupations, setOccupations] = useState<OccupationItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const term = query.trim();

  useEffect(() => {
    let cancelled = false;
    void referentialsApi.contractTypes(token).then((result) => {
      if (!cancelled) {
        setContractsFailed(!result.ok);
        if (result.ok) setContracts(result.data.items);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [token, revision]);

  useEffect(() => {
    setSearchFailed(false);
    if (term.length < 2) {
      setOccupations(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // Une requête par pause de saisie, pas à chaque lettre.
    const timer = setTimeout(() => {
      void referentialsApi.occupations(token, { q: term, limit: 20 }).then((result) => {
        if (!cancelled) {
          setOccupations(result.ok ? result.data.items : null);
          setSearchFailed(!result.ok);
          setSearching(false);
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, token]);

  const experienceLabel = (years: string) => {
    const count = Number(years);
    if (count === 0) return t("jobs.filters.beginner");
    return count === 1 ? t("jobs.filters.upToOne") : t("jobs.filters.upTo", { count });
  };
  const experienceOptions = EXPERIENCE_CHOICES.map(String);

  return (
    <View style={styles.panel}>
      {contractsFailed ? (
        <View>
          <AppText tone="danger">{t("searchPreferences.loadFailed")}</AppText>
          <Button label={t("common.retry")} onPress={() => setRevision((value) => value + 1)} />
        </View>
      ) : null}
      <View style={styles.block}>
        <AppText variant="h3">{t("jobs.filters.occupation")}</AppText>
        {value.occupation === null ? (
          <AppText variant="bodySmall" tone="muted">
            {t("jobs.filters.occupationNone")}
          </AppText>
        ) : (
          <View style={styles.row}>
            <Badge
              label={referentialLabel(value.occupation, language)}
              tone="primary"
              icon="check"
            />
            <IconButton
              icon="x"
              size={36}
              label={t("jobs.filters.occupationRemove")}
              onPress={() => onChange({ ...value, occupation: null })}
            />
          </View>
        )}
        <Input
          label={t("jobs.filters.occupationSearch")}
          icon="search"
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          maxLength={64}
        />
        {searchFailed ? (
          <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText>
        ) : null}
        {searching ? <Loading label={t("jobs.filters.searching")} /> : null}
        {!searching && occupations !== null ? (
          occupations.length === 0 ? (
            <AppText variant="caption" tone="muted">
              {t("jobs.filters.noResults")}
            </AppText>
          ) : (
            <OptionGroup>
              {occupations.map((item) => (
                <OptionChip
                  key={item.id}
                  label={referentialLabel(item, language)}
                  selected={value.occupation?.id === item.id}
                  onPress={() => {
                    onChange({ ...value, occupation: item });
                    setQuery("");
                  }}
                />
              ))}
            </OptionGroup>
          )
        ) : null}
      </View>

      <CityPicker
        token={token}
        language={language}
        value={value.city}
        onChange={(city) => onChange({ ...value, city })}
      />

      <View style={styles.block}>
        <AppText variant="h3">{t("jobs.filters.contract")}</AppText>
        <ChoiceChips
          options={["", ...contracts.map((item) => item.id)]}
          selected={[value.contractTypeId ?? ""]}
          onToggle={(id) => onChange({ ...value, contractTypeId: id === "" ? null : id })}
          labelOf={(id) => {
            const item = contracts.find((contract) => contract.id === id);
            return item === undefined ? t("jobs.filters.any") : referentialLabel(item, language);
          }}
        />
      </View>

      <View style={styles.block}>
        <AppText variant="h3">{t("jobs.filters.experience")}</AppText>
        <ChoiceChips
          options={["", ...experienceOptions]}
          selected={[value.maxExperienceYears === null ? "" : String(value.maxExperienceYears)]}
          onToggle={(years) =>
            onChange({ ...value, maxExperienceYears: years === "" ? null : Number(years) })
          }
          labelOf={(years) => (years === "" ? t("jobs.filters.any") : experienceLabel(years))}
        />
      </View>

      <Checkbox
        card
        label={t("jobs.filters.remoteOnly")}
        checked={value.remoteOnly}
        onChange={(remoteOnly) => onChange({ ...value, remoteOnly })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.lg,
  },
  block: {
    gap: spacing.ms,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});

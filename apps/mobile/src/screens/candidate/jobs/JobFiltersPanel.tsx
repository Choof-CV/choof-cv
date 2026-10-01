import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Card, Checkbox, Input, Loading } from "../../../components/index.ts";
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
import { Tag } from "../sections/SectionParts.tsx";

/**
 * Filtres de la recherche d'offres (CDC §6.4) : métier (référentiel des métiers, familles incluses), ville,
 * type de contrat, expérience demandée, télétravail. Les choix ne s'appliquent qu'avec « Appliquer ».
 */
export function JobFiltersPanel({
  token,
  language,
  value,
  onChange,
  onApply,
  onReset,
}: {
  token: string;
  language: Language;
  value: JobFilters;
  onChange: (filters: JobFilters) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const { t } = useTranslation();
  const [contracts, setContracts] = useState<ReferentialItem[]>([]);
  const [query, setQuery] = useState("");
  const [occupations, setOccupations] = useState<OccupationItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const term = query.trim();

  useEffect(() => {
    let cancelled = false;
    void referentialsApi.contractTypes(token).then((result) => {
      if (!cancelled && result.ok) setContracts(result.data.items);
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (term.length < 2) {
      setOccupations(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // Une requête par pause de saisie, pas à chaque lettre.
    const timer = setTimeout(() => {
      void referentialsApi.occupations(token, { q: term, limit: 20 }).then((result) => {
        if (!cancelled) {
          setOccupations(result.ok ? result.data.items : []);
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
    <Card>
      <View style={styles.block}>
        <AppText variant="label">{t("jobs.filters.occupation")}</AppText>
        {value.occupation === null ? (
          <AppText tone="muted">{t("jobs.filters.occupationNone")}</AppText>
        ) : (
          <View style={styles.row}>
            <Tag
              label={referentialLabel(value.occupation, language)}
              removeLabel={t("jobs.filters.occupationRemove")}
              onRemove={() => onChange({ ...value, occupation: null })}
            />
          </View>
        )}
        <Input
          label={t("jobs.filters.occupationSearch")}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          maxLength={64}
        />
        {searching ? <Loading label={t("jobs.filters.searching")} /> : null}
        {!searching && occupations !== null ? (
          occupations.length === 0 ? (
            <AppText variant="caption" tone="muted">
              {t("jobs.filters.noResults")}
            </AppText>
          ) : (
            <View style={styles.row}>
              {occupations.map((item) => (
                <Button
                  key={item.id}
                  label={referentialLabel(item, language)}
                  variant="secondary"
                  selected={value.occupation?.id === item.id}
                  onPress={() => {
                    onChange({ ...value, occupation: item });
                    setQuery("");
                  }}
                />
              ))}
            </View>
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
        <AppText variant="label">{t("jobs.filters.contract")}</AppText>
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
        <AppText variant="label">{t("jobs.filters.experience")}</AppText>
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
        label={t("jobs.filters.remoteOnly")}
        checked={value.remoteOnly}
        onChange={(remoteOnly) => onChange({ ...value, remoteOnly })}
      />

      <View style={styles.row}>
        <Button label={t("jobs.filters.apply")} onPress={onApply} />
        <Button label={t("jobs.filters.reset")} variant="secondary" onPress={onReset} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});

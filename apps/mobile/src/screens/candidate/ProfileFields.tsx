import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Input, Loading } from "../../components/index.ts";
import type { Language } from "../../i18n/languages.ts";
import type { LabelledRef } from "../../services/candidateProfile/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type CityItem,
} from "../../services/referentials/index.ts";
import { spacing } from "../../theme/tokens.ts";

/** Groupe de choix (unique ou multiple) présenté en boutons ; l'ordre suit le sens d'écriture. */
export function ChoiceChips<T extends string>({
  options,
  selected,
  onToggle,
  labelOf,
}: {
  options: readonly T[];
  selected: readonly T[];
  onToggle: (value: T) => void;
  labelOf: (value: T) => string;
}) {
  return (
    <View style={styles.chips}>
      {options.map((option) => (
        <Button
          key={option}
          label={labelOf(option)}
          variant="secondary"
          selected={selected.includes(option)}
          onPress={() => onToggle(option)}
        />
      ))}
    </View>
  );
}

type SelectedCity = LabelledRef & { regionId: string };

/**
 * Choix de la ville principale dans le référentiel (recherche à partir de 2 caractères, FR/AR).
 * Aucune saisie libre : seule une ville active du référentiel peut être retenue.
 */
export function CityPicker({
  token,
  language,
  value,
  onChange,
  error,
}: {
  token: string;
  language: Language;
  value: SelectedCity | null;
  onChange: (city: SelectedCity | null) => void;
  error?: string;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CityItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // Petite attente : une requête par pause de saisie, pas à chaque lettre.
    const timer = setTimeout(() => {
      void referentialsApi.cities(token, { q: term, limit: 20 }).then((result) => {
        if (!cancelled) {
          setResults(result.ok ? result.data.items : []);
          setSearching(false);
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, token]);

  return (
    <View style={styles.block}>
      <AppText variant="label">{t("profile.fields.city")}</AppText>
      {value === null ? (
        <AppText tone="muted">{t("profile.cityNone")}</AppText>
      ) : (
        <View style={styles.block}>
          <AppText>{referentialLabel(value, language)}</AppText>
          <Button
            label={t("profile.cityClear")}
            variant="secondary"
            onPress={() => onChange(null)}
          />
        </View>
      )}
      <Input
        label={t("profile.fields.citySearch")}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        error={error}
      />
      {term.length > 0 && term.length < 2 ? (
        <AppText variant="caption" tone="muted">
          {t("profile.citySearchHint")}
        </AppText>
      ) : null}
      {searching ? <Loading label={t("profile.citySearching")} /> : null}
      {!searching && results !== null && results.length === 0 ? (
        <AppText variant="caption" tone="muted">
          {t("profile.cityNoResults")}
        </AppText>
      ) : null}
      {!searching && results !== null
        ? results.map((city) => (
            <Button
              key={city.id}
              label={referentialLabel(city, language)}
              variant="secondary"
              selected={value?.id === city.id}
              onPress={() => {
                onChange(city);
                setQuery("");
              }}
            />
          ))
        : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  block: {
    gap: spacing.sm,
  },
});

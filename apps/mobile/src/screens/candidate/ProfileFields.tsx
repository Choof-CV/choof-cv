import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  IconButton,
  Input,
  Loading,
  OptionChip,
  OptionGroup,
} from "../../components/index.ts";
import type { Language } from "../../i18n/languages.ts";
import type { LabelledRef } from "../../services/candidateProfile/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type CityItem,
} from "../../services/referentials/index.ts";
import { colors, radius, spacing } from "../../theme/tokens.ts";

/** Groupe de choix (unique ou multiple) présenté en options ; l'ordre suit le sens d'écriture. */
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
    <OptionGroup>
      {options.map((option) => (
        <OptionChip
          key={option}
          label={labelOf(option)}
          selected={selected.includes(option)}
          onPress={() => onToggle(option)}
        />
      ))}
    </OptionGroup>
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
  browse = false,
}: {
  token: string;
  language: Language;
  value: SelectedCity | null;
  onChange: (city: SelectedCity | null) => void;
  error?: string;
  /** List available cities before typing, above the search field. */
  browse?: boolean;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CityItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const term = query.trim();

  useEffect(() => {
    setSearchFailed(false);
    if (term.length < 2 && !browse) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // Petite attente : une requête par pause de saisie, pas à chaque lettre.
    const timer = setTimeout(
      () => {
        void referentialsApi
          .cities(token, { q: term.length >= 2 ? term : undefined, limit: 20 })
          .then((result) => {
            if (!cancelled) {
              setResults(result.ok ? result.data.items : null);
              setSearchFailed(!result.ok);
              setSearching(false);
            }
          });
      },
      term.length >= 2 ? 300 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, token, browse]);

  const choices =
    !searching && results !== null && results.length > 0 ? (
      <OptionGroup>
        {results.map((city) => (
          <OptionChip
            key={city.id}
            label={referentialLabel(city, language)}
            selected={value?.id === city.id}
            onPress={() => {
              onChange(city);
              setQuery("");
            }}
          />
        ))}
      </OptionGroup>
    ) : null;

  return (
    <View style={styles.block}>
      <AppText variant="label">{t("profile.fields.city")}</AppText>
      {value === null ? (
        <AppText variant="bodySmall" tone="muted">
          {t("profile.cityNone")}
        </AppText>
      ) : (
        <View style={styles.selected}>
          <Badge label={referentialLabel(value, language)} tone="primary" icon="mapPin" />
          <IconButton
            icon="x"
            size={36}
            label={t("profile.cityClear")}
            onPress={() => onChange(null)}
          />
        </View>
      )}
      {browse ? choices : null}
      <Input
        label={t("profile.fields.citySearch")}
        icon="search"
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        error={error}
        helper={term.length > 0 && term.length < 2 ? t("profile.citySearchHint") : undefined}
      />
      {searchFailed ? <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText> : null}
      {searching ? <Loading label={t("profile.citySearching")} /> : null}
      {!searching && results !== null && results.length === 0 ? (
        <AppText variant="caption" tone="muted">
          {t("profile.cityNoResults")}
        </AppText>
      ) : null}
      {browse ? null : choices}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    gap: spacing.sm,
  },
  selected: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    alignSelf: "flex-start",
    paddingStart: spacing.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
  },
});

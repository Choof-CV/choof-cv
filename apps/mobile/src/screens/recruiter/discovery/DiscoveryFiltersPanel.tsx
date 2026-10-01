import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ScrollView, StyleSheet, View } from "react-native";
import { AppText, Button, Checkbox, Input } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import { WORK_TYPES } from "../../../services/candidateProfile/index.ts";
import {
  availableByError,
  type DiscoveryFilters,
  EXPERIENCE_FILTERS,
  MAX_SKILL_FILTERS,
} from "../../../services/discovery/index.ts";
import type { LanguageLevel } from "../../../services/jobs/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import { colors, spacing } from "../../../theme/tokens.ts";
import { ChoiceChips, CityPicker } from "../../candidate/ProfileFields.tsx";
import { Tag } from "../../candidate/sections/SectionParts.tsx";

const LEVELS: readonly LanguageLevel[] = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"];

/** Recherche serveur dans un référentiel (2 lettres au moins, une requête par pause de saisie). */
function useSearch(search: (q: string) => Promise<ReferentialItem[]>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void search(term).then((items) => {
        if (!cancelled) setResults(items);
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, search]);
  return { query, setQuery, results };
}

/**
 * Filtres du fil (CDC §7.3) disponibles dans le profil candidat : métier, compétences, ville, région ou zone de
 * mobilité, expérience, disponibilité, type de poste, langue et niveau, niveau de formation. Appliqués avec
 * « Appliquer les filtres ».
 */
export function DiscoveryFiltersPanel({
  token,
  language,
  value,
  onChange,
  onApply,
  onReset,
}: {
  token: string;
  language: Language;
  value: DiscoveryFilters;
  onChange: (filters: DiscoveryFilters) => void;
  onApply: () => void;
  onReset: () => void;
}) {
  const { t } = useTranslation();
  const [lists, setLists] = useState<{
    regions: ReferentialItem[];
    languages: ReferentialItem[];
    educationLevels: ReferentialItem[];
  }>({ regions: [], languages: [], educationLevels: [] });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      referentialsApi.regions(token),
      referentialsApi.languages(token),
      referentialsApi.educationLevels(token),
    ]).then(([regions, languages, educationLevels]) => {
      if (cancelled) return;
      setLists({
        regions: regions.ok ? regions.data.items : [],
        languages: languages.ok ? languages.data.items : [],
        educationLevels: educationLevels.ok ? educationLevels.data.items : [],
      });
    });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const occupations = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.occupations(token, { q, limit: 20 });
        return result.ok ? result.data.items : [];
      },
      [token],
    ),
  );
  const skills = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.skills(token, { q, limit: 20 });
        return result.ok ? result.data.items : [];
      },
      [token],
    ),
  );

  const edit = (patch: Partial<DiscoveryFilters>) => onChange({ ...value, ...patch });
  const label = (item: { labelFr: string; labelAr: string }) => referentialLabel(item, language);
  const chosenSkills = new Set(value.skills.map((skill) => skill.id));

  const choices = (
    items: ReferentialItem[],
    selected: string | null,
    onSelect: (item: ReferentialItem | null) => void,
  ) => (
    <ChoiceChips
      options={["", ...items.map((item) => item.id)]}
      selected={[selected ?? ""]}
      onToggle={(id) => onSelect(items.find((item) => item.id === id) ?? null)}
      labelOf={(id) => {
        const item = items.find((entry) => entry.id === id);
        return item === undefined ? t("jobs.filters.any") : label(item);
      }}
    />
  );

  return (
    <ScrollView
      style={styles.panel}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <AppText variant="label">{t("jobs.filters.occupation")}</AppText>
      {value.occupation === null ? (
        <AppText tone="muted">{t("jobs.filters.occupationNone")}</AppText>
      ) : (
        <View style={styles.row}>
          <Tag
            label={label(value.occupation)}
            removeLabel={t("jobs.filters.occupationRemove")}
            onRemove={() => edit({ occupation: null })}
          />
        </View>
      )}
      <Input
        label={t("jobs.filters.occupationSearch")}
        value={occupations.query}
        onChangeText={occupations.setQuery}
        autoCorrect={false}
        maxLength={64}
      />
      <View style={styles.row}>
        {(occupations.results ?? []).map((item) => (
          <Button
            key={item.id}
            label={label(item)}
            variant="secondary"
            onPress={() => {
              edit({ occupation: item });
              occupations.setQuery("");
            }}
          />
        ))}
      </View>

      <AppText variant="label">{t("discovery.filters.skills", { max: MAX_SKILL_FILTERS })}</AppText>
      <View style={styles.row}>
        {value.skills.map((skill) => (
          <Tag
            key={skill.id}
            label={label(skill)}
            removeLabel={t("recruiter.editor.remove")}
            onRemove={() => edit({ skills: value.skills.filter((item) => item.id !== skill.id) })}
          />
        ))}
      </View>
      {value.skills.length < MAX_SKILL_FILTERS ? (
        <>
          <Input
            label={t("videoCv.fields.skillSearch")}
            value={skills.query}
            onChangeText={skills.setQuery}
            autoCorrect={false}
            maxLength={64}
          />
          <View style={styles.row}>
            {(skills.results ?? [])
              .filter((item) => !chosenSkills.has(item.id))
              .map((item) => (
                <Button
                  key={item.id}
                  label={label(item)}
                  variant="secondary"
                  onPress={() => {
                    edit({ skills: [...value.skills, item] });
                    skills.setQuery("");
                  }}
                />
              ))}
          </View>
        </>
      ) : null}

      <CityPicker
        token={token}
        language={language}
        value={value.city}
        onChange={(city) => edit({ city })}
      />
      <AppText variant="label">{t("discovery.filters.region")}</AppText>
      {choices(lists.regions, value.region?.id ?? null, (region) => edit({ region }))}

      <AppText variant="label">{t("discovery.filters.experience")}</AppText>
      <ChoiceChips
        options={["", ...EXPERIENCE_FILTERS]}
        selected={[value.experience ?? ""]}
        onToggle={(choice) => edit({ experience: choice === "" ? null : choice })}
        labelOf={(choice) =>
          choice === ""
            ? t("jobs.filters.any")
            : choice === "beginner"
              ? t("discovery.beginner")
              : t("discovery.filters.atLeast", { count: Number(choice) })
        }
      />

      <AppText variant="label">{t("discovery.filters.availability")}</AppText>
      <Checkbox
        label={t("discovery.filters.immediateOnly")}
        checked={value.immediateOnly}
        onChange={(immediateOnly) => edit({ immediateOnly })}
      />
      <Input
        label={t("discovery.filters.availableBy")}
        value={value.availableBy}
        onChangeText={(availableBy) => edit({ availableBy })}
        placeholder="AAAA-MM-JJ"
        maxLength={10}
        error={availableByError(value.availableBy) ? t("recruiter.form.date") : undefined}
      />

      <AppText variant="label">{t("discovery.filters.workType")}</AppText>
      <ChoiceChips
        options={["", ...WORK_TYPES]}
        selected={[value.workType ?? ""]}
        onToggle={(type) => edit({ workType: type === "" ? null : type })}
        labelOf={(type) => (type === "" ? t("jobs.filters.any") : t(`profile.workTypes.${type}`))}
      />

      <AppText variant="label">{t("jobs.detail.languages")}</AppText>
      {choices(lists.languages, value.language?.id ?? null, (item) =>
        edit({ language: item, languageMinLevel: item === null ? null : value.languageMinLevel }),
      )}
      {value.language === null ? null : (
        <ChoiceChips
          options={["", ...LEVELS]}
          selected={[value.languageMinLevel ?? ""]}
          onToggle={(level) => edit({ languageMinLevel: level === "" ? null : level })}
          labelOf={(level) =>
            level === "" ? t("recruiter.editor.anyLevel") : t(`sections.languages.levels.${level}`)
          }
        />
      )}

      <AppText variant="label">{t("discovery.filters.education")}</AppText>
      {choices(lists.educationLevels, value.educationLevelId, (item) =>
        edit({ educationLevelId: item?.id ?? null }),
      )}

      <AppText variant="caption" tone="muted">
        {t("discovery.filters.unavailable")}
      </AppText>
      <View style={styles.row}>
        <Button
          label={t("jobs.filters.apply")}
          onPress={onApply}
          disabled={availableByError(value.availableBy)}
        />
        <Button label={t("jobs.filters.reset")} variant="secondary" onPress={onReset} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});

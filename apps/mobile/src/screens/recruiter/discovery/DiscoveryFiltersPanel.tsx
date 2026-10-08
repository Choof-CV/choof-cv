import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Checkbox,
  Input,
  OptionChip,
  OptionGroup,
} from "../../../components/index.ts";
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
import { spacing } from "../../../theme/tokens.ts";
import { ChoiceChips, CityPicker } from "../../candidate/ProfileFields.tsx";
import { Tag } from "../../candidate/sections/SectionParts.tsx";

const LEVELS: readonly LanguageLevel[] = ["BASIC", "INTERMEDIATE", "FLUENT", "NATIVE"];

/** Recherche serveur dans un référentiel (2 lettres au moins, une requête par pause de saisie). */
function useSearch(search: (q: string) => Promise<ReferentialItem[]>) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const term = query.trim();
  useEffect(() => {
    setFailed(false);
    if (term.length < 2) {
      setResults(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void search(term)
        .then((items) => {
          if (!cancelled) setResults(items);
        })
        .catch(() => {
          if (!cancelled) {
            setResults(null);
            setFailed(true);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, search]);
  return { query, setQuery, results, failed };
}

/**
 * Filtres du fil (CDC §7.3) disponibles dans le profil candidat : métier, compétences, ville, région ou zone de
 * mobilité, expérience, disponibilité, type de poste, langue et niveau, niveau de formation. Contenu de la
 * feuille de filtres : appliqués avec son bouton.
 */
export function DiscoveryFiltersPanel({
  token,
  language,
  value,
  onChange,
}: {
  token: string;
  language: Language;
  value: DiscoveryFilters;
  onChange: (filters: DiscoveryFilters) => void;
}) {
  const { t } = useTranslation();
  const [referencesFailed, setReferencesFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [lists, setLists] = useState<{
    regions: ReferentialItem[];
    languages: ReferentialItem[];
    educationLevels: ReferentialItem[];
    sectors: ReferentialItem[];
    contracts: ReferentialItem[];
    responsibilities: ReferentialItem[];
    domains: ReferentialItem[];
  }>({
    regions: [],
    languages: [],
    educationLevels: [],
    sectors: [],
    contracts: [],
    responsibilities: [],
    domains: [],
  });

  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      referentialsApi.regions(token),
      referentialsApi.languages(token),
      referentialsApi.educationLevels(token),
      referentialsApi.sectors(token),
      referentialsApi.contractTypes(token),
      referentialsApi.responsibilityLevels(token),
      referentialsApi.educationDomains(token),
    ]).then(
      ([regions, languages, educationLevels, sectors, contracts, responsibilities, domains]) => {
        if (cancelled) return;
        setReferencesFailed(
          [regions, languages, educationLevels, sectors, contracts, responsibilities, domains].some(
            (result) => !result.ok,
          ),
        );
        setLists({
          regions: regions.ok ? regions.data.items : [],
          languages: languages.ok ? languages.data.items : [],
          educationLevels: educationLevels.ok ? educationLevels.data.items : [],
          sectors: sectors.ok ? sectors.data.items : [],
          contracts: contracts.ok ? contracts.data.items : [],
          responsibilities: responsibilities.ok ? responsibilities.data.items : [],
          domains: domains.ok ? domains.data.items : [],
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, revision]);

  const occupations = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.occupations(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
      },
      [token],
    ),
  );
  const skills = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.skills(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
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
    <View style={styles.panel}>
      {referencesFailed || occupations.failed || skills.failed ? (
        <View>
          <AppText tone="danger">
            {t(
              referencesFailed ? "searchPreferences.loadFailed" : "searchPreferences.searchFailed",
            )}
          </AppText>
          {referencesFailed ? (
            <Button label={t("common.retry")} onPress={() => setRevision((value) => value + 1)} />
          ) : null}
        </View>
      ) : null}
      <AppText variant="h3" style={styles.heading}>
        {t("jobs.filters.occupation")}
      </AppText>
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
        icon="search"
        value={occupations.query}
        onChangeText={occupations.setQuery}
        autoCorrect={false}
        maxLength={64}
      />
      <OptionGroup>
        {(occupations.results ?? []).map((item) => (
          <OptionChip
            key={item.id}
            label={label(item)}
            selected={value.occupation?.id === item.id}
            onPress={() => {
              edit({ occupation: item });
              occupations.setQuery("");
            }}
          />
        ))}
      </OptionGroup>

      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.skills", { max: MAX_SKILL_FILTERS })}
      </AppText>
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
            icon="search"
            value={skills.query}
            onChangeText={skills.setQuery}
            autoCorrect={false}
            maxLength={64}
          />
          <OptionGroup>
            {(skills.results ?? [])
              .filter((item) => !chosenSkills.has(item.id))
              .map((item) => (
                <OptionChip
                  key={item.id}
                  label={label(item)}
                  selected={false}
                  onPress={() => {
                    edit({ skills: [...value.skills, item] });
                    skills.setQuery("");
                  }}
                />
              ))}
          </OptionGroup>
        </>
      ) : null}

      <CityPicker
        token={token}
        language={language}
        value={value.city}
        onChange={(city) => edit({ city })}
      />
      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.region")}
      </AppText>
      {choices(lists.regions, value.region?.id ?? null, (region) => edit({ region }))}

      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.experience")}
      </AppText>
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

      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.availability")}
      </AppText>
      <Checkbox
        card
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

      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.workType")}
      </AppText>
      <ChoiceChips
        options={["", ...WORK_TYPES]}
        selected={[value.workType ?? ""]}
        onToggle={(type) => edit({ workType: type === "" ? null : type })}
        labelOf={(type) => (type === "" ? t("jobs.filters.any") : t(`profile.workTypes.${type}`))}
      />

      <AppText variant="h3" style={styles.heading}>
        {t("jobs.detail.languages")}
      </AppText>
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

      <AppText variant="h3" style={styles.heading}>
        {t("discovery.filters.education")}
      </AppText>
      {choices(lists.educationLevels, value.educationLevelId, (item) =>
        edit({ educationLevelId: item?.id ?? null }),
      )}

      <AppText variant="caption" tone="muted" style={styles.heading}>
        {t("discovery.filters.unavailable")}
      </AppText>
      <AppText variant="h3">{t("searchPreferences.sector")}</AppText>
      {choices(lists.sectors, value.sectorId ?? null, (item) =>
        edit({ sectorId: item?.id ?? null }),
      )}
      <AppText variant="h3">{t("searchPreferences.responsibility")}</AppText>
      {choices(lists.responsibilities, value.responsibilityLevelId ?? null, (item) =>
        edit({ responsibilityLevelId: item?.id ?? null }),
      )}
      <AppText variant="h3">{t("searchPreferences.domain")}</AppText>
      {choices(lists.domains, value.educationDomainId ?? null, (item) =>
        edit({ educationDomainId: item?.id ?? null }),
      )}
      <AppText variant="h3">{t("searchPreferences.remote")}</AppText>
      <ChoiceChips
        options={["", "true", "false"]}
        selected={[value.remoteWork == null ? "" : String(value.remoteWork)]}
        labelOf={(id) =>
          t(id === "" ? "jobs.filters.any" : id === "true" ? "common.yes" : "common.no")
        }
        onToggle={(id) => edit({ remoteWork: id === "" ? null : id === "true" })}
      />
      <AppText variant="h3">{t("searchPreferences.contracts")}</AppText>
      {choices(lists.contracts, value.contractTypeId ?? null, (item) =>
        edit({ contractTypeId: item?.id ?? null }),
      )}
      <Input
        label={t("searchPreferences.education")}
        value={value.educationQuery ?? ""}
        onChangeText={(educationQuery) => edit({ educationQuery })}
        maxLength={64}
      />
      <Input
        label={t("searchPreferences.certification")}
        value={value.certificationQuery ?? ""}
        onChangeText={(certificationQuery) => edit({ certificationQuery })}
        maxLength={64}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: spacing.ms,
  },
  heading: {
    marginTop: spacing.ms,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});

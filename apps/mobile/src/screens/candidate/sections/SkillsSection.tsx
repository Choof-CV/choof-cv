import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, Input, Loading } from "../../../components/index.ts";
import {
  type CandidateSkill,
  describeSectionError,
  sectionsApi,
  type SectionErrorKey,
} from "../../../services/candidateSections/index.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import {
  confirmDeletion,
  Feedback,
  type SectionProps,
  SectionStatus,
  sectionStyles,
  Tag,
  useSectionList,
} from "./SectionParts.tsx";
import { SkillProposals } from "./SkillProposals.tsx";

type Message = { key: SectionErrorKey | "sections.saved" | "sections.deleted"; ok: boolean };

/**
 * Compétences (CDC §6.2 « tags sélectionnables et ajout manuel contrôlé ») : recherche serveur dans le
 * référentiel (compétences validées et actives uniquement, normalisation 3.A.2), ajout d'une étiquette,
 * retrait ; proposition d'une compétence absente du catalogue (en attente de validation, jamais un tag).
 */
export function SkillsSection({
  token,
  language,
  profileExists,
  onSessionExpired,
  onCount,
}: SectionProps) {
  const { t } = useTranslation();
  const fetch = useCallback(() => sectionsApi.skills.list(token), [token]);
  const { state, setState, reload } = useSectionList<CandidateSkill>(
    fetch,
    onSessionExpired,
    onCount,
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const term = query.trim();

  useEffect(() => {
    setSearchFailed(false);
    if (term.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    // Une requête par pause de saisie, pas à chaque lettre.
    const timer = setTimeout(() => {
      void referentialsApi.skills(token, { q: term, limit: 20 }).then((result) => {
        if (!cancelled) {
          setResults(result.ok ? result.data.items : null);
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

  const fail = (error: Parameters<typeof describeSectionError>[0]) => {
    const view = describeSectionError(error);
    if (view.sessionExpired) onSessionExpired();
    setMessage({ key: view.key, ok: false });
  };

  const add = async (skill: ReferentialItem) => {
    setBusy(true);
    setMessage(null);
    const result = await sectionsApi.skills.add(token, skill.id);
    setBusy(false);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    const added = result.data.skill;
    setState((current) =>
      current.status === "ready" ? { status: "ready", items: [...current.items, added] } : current,
    );
    setQuery("");
    setMessage({ key: "sections.saved", ok: true });
  };

  const remove = (skill: CandidateSkill) =>
    confirmDeletion(t, () => {
      void (async () => {
        setBusy(true);
        setMessage(null);
        const result = await sectionsApi.skills.remove(token, skill.id);
        setBusy(false);
        if (!result.ok && !(result.error.kind === "http" && result.error.status === 404)) {
          fail(result.error);
          return;
        }
        // Retirée (ou déjà absente) : la compétence ne figure plus dans le profil.
        setState((current) =>
          current.status === "ready"
            ? { status: "ready", items: current.items.filter((item) => item.id !== skill.id) }
            : current,
        );
        setMessage({ key: "sections.deleted", ok: true });
      })();
    });

  if (!profileExists || state.status !== "ready") {
    return (
      <Card
        title={t("sections.skills.title")}
        icon="tag"
        collapsible
        defaultOpen
        count={state.status === "ready" ? state.items.length : undefined}
      >
        {!profileExists ? (
          <AppText tone="muted">{t("sections.profileFirst")}</AppText>
        ) : (
          <SectionStatus state={state} onRetry={() => void reload()} />
        )}
      </Card>
    );
  }

  const owned = new Set(state.items.map((item) => item.id));
  const available = results?.filter((item) => !owned.has(item.id)) ?? null;

  return (
    <Card
      title={t("sections.skills.title")}
      icon="tag"
      collapsible
      defaultOpen
      count={state.status === "ready" ? state.items.length : undefined}
    >
      {state.items.length === 0 ? (
        <AppText tone="muted">{t("sections.skills.empty")}</AppText>
      ) : (
        <View style={sectionStyles.tags}>
          {state.items.map((skill) => {
            const label = referentialLabel(skill, language);
            return (
              <Tag
                key={skill.id}
                label={label}
                removeLabel={t("sections.skills.remove", { label })}
                disabled={busy}
                onRemove={() => remove(skill)}
              />
            );
          })}
        </View>
      )}
      <Input
        label={t("sections.skills.search")}
        value={query}
        onChangeText={setQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {term.length > 0 && term.length < 2 ? (
        <AppText variant="caption" tone="muted">
          {t("sections.skills.searchHint")}
        </AppText>
      ) : null}
      {searchFailed ? <AppText tone="danger">{t("searchPreferences.searchFailed")}</AppText> : null}
      {searching ? <Loading label={t("sections.skills.searching")} /> : null}
      {!searching && available !== null && available.length === 0 ? (
        <AppText variant="caption" tone="muted">
          {t("sections.skills.noResults")}
        </AppText>
      ) : null}
      {!searching && available !== null && available.length > 0 ? (
        <View style={sectionStyles.tags}>
          {available.map((skill) => (
            <Button
              key={skill.id}
              label={referentialLabel(skill, language)}
              variant="secondary"
              disabled={busy}
              onPress={() => void add(skill)}
            />
          ))}
        </View>
      ) : null}
      <Feedback message={message} />
      <SkillProposals
        token={token}
        suggestion={!searching && available !== null && available.length === 0 ? term : ""}
        onSessionExpired={onSessionExpired}
      />
    </Card>
  );
}

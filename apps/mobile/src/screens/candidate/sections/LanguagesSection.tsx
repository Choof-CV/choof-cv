import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Card, ErrorState, Input, Loading } from "../../../components/index.ts";
import {
  type CandidateLanguage,
  describeSectionError,
  LANGUAGE_LEVELS,
  type LanguageLevel,
  sectionsApi,
  type SectionErrorKey,
} from "../../../services/candidateSections/index.ts";
import {
  filterReferentials,
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import { ChoiceChips } from "../ProfileFields.tsx";
import {
  confirmDeletion,
  Feedback,
  ItemRow,
  type SectionProps,
  SectionStatus,
  sectionStyles,
  useSectionList,
} from "./SectionParts.tsx";

type Message = { key: SectionErrorKey | "sections.saved" | "sections.deleted"; ok: boolean };

/** Ajout : langue choisie (ou pas encore) et niveau ; modification : niveau d'une langue déclarée. */
type Editor =
  | { mode: "add"; chosen: ReferentialItem | null; level: LanguageLevel | null }
  | { mode: "edit"; entry: CandidateLanguage; level: LanguageLevel };

/**
 * Langues et niveau déclaré (CDC §6.2), référentiel `languages` (lignes actives, quelques dizaines :
 * lues une fois à la première ouverture de l'ajout, puis filtrées sur l'appareil).
 */
export function LanguagesSection({
  token,
  language,
  profileExists,
  onSessionExpired,
  onCount,
}: SectionProps) {
  const { t } = useTranslation();
  const fetch = useCallback(() => sectionsApi.languages.list(token), [token]);
  const { state, refresh, reload } = useSectionList<CandidateLanguage>(
    fetch,
    onSessionExpired,
    onCount,
  );
  const [editor, setEditor] = useState<Editor | null>(null);
  const [catalog, setCatalog] = useState<ReferentialItem[] | null>(null);
  const [catalogError, setCatalogError] = useState<SectionErrorKey | null>(null);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const openAdd = async () => {
    setEditor({ mode: "add", chosen: null, level: null });
    setQuery("");
    setMessage(null);
    if (catalog === null) {
      setCatalogError(null);
      const result = await referentialsApi.languages(token);
      if (result.ok) {
        setCatalog(result.data.items);
        return;
      }
      const view = describeSectionError(result.error);
      if (view.sessionExpired) onSessionExpired();
      setCatalogError(view.key);
    }
  };
  const fail = (error: Parameters<typeof describeSectionError>[0]) => {
    const view = describeSectionError(error);
    if (view.sessionExpired) onSessionExpired();
    if (view.key === "sections.errors.notFound") {
      setEditor(null);
      void refresh();
    }
    setMessage({ key: view.key, ok: false });
  };

  const save = async () => {
    if (editor === null || editor.level === null) return;
    if (editor.mode === "add" && editor.chosen === null) return;
    setBusy(true);
    const result =
      editor.mode === "add"
        ? await sectionsApi.languages.add(token, editor.chosen?.id ?? "", editor.level)
        : await sectionsApi.languages.changeLevel(token, editor.entry.language.id, editor.level);
    setBusy(false);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    setEditor(null);
    setMessage({ key: "sections.saved", ok: true });
    await refresh();
  };

  const remove = (entry: CandidateLanguage) =>
    confirmDeletion(t, () => {
      void (async () => {
        setBusy(true);
        const result = await sectionsApi.languages.remove(token, entry.language.id);
        setBusy(false);
        if (!result.ok) {
          fail(result.error);
          return;
        }
        setMessage({ key: "sections.deleted", ok: true });
        await refresh();
      })();
    });

  const levelChips = (selected: LanguageLevel | null, onSelect: (level: LanguageLevel) => void) => (
    <ChoiceChips
      options={LANGUAGE_LEVELS}
      selected={selected === null ? [] : [selected]}
      onToggle={onSelect}
      labelOf={(level) => t(`sections.languages.levels.${level}`)}
    />
  );

  const renderEditor = (current: Editor) => {
    if (current.mode === "edit") {
      const name = referentialLabel(current.entry.language, language);
      return (
        <View style={sectionStyles.form}>
          <AppText variant="label">
            {t("sections.languages.chooseLevel", { language: name })}
          </AppText>
          {levelChips(current.level, (level) => setEditor({ ...current, level }))}
        </View>
      );
    }
    if (current.chosen !== null) {
      const name = referentialLabel(current.chosen, language);
      return (
        <View style={sectionStyles.form}>
          <View style={sectionStyles.actions}>
            <Button
              label={name}
              variant="secondary"
              selected
              onPress={() => setEditor({ ...current, chosen: null })}
            />
          </View>
          <AppText variant="label">
            {t("sections.languages.chooseLevel", { language: name })}
          </AppText>
          {levelChips(current.level, (level) => setEditor({ ...current, level }))}
        </View>
      );
    }
    if (catalog === null) {
      return catalogError === null ? (
        <Loading label={t("sections.loading")} />
      ) : (
        <ErrorState
          title={t(catalogError)}
          retryLabel={t("common.retry")}
          onRetry={() => void openAdd()}
        />
      );
    }
    if (catalog.length === 0) {
      return <AppText tone="muted">{t("sections.languages.listEmpty")}</AppText>;
    }
    const declared = new Set(
      state.status === "ready" ? state.items.map((item) => item.language.id) : [],
    );
    const matches = filterReferentials(
      catalog.filter((item) => !declared.has(item.id)),
      query,
    );
    return (
      <View style={sectionStyles.form}>
        <Input
          label={t("sections.languages.search")}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          maxLength={64}
        />
        {matches.length === 0 ? (
          <AppText variant="caption" tone="muted">
            {t("sections.languages.noResults")}
          </AppText>
        ) : (
          <View style={sectionStyles.tags}>
            {matches.map((item) => (
              <Button
                key={item.id}
                label={referentialLabel(item, language)}
                variant="secondary"
                onPress={() => setEditor({ ...current, chosen: item })}
              />
            ))}
          </View>
        )}
      </View>
    );
  };

  const canSave =
    editor !== null && editor.level !== null && (editor.mode === "edit" || editor.chosen !== null);

  return (
    <Card
      title={t("sections.languages.title")}
      icon="languages"
      collapsible
      count={state.status === "ready" ? state.items.length : undefined}
    >
      {!profileExists ? (
        <AppText tone="muted">{t("sections.profileFirst")}</AppText>
      ) : state.status !== "ready" ? (
        <SectionStatus state={state} onRetry={() => void reload()} />
      ) : (
        <>
          {state.items.length === 0 && editor === null ? (
            <AppText tone="muted">{t("sections.languages.empty")}</AppText>
          ) : null}
          {editor?.mode === "add"
            ? null
            : state.items.map((entry) => {
                const name = referentialLabel(entry.language, language);
                if (editor?.mode === "edit" && editor.entry.language.id === entry.language.id) {
                  return <ItemRow key={entry.language.id}>{renderEditor(editor)}</ItemRow>;
                }
                return (
                  <ItemRow key={entry.language.id}>
                    <AppText variant="label">{name}</AppText>
                    <AppText tone="muted">{t(`sections.languages.levels.${entry.level}`)}</AppText>
                    {editor === null ? (
                      <View style={sectionStyles.actions}>
                        <Button
                          label={t("sections.edit")}
                          variant="secondary"
                          disabled={busy}
                          accessibilityHint={name}
                          onPress={() => {
                            setMessage(null);
                            setEditor({ mode: "edit", entry, level: entry.level });
                          }}
                        />
                        <Button
                          label={t("sections.delete")}
                          variant="secondary"
                          disabled={busy}
                          accessibilityHint={name}
                          onPress={() => remove(entry)}
                        />
                      </View>
                    ) : null}
                  </ItemRow>
                );
              })}
          {editor?.mode === "add" ? renderEditor(editor) : null}
          <Feedback message={message} />
          {editor === null ? (
            <Button label={t("sections.add")} disabled={busy} onPress={() => void openAdd()} />
          ) : (
            <View style={sectionStyles.actions}>
              <Button
                label={t("sections.save")}
                onPress={() => void save()}
                loading={busy}
                disabled={!canSave}
              />
              <Button
                label={t("sections.cancel")}
                variant="secondary"
                disabled={busy}
                onPress={() => {
                  setEditor(null);
                  setMessage(null);
                }}
              />
            </View>
          )}
        </>
      )}
    </Card>
  );
}

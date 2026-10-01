import { useEvent } from "expo";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Input, Loading } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { LabelledRef } from "../../../services/candidateProfile/types.ts";
import {
  referentialLabel,
  referentialsApi,
  type ReferentialItem,
} from "../../../services/referentials/index.ts";
import {
  VIDEO_GUIDE_STEPS,
  type VideoCv,
  type VideoCvMetadataInput,
  type VideoCvSettings,
} from "../../../services/videoCv/index.ts";
import { colors, radius, spacing } from "../../../theme/tokens.ts";
import { Tag } from "../sections/SectionParts.tsx";

/** Guide à l'écran (§6.3) : cinq points à aborder, limites de durée réglées par l'administration. */
export function VideoGuide({ settings }: { settings: VideoCvSettings }) {
  const { t } = useTranslation();
  return (
    <View style={styles.guide} accessibilityRole="summary">
      <AppText variant="label">{t("videoCv.guide.title")}</AppText>
      {VIDEO_GUIDE_STEPS.map((step, index) => (
        <View key={step} style={styles.guideStep}>
          <AppText variant="label" tone="muted">
            {String(index + 1)}.
          </AppText>
          <View style={styles.guideText}>
            <AppText variant="label">{t(`videoCv.guide.steps.${step}.title`)}</AppText>
            <AppText variant="caption" tone="muted">
              {t(`videoCv.guide.steps.${step}.hint`)}
            </AppText>
          </View>
        </View>
      ))}
      <AppText variant="caption" tone="muted">
        {t("videoCv.guide.limits", {
          min: settings.minDurationSeconds,
          max: settings.maxDurationSeconds,
        })}
      </AppText>
    </View>
  );
}

/** Lecteur vertical (9:16) : vidéo locale (aperçu) ou vidéo privée lue avec la session. */
export function VideoPlayer({ uri, token }: { uri: string; token?: string }) {
  const { t } = useTranslation();
  const player = useVideoPlayer(
    token === undefined ? { uri } : { uri, headers: { Authorization: `Bearer ${token}` } },
    (instance) => {
      instance.loop = false;
    },
  );
  const { status } = useEvent(player, "statusChange", { status: player.status });
  return (
    <View style={styles.player}>
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        nativeControls
        contentFit="contain"
        accessibilityLabel={t("videoCv.player")}
      />
      {status === "loading" ? <Loading label={t("sections.loading")} /> : null}
      {status === "error" ? (
        <AppText tone="danger" style={styles.playerError}>
          {t("videoCv.playbackFailed")}
        </AppText>
      ) : null}
    </View>
  );
}

/** Recherche serveur dans un référentiel (2 lettres au moins, pause de saisie). */
function useSearch(
  search: (q: string) => Promise<ReferentialItem[]>,
): [string, (q: string) => void, ReferentialItem[] | null, boolean] {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const term = query.trim();
  useEffect(() => {
    if (term.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void search(term).then((items) => {
        if (!cancelled) {
          setResults(items);
          setSearching(false);
        }
      });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, search]);
  return [query, setQuery, results, searching];
}

/**
 * Titre, catégorie métier (référentiel des métiers) et compétences mises en avant (référentiel des
 * compétences validées) ; enregistrés ensemble (PUT).
 */
export function VideoMetadataEditor({
  token,
  language,
  videoCv,
  busy,
  onSave,
}: {
  token: string;
  language: Language;
  videoCv: VideoCv;
  busy: boolean;
  onSave: (metadata: VideoCvMetadataInput) => void;
}) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(videoCv.title ?? "");
  const [occupation, setOccupation] = useState<LabelledRef | null>(videoCv.occupation);
  const [skills, setSkills] = useState<LabelledRef[]>(videoCv.skills);
  const [occupationQuery, setOccupationQuery, occupations, searchingOccupations] = useSearch(
    async (q) => {
      const result = await referentialsApi.occupations(token, { q, limit: 20 });
      return result.ok ? result.data.items : [];
    },
  );
  const [skillQuery, setSkillQuery, skillResults, searchingSkills] = useSearch(async (q) => {
    const result = await referentialsApi.skills(token, { q, limit: 20 });
    return result.ok ? result.data.items : [];
  });

  const chosen = new Set(skills.map((skill) => skill.id));
  return (
    <View style={styles.editor}>
      <Input
        label={t("videoCv.fields.title")}
        value={title}
        onChangeText={setTitle}
        maxLength={80}
      />
      <AppText variant="label">{t("videoCv.fields.occupation")}</AppText>
      {occupation === null ? (
        <AppText tone="muted">{t("videoCv.fields.occupationNone")}</AppText>
      ) : (
        <View style={styles.tags}>
          <Tag
            label={referentialLabel(occupation, language)}
            removeLabel={t("videoCv.fields.occupationRemove")}
            onRemove={() => setOccupation(null)}
          />
        </View>
      )}
      <Input
        label={t("videoCv.fields.occupationSearch")}
        value={occupationQuery}
        onChangeText={setOccupationQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {searchingOccupations ? <Loading label={t("sections.skills.searching")} /> : null}
      {occupations !== null && !searchingOccupations ? (
        occupations.length === 0 ? (
          <AppText variant="caption" tone="muted">
            {t("videoCv.fields.noResults")}
          </AppText>
        ) : (
          <View style={styles.tags}>
            {occupations.map((item) => (
              <Button
                key={item.id}
                label={referentialLabel(item, language)}
                variant="secondary"
                onPress={() => {
                  setOccupation(item);
                  setOccupationQuery("");
                }}
              />
            ))}
          </View>
        )
      ) : null}
      <AppText variant="label">{t("videoCv.fields.skills")}</AppText>
      {skills.length === 0 ? (
        <AppText tone="muted">{t("videoCv.fields.skillsNone")}</AppText>
      ) : (
        <View style={styles.tags}>
          {skills.map((skill) => {
            const label = referentialLabel(skill, language);
            return (
              <Tag
                key={skill.id}
                label={label}
                removeLabel={t("sections.skills.remove", { label })}
                onRemove={() => setSkills(skills.filter((item) => item.id !== skill.id))}
              />
            );
          })}
        </View>
      )}
      <Input
        label={t("videoCv.fields.skillSearch")}
        value={skillQuery}
        onChangeText={setSkillQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {searchingSkills ? <Loading label={t("sections.skills.searching")} /> : null}
      {skillResults !== null && !searchingSkills ? (
        <View style={styles.tags}>
          {skillResults
            .filter((item) => !chosen.has(item.id))
            .map((item) => (
              <Button
                key={item.id}
                label={referentialLabel(item, language)}
                variant="secondary"
                disabled={skills.length >= 10}
                onPress={() => {
                  setSkills([...skills, item]);
                  setSkillQuery("");
                }}
              />
            ))}
        </View>
      ) : null}
      <Button
        label={t("videoCv.saveMetadata")}
        variant="secondary"
        loading={busy}
        onPress={() =>
          onSave({
            title: title.trim() === "" ? null : title.trim(),
            occupationId: occupation?.id ?? null,
            skillIds: skills.map((skill) => skill.id),
          })
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  guide: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  guideStep: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  guideText: {
    flex: 1,
    gap: spacing.xs,
  },
  player: {
    width: "100%",
    maxWidth: 320,
    aspectRatio: 9 / 16,
    alignSelf: "center",
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: "#000000",
    justifyContent: "center",
  },
  playerError: {
    textAlign: "center",
    padding: spacing.md,
  },
  editor: {
    gap: spacing.md,
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
});

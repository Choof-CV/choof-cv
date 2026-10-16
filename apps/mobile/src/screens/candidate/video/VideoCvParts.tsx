import { useEvent } from "expo";
import type { Subtitles } from "../../../services/videoCv/subtitles.ts";
import { SubtitleOverlay, usePlaybackPosition } from "./SubtitleOverlay.tsx";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Input,
  Loading,
  OptionChip,
  OptionGroup,
} from "../../../components/index.ts";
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
          <View style={styles.guideNumber}>
            <AppText variant="caption" style={styles.guideNumberText}>
              {String(index + 1)}
            </AppText>
          </View>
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
/** Durée de lecture à partir de laquelle une vidéo d'annonce compte comme « vue » (§7.5). */
export const WATCHED_SECONDS = 2;

export function VideoPlayer({
  uri,
  token,
  subtitles,
  onWatched,
}: {
  uri: string;
  token?: string;
  /** Sous-titres affichés par-dessus la vidéo (§6.3). */
  subtitles?: Subtitles | null;
  /** Appelé une fois, quand la vidéo a été lue au moins `WATCHED_SECONDS` (vue réelle, §7.5). */
  onWatched?: () => void;
}) {
  const { t } = useTranslation();
  const player = useVideoPlayer(
    token === undefined ? { uri } : { uri, headers: { Authorization: `Bearer ${token}` } },
    (instance) => {
      instance.loop = false;
      instance.timeUpdateEventInterval = 0.5;
    },
  );
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const watched = useRef(false);
  useEffect(() => {
    if (onWatched === undefined) return;
    const subscription = player.addListener("timeUpdate", ({ currentTime }) => {
      if (watched.current || currentTime < WATCHED_SECONDS) return;
      watched.current = true;
      onWatched();
    });
    return () => subscription.remove();
  }, [player, onWatched]);
  const positionMs = usePlaybackPosition(player, (subtitles?.cues.length ?? 0) > 0);
  return (
    <View style={styles.stage}>
      <View style={styles.player}>
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          nativeControls
          contentFit="contain"
          accessibilityLabel={t("videoCv.player")}
        />
        <SubtitleOverlay subtitles={subtitles} positionMs={positionMs} style={styles.subtitles} />
        {status === "loading" ? <Loading inverse label={t("sections.loading")} /> : null}
        {status === "error" ? (
          <AppText tone="inverse" style={styles.playerError}>
            {t("videoCv.playbackFailed")}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

/** Recherche serveur dans un référentiel (2 lettres au moins, pause de saisie). */
function useSearch(
  search: (q: string) => Promise<ReferentialItem[]>,
): [string, (q: string) => void, ReferentialItem[] | null, boolean, boolean] {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ReferentialItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const term = query.trim();
  useEffect(() => {
    setFailed(false);
    if (term.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      void search(term)
        .then((items) => {
          if (!cancelled) {
            setResults(items);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setResults(null);
            setFailed(true);
            setSearching(false);
          }
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, search]);
  return [query, setQuery, results, searching, failed];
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
  const [
    occupationQuery,
    setOccupationQuery,
    occupations,
    searchingOccupations,
    occupationsFailed,
  ] = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.occupations(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
      },
      [token],
    ),
  );
  const [skillQuery, setSkillQuery, skillResults, searchingSkills, skillsFailed] = useSearch(
    useCallback(
      async (q: string) => {
        const result = await referentialsApi.skills(token, { q, limit: 20 });
        if (!result.ok) throw new Error("Referential search failed");
        return result.data.items;
      },
      [token],
    ),
  );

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
        icon="search"
        value={occupationQuery}
        onChangeText={setOccupationQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {occupationsFailed ? (
        <AppText tone="danger">{t("videoCv.errors.searchFailed")}</AppText>
      ) : null}
      {searchingOccupations ? <Loading label={t("sections.skills.searching")} /> : null}
      {occupations !== null && !searchingOccupations ? (
        occupations.length === 0 ? (
          <AppText variant="caption" tone="muted">
            {t("videoCv.fields.noResults")}
          </AppText>
        ) : (
          <OptionGroup>
            {occupations.map((item) => (
              <OptionChip
                key={item.id}
                label={referentialLabel(item, language)}
                selected={occupation?.id === item.id}
                onPress={() => {
                  setOccupation(item);
                  setOccupationQuery("");
                }}
              />
            ))}
          </OptionGroup>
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
        icon="search"
        value={skillQuery}
        onChangeText={setSkillQuery}
        autoCorrect={false}
        maxLength={64}
      />
      {skillsFailed ? <AppText tone="danger">{t("videoCv.errors.searchFailed")}</AppText> : null}
      {searchingSkills ? <Loading label={t("sections.skills.searching")} /> : null}
      {skillResults !== null && !searchingSkills ? (
        <OptionGroup>
          {skillResults
            .filter((item) => !chosen.has(item.id) && skills.length < 10)
            .map((item) => (
              <OptionChip
                key={item.id}
                label={referentialLabel(item, language)}
                selected={false}
                onPress={() => {
                  setSkills([...skills, item]);
                  setSkillQuery("");
                }}
              />
            ))}
        </OptionGroup>
      ) : null}
      <Button
        label={t("videoCv.saveMetadata")}
        variant="secondary"
        size="md"
        icon="check"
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
  subtitles: { bottom: 72 },
  guide: {
    gap: spacing.ms,
    padding: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.background,
  },
  guideStep: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: spacing.ms,
  },
  guideNumber: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  guideNumberText: {
    color: colors.primaryDark,
    fontWeight: "800",
  },
  guideText: {
    flex: 1,
    gap: spacing.xs,
  },
  stage: {
    alignItems: "center",
    paddingVertical: spacing.ml,
    borderRadius: radius.md,
    backgroundColor: colors.video,
  },
  player: {
    width: "62%",
    maxWidth: 240,
    aspectRatio: 9 / 16,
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

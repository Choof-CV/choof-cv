import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, IconButton, Input, SegmentedControl } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import {
  type CueError,
  cueErrors,
  formatCueTime,
  parseCueTime,
  SUBTITLE_CUE_MAX_MS,
  SUBTITLE_TEXT_MAX_LENGTH,
  SUBTITLES_MAX_CUES,
  type SubtitleCue,
  type SubtitleLanguage,
  type Subtitles,
  splitTranscript,
} from "../../../services/videoCv/subtitles.ts";
import type { VideoCv } from "../../../services/videoCv/types.ts";
import { colors, radius, spacing } from "../../../theme/tokens.ts";

interface Row {
  start: string;
  end: string;
  text: string;
}

const rowOf = (cue: SubtitleCue): Row => ({
  start: formatCueTime(cue.startMs),
  end: formatCueTime(cue.endMs),
  text: cue.text,
});

/** Lignes saisies → phrases ; `null` pour un temps illisible. */
function cuesOf(rows: readonly Row[]): (SubtitleCue | null)[] {
  return rows.map((row) => {
    const startMs = parseCueTime(row.start);
    const endMs = parseCueTime(row.end);
    return startMs === null || endMs === null ? null : { startMs, endMs, text: row.text.trim() };
  });
}

/**
 * Sous-titres du CV vidéo (CDC §6.3 « saisie manuelle ou correction ») : texte complet réparti automatiquement
 * sur la vidéo, puis phrases et temps corrigés. Mêmes règles que l'API ; rien n'est envoyé tant qu'une phrase est
 * invalide. Replié par défaut.
 */
export function VideoSubtitlesEditor({
  videoCv,
  language,
  busy,
  onSave,
}: {
  videoCv: VideoCv;
  language: Language;
  busy: boolean;
  onSave: (subtitles: Subtitles) => void;
}) {
  const { t } = useTranslation();
  const saved = videoCv.subtitles ?? null;
  const [open, setOpen] = useState(false);
  const [subtitleLanguage, setSubtitleLanguage] = useState<SubtitleLanguage>(
    saved?.language ?? (language === "ar" ? "ar" : "fr"),
  );
  const [transcript, setTranscript] = useState("");
  const [rows, setRows] = useState<Row[]>(() => (saved?.cues ?? []).map(rowOf));

  const parsed = useMemo(() => cuesOf(rows), [rows]);
  const errors = useMemo<(CueError | "time" | null)[]>(() => {
    const valid = parsed.every((cue) => cue !== null);
    if (!valid) return parsed.map((cue) => (cue === null ? "time" : null));
    return cueErrors(parsed as SubtitleCue[], videoCv.durationMs);
  }, [parsed, videoCv.durationMs]);
  const ready = rows.length > 0 && errors.every((error) => error === null);
  const update = (index: number, change: Partial<Row>) =>
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...change } : row)));

  const count = saved?.cues.length ?? 0;
  return (
    <View style={styles.block}>
      <Button
        variant="tertiary"
        icon="pencil"
        label={
          count === 0
            ? t("videoCv.subtitles.add")
            : t("videoCv.subtitles.edit", { count: String(count) })
        }
        onPress={() => setOpen(!open)}
      />
      {open ? (
        <View style={styles.block}>
          <AppText variant="caption" tone="muted">
            {t("videoCv.subtitles.hint")}
          </AppText>
          <SegmentedControl
            label={t("videoCv.subtitles.language")}
            value={subtitleLanguage}
            onChange={setSubtitleLanguage}
            options={[
              { value: "fr", label: "Français", lang: "fr" },
              { value: "ar", label: "العربية", lang: "ar" },
            ]}
          />
          <Input
            label={t("videoCv.subtitles.transcript")}
            helper={t("videoCv.subtitles.transcriptHint")}
            value={transcript}
            onChangeText={setTranscript}
            multiline
            maxLength={SUBTITLES_MAX_CUES * SUBTITLE_TEXT_MAX_LENGTH}
          />
          <Button
            variant="secondary"
            size="sm"
            label={t("videoCv.subtitles.distribute")}
            disabled={transcript.trim() === ""}
            onPress={() => setRows(splitTranscript(transcript, videoCv.durationMs).map(rowOf))}
          />
          {rows.map((row, index) => {
            const error = errors[index];
            return (
              <View key={index} style={styles.cue}>
                <View style={styles.cueHeader}>
                  <AppText variant="label">
                    {t("videoCv.subtitles.cue", { n: String(index + 1) })}
                  </AppText>
                  <IconButton
                    icon="trash"
                    label={t("videoCv.subtitles.remove")}
                    onPress={() => setRows((current) => current.filter((_, i) => i !== index))}
                  />
                </View>
                <View style={styles.times}>
                  <View style={styles.grow}>
                    <Input
                      label={t("videoCv.subtitles.start")}
                      value={row.start}
                      onChangeText={(start) => update(index, { start })}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                  <View style={styles.grow}>
                    <Input
                      label={t("videoCv.subtitles.end")}
                      value={row.end}
                      onChangeText={(end) => update(index, { end })}
                      keyboardType="numbers-and-punctuation"
                    />
                  </View>
                </View>
                <Input
                  label={t("videoCv.subtitles.text")}
                  value={row.text}
                  onChangeText={(text) => update(index, { text })}
                  multiline
                  maxLength={SUBTITLE_TEXT_MAX_LENGTH}
                  error={
                    error === null || error === undefined
                      ? undefined
                      : t(`videoCv.subtitles.errors.${error}`)
                  }
                />
              </View>
            );
          })}
          <Button
            variant="secondary"
            size="sm"
            icon="plus"
            label={t("videoCv.subtitles.addCue")}
            disabled={rows.length >= SUBTITLES_MAX_CUES}
            onPress={() => {
              const last = parsed.at(-1);
              const startMs = last === null || last === undefined ? 0 : last.endMs;
              const endMs = Math.min(
                videoCv.durationMs,
                startMs + 3000,
                startMs + SUBTITLE_CUE_MAX_MS,
              );
              setRows((current) => [...current, rowOf({ startMs, endMs, text: "" })]);
            }}
          />
          <View style={styles.actions}>
            <Button
              label={t("videoCv.subtitles.save")}
              disabled={!ready || busy}
              loading={busy}
              onPress={() => onSave({ language: subtitleLanguage, cues: parsed as SubtitleCue[] })}
              style={styles.grow}
            />
            {saved === null ? null : (
              <Button
                variant="secondary"
                label={t("videoCv.subtitles.clear")}
                disabled={busy}
                onPress={() => {
                  setRows([]);
                  onSave({ language: subtitleLanguage, cues: [] });
                }}
              />
            )}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  cue: {
    gap: spacing.xs,
    padding: spacing.ms,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cueHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  times: { flexDirection: "row", gap: spacing.sm },
  actions: { flexDirection: "row", gap: spacing.sm, alignItems: "center" },
  grow: { flex: 1 },
});

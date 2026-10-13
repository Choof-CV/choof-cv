import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  Input,
  Loading,
  Screen,
  useToast,
} from "../../components/index.ts";
import type { RootStackParamList } from "../../navigation/types.ts";
import {
  type LiveEvent,
  liveEventsApi,
  type LiveRole,
  scheduledInstant,
} from "../../services/liveEvents/index.ts";
import { useSession } from "../../state/SessionProvider.tsx";
import { spacing } from "../../theme/tokens.ts";
import { formatLiveDate } from "./LiveEventScreen.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "LiveEvents">;

type Section =
  { status: "loading" } | { status: "ready"; items: LiveEvent[] } | { status: "locked" };

/**
 * Directs (CDC §9.3). Candidat : événements emploi des entreprises vérifiées, et ses pitchs. Entreprise : pitchs des
 * candidats (entreprise vérifiée seulement), et ses événements. Programmer un direct depuis cet écran.
 */
export function LiveEventsScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { state } = useSession();
  const token = state.status === "signedIn" ? state.token : "";
  const role: LiveRole =
    state.status === "signedIn" && state.user.role === "RECRUITER" ? "RECRUITER" : "CANDIDATE";
  const [feed, setFeed] = useState<Section>({ status: "loading" });
  const [mine, setMine] = useState<Section>({ status: "loading" });
  const [form, setForm] = useState<{
    title: string;
    description: string;
    date: string;
    time: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [audience, hosted] = await Promise.all([
      liveEventsApi.feed(token, role),
      liveEventsApi.mine(token, role),
    ]);
    setFeed(audience.ok ? { status: "ready", items: audience.data } : { status: "locked" });
    setMine(hosted.ok ? { status: "ready", items: hosted.data } : { status: "locked" });
  }, [token, role]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const create = async () => {
    if (form === null) return;
    const scheduledAt = scheduledInstant(form.date.trim(), form.time.trim());
    if (form.title.trim().length < 3 || scheduledAt === null) {
      showToast(t("liveEvents.editor.invalid"), { icon: "alert" });
      return;
    }
    setBusy(true);
    const result = await liveEventsApi.create(token, role, {
      title: form.title.trim(),
      description: form.description.trim() === "" ? null : form.description.trim(),
      scheduledAt,
    });
    setBusy(false);
    if (!result.ok) {
      const code =
        result.error.kind === "http"
          ? (result.error.problem as { errors?: { code?: string }[] } | undefined)?.errors?.[0]
              ?.code
          : undefined;
      showToast(
        t(code === "not_verified" ? "liveEvents.errors.notVerified" : "liveEvents.editor.failed"),
        { icon: "alert" },
      );
      return;
    }
    setForm(null);
    navigation.navigate("LiveEvent", { eventId: result.data.id });
  };

  const list = (section: Section, empty: string, locked: string) => {
    if (section.status === "loading") return <Loading label={t("common.loading")} />;
    if (section.status === "locked") return <AppText tone="muted">{locked}</AppText>;
    if (section.items.length === 0) return <AppText tone="muted">{empty}</AppText>;
    return section.items.map((event) => (
      <Pressable
        key={event.id}
        accessibilityRole="button"
        onPress={() => navigation.navigate("LiveEvent", { eventId: event.id })}
      >
        <Card>
          <View style={styles.row}>
            {event.status === "LIVE" ? (
              <Badge label={t("liveEvents.status.LIVE")} tone="success" />
            ) : null}
            <AppText variant="caption" tone="muted">
              {formatLiveDate(event.scheduledAt)}
            </AppText>
          </View>
          <AppText variant="h3">{event.title}</AppText>
          <AppText tone="muted">
            {event.host.name}
            {event.host.headline === null ? "" : ` · ${event.host.headline}`}
          </AppText>
        </Card>
      </Pressable>
    ));
  };

  const candidate = role === "CANDIDATE";
  return (
    <Screen>
      <AppText tone="muted">
        {t(candidate ? "liveEvents.introCandidate" : "liveEvents.introRecruiter")}
      </AppText>
      <AppText variant="h3">
        {t(candidate ? "liveEvents.feedCandidate" : "liveEvents.feedRecruiter")}
      </AppText>
      {list(feed, t("liveEvents.emptyFeed"), t("liveEvents.errors.notVerified"))}

      <AppText variant="h3">
        {t(candidate ? "liveEvents.minePitches" : "liveEvents.mineEvents")}
      </AppText>
      {form === null ? (
        <Button
          icon="plus"
          label={t(candidate ? "liveEvents.newPitch" : "liveEvents.newEvent")}
          onPress={() => setForm({ title: "", description: "", date: "", time: "" })}
        />
      ) : (
        <Card>
          <Input
            label={t("liveEvents.editor.title")}
            value={form.title}
            onChangeText={(title) => setForm({ ...form, title })}
            maxLength={120}
          />
          <Input
            label={t("liveEvents.editor.description")}
            value={form.description}
            onChangeText={(description) => setForm({ ...form, description })}
            maxLength={2000}
            multiline
          />
          <View style={styles.row}>
            <View style={styles.flex}>
              <Input
                label={t("liveEvents.editor.date")}
                value={form.date}
                onChangeText={(date) => setForm({ ...form, date })}
                placeholder="AAAA-MM-JJ"
                maxLength={10}
              />
            </View>
            <View style={styles.flex}>
              <Input
                label={t("liveEvents.editor.time")}
                value={form.time}
                onChangeText={(time) => setForm({ ...form, time })}
                placeholder="HH:MM"
                maxLength={5}
              />
            </View>
          </View>
          <AppText variant="caption" tone="muted">
            {t(candidate ? "liveEvents.editor.pitchAudience" : "liveEvents.editor.eventAudience")}
          </AppText>
          <View style={styles.row}>
            <Button
              label={t("liveEvents.editor.save")}
              loading={busy}
              onPress={() => void create()}
            />
            <Button
              label={t("sections.cancel")}
              variant="secondary"
              onPress={() => setForm(null)}
            />
          </View>
        </Card>
      )}
      {list(mine, t("liveEvents.emptyMine"), t("liveEvents.errors.generic"))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm, alignItems: "center" },
  flex: { flex: 1 },
});

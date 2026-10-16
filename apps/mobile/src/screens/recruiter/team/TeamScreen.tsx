import { useCallback, useRef, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useTranslation } from "react-i18next";
import { Alert, Platform, View, StyleSheet } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  ErrorState,
  Input,
  Loading,
  Screen,
  useToast,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import {
  teamApi,
  describeTeamError,
  type TeamOverview,
  type TeamErrorKey,
} from "../../../services/team/teamApi.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import { createSingleFlight } from "../../../services/singleFlight.ts";
import { useCandidateSession } from "../../candidate/jobs/JobParts.tsx";
import { useLanguage } from "../../../state/LanguageProvider.tsx";
import { spacing } from "../../../theme/tokens.ts";

export function confirmTeamAction(
  message: string,
  confirmLabel: string,
  cancelLabel: string,
  work: () => void,
) {
  if (Platform.OS === "web") {
    if (globalThis.confirm(message)) work();
    return;
  }
  Alert.alert(message, undefined, [
    { text: cancelLabel, style: "cancel" },
    { text: confirmLabel, onPress: work },
  ]);
}
type Props = NativeStackScreenProps<RootStackParamList, "RecruiterTeam">;
export function TeamScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language } = useLanguage();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const mutation = useRef(createSingleFlight());
  const generation = useRef(0);
  const [data, setData] = useState<TeamOverview | null>(null);
  const [error, setError] = useState<TeamErrorKey | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const fail = useCallback(
    (error: Parameters<typeof describeTeamError>[0]) => {
      const view = describeTeamError(error);
      if (view.sessionExpired) onSessionExpired();
      setError(view.key);
    },
    [onSessionExpired],
  );
  const load = useCallback(async () => {
    const current = ++generation.current;
    setError(null);
    const result = await teamApi.overview(token);
    if (generation.current !== current) return;
    if (result.ok) setData(result.data);
    else {
      setData(null);
      fail(result.error);
    }
  }, [token, fail]);
  useFocusEffect(
    useCallback(() => {
      void load();
      return () => {
        generation.current++;
      };
    }, [load]),
  );
  const act = (
    work: () => Promise<ApiResult<unknown>>,
    success: "team.sent" | "team.accepted" | "team.declined" | "team.revoked",
  ) =>
    mutation.current.run(async () => {
      setBusy(true);
      setError(null);
      try {
        const result = await work();
        if (!result.ok) {
          fail(result.error);
          return;
        }
        const value = result.data as { invitation?: { delivery: string } } | undefined;
        showToast(
          t(
            success === "team.sent" && value?.invitation?.delivery === "PENDING"
              ? "team.pendingDelivery"
              : success,
          ),
        );
        if (success === "team.sent") setEmail("");
        await load();
      } finally {
        setBusy(false);
      }
    });
  if (!data)
    return error ? (
      <Screen>
        <ErrorState title={t(error)} retryLabel={t("common.retry")} onRetry={() => void load()} />
      </Screen>
    ) : (
      <Loading fullScreen label={t("common.loading")} />
    );
  return (
    <Screen>
      <AppText tone="muted">{t("team.hint")}</AppText>
      {error ? (
        <AppText tone="danger" accessibilityRole="alert">
          {t(error)}
        </AppText>
      ) : null}
      <Card title={t("team.received")}>
        {data.received.length === 0 ? (
          <AppText tone="muted">{t("team.receivedEmpty")}</AppText>
        ) : (
          data.received.map((i) => (
            <View key={i.id} style={styles.entry}>
              <AppText variant="label">{i.companyName}</AppText>
              <AppText variant="caption" tone="muted">
                {t("team.expires", { date: new Date(i.expiresAt).toLocaleDateString(language) })}
              </AppText>
              <Button
                label={t("team.join")}
                disabled={busy}
                onPress={() =>
                  confirmTeamAction(
                    t("team.acceptConfirm", { company: i.companyName }),
                    t("team.join"),
                    t("common.close"),
                    () => void act(() => teamApi.accept(token, i.id), "team.accepted"),
                  )
                }
              />
              <Button
                label={t("team.decline")}
                variant="tertiary"
                disabled={busy}
                onPress={() => void act(() => teamApi.decline(token, i.id), "team.declined")}
              />
            </View>
          ))
        )}
      </Card>
      {data.team ? (
        <>
          <Card title={data.team.companyName}>
            <Button
              icon="inbox"
              label={t("team.shares")}
              variant="secondary"
              onPress={() => navigation.navigate("RecruiterTeamShares")}
            />
            {data.team.members.map((m) => (
              <View key={m.userId} style={styles.entry}>
                <AppText variant="label">{m.name}</AppText>
                <Badge label={t(`team.roles.${m.role}`)} />
              </View>
            ))}
          </Card>
          {data.team.role === "OWNER" ? (
            <>
              <Card title={t("team.inviteTitle")}>
                <AppText variant="bodySmall" tone="muted">
                  {t("team.inviteHint")}
                </AppText>
                <Input
                  label={t("team.email")}
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  maxLength={254}
                />
                <Button
                  icon="mail"
                  label={t("team.invite")}
                  loading={busy}
                  disabled={busy || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())}
                  onPress={() =>
                    void act(() => teamApi.invite(token, email, language), "team.sent")
                  }
                />
              </Card>
              <Card title={t("team.invitations")}>
                {data.team.invitations.map((i) => (
                  <View key={i.id} style={styles.entry}>
                    <AppText variant="label">{i.email}</AppText>
                    <Badge label={t(`team.statuses.${i.status}`)} />
                    {i.status === "PENDING" ? (
                      <>
                        {i.delivery === "PENDING" ? (
                          <AppText tone="muted">{t("team.pendingDelivery")}</AppText>
                        ) : null}
                        <Button
                          label={t("team.resend")}
                          variant="secondary"
                          disabled={busy}
                          onPress={() => void act(() => teamApi.resend(token, i.id), "team.sent")}
                        />
                        <Button
                          label={t("team.revoke")}
                          variant="tertiary"
                          disabled={busy}
                          onPress={() =>
                            confirmTeamAction(
                              t("team.revokeConfirm"),
                              t("team.revoke"),
                              t("common.close"),
                              () => void act(() => teamApi.revoke(token, i.id), "team.revoked"),
                            )
                          }
                        />
                      </>
                    ) : null}
                  </View>
                ))}
              </Card>
            </>
          ) : (
            <AppText tone="muted">{t("team.readOnly")}</AppText>
          )}
        </>
      ) : (
        <AppText tone="muted">{t("team.noCompany")}</AppText>
      )}
    </Screen>
  );
}
const styles = StyleSheet.create({ entry: { gap: spacing.sm, paddingVertical: spacing.sm } });

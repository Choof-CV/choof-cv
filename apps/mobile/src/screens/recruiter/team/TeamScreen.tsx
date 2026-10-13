import { useFocusEffect } from "@react-navigation/native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Card,
  Input,
  Loading,
  Screen,
  SegmentedControl,
  useToast,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import type { ApiError } from "../../../services/api/index.ts";
import { memberName, type Team, teamApi, type TeamShare } from "../../../services/team/index.ts";
import { spacing } from "../../../theme/tokens.ts";
import { useCandidateSession } from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "RecruiterTeam">;

const codeOf = (error: ApiError) =>
  error.kind === "http"
    ? (error.problem as { errors?: { code?: string }[] } | undefined)?.errors?.[0]?.code
    : undefined;

/**
 * Équipe de l'entreprise (CDC §7.2) : collègues, invitations par e-mail (représentant), profils partagés reçus et
 * envoyés.
 */
export function TeamScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { token, onSessionExpired } = useCandidateSession();
  const [team, setTeam] = useState<Team | null>(null);
  const [box, setBox] = useState<"received" | "sent">("received");
  const [shares, setShares] = useState<TeamShare[] | null>(null);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);

  const fail = useCallback(
    (error: ApiError) => {
      if (error.kind === "http" && error.status === 401) onSessionExpired();
      const code = codeOf(error);
      showToast(
        t(
          code === "already_invited"
            ? "team.errors.alreadyInvited"
            : code === "already_member"
              ? "team.errors.alreadyMember"
              : "team.errors.generic",
        ),
        { icon: "alert" },
      );
    },
    [onSessionExpired, showToast, t],
  );

  const load = useCallback(async () => {
    const [current, list] = await Promise.all([teamApi.get(token), teamApi.shares(token, box)]);
    if (current.ok) setTeam(current.data);
    else fail(current.error);
    setShares(list.ok ? list.data : []);
  }, [token, box, fail]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const invite = async () => {
    setBusy(true);
    const result = await teamApi.invite(token, email.trim());
    setBusy(false);
    if (!result.ok) return fail(result.error);
    setTeam(result.data);
    setEmail("");
    showToast(t("team.invited"));
  };

  const confirmRemove = (userId: string, name: string) =>
    Alert.alert(t("team.removeTitle", { name }), t("team.removeMessage"), [
      { text: t("sections.cancel"), style: "cancel" },
      {
        text: t("team.remove"),
        style: "destructive",
        onPress: () =>
          void teamApi.removeMember(token, userId).then((result) => {
            if (result.ok) setTeam(result.data);
            else fail(result.error);
          }),
      },
    ]);

  const open = (share: TeamShare) => {
    if (box === "received" && !share.read) void teamApi.markRead(token, share.id);
    navigation.navigate("RecruiterCandidateDetail", { videoCvId: share.videoCvId });
  };

  if (team === null) return <Loading fullScreen label={t("common.loading")} />;
  return (
    <Screen>
      <Card title={t("team.members")}>
        {team.members.map((member) => (
          <View key={member.userId} style={styles.row}>
            <View style={styles.flex}>
              <AppText variant="label">
                {memberName(member)}
                {member.isMe ? ` · ${t("team.me")}` : ""}
              </AppText>
              {member.jobTitle === null ? null : (
                <AppText variant="caption" tone="muted">
                  {member.jobTitle}
                </AppText>
              )}
            </View>
            {member.isRepresentative ? (
              <Badge label={t("team.representative")} tone="neutral" />
            ) : null}
            {team.canManage && !member.isMe ? (
              <Button
                size="sm"
                variant="tertiary"
                label={t("team.remove")}
                onPress={() => confirmRemove(member.userId, memberName(member))}
              />
            ) : null}
          </View>
        ))}
      </Card>

      {team.canManage ? (
        <Card title={t("team.inviteTitle")}>
          <AppText tone="muted">{t("team.inviteHint")}</AppText>
          <Input
            label={t("team.email")}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Button
            label={t("team.invite")}
            loading={busy}
            disabled={email.trim() === ""}
            onPress={() => void invite()}
          />
          {team.invitations.map((invitation) => (
            <View key={invitation.id} style={styles.row}>
              <AppText style={styles.flex}>{invitation.email}</AppText>
              <Button
                size="sm"
                variant="tertiary"
                label={t("team.revoke")}
                onPress={() =>
                  void teamApi.revoke(token, invitation.id).then((result) => {
                    if (result.ok) setTeam(result.data);
                    else fail(result.error);
                  })
                }
              />
            </View>
          ))}
        </Card>
      ) : (
        <AppText tone="muted">{t("team.notManager")}</AppText>
      )}

      <Card title={t("team.shares")}>
        <SegmentedControl
          label={t("team.shares")}
          value={box}
          onChange={setBox}
          options={[
            { value: "received", label: t("team.received") },
            { value: "sent", label: t("team.sent") },
          ]}
        />
        {shares === null ? (
          <Loading label={t("common.loading")} />
        ) : shares.length === 0 ? (
          <AppText tone="muted">{t("team.noShares")}</AppText>
        ) : (
          shares.map((share) => (
            <Pressable
              key={share.id}
              accessibilityRole="button"
              onPress={() => open(share)}
              style={styles.share}
            >
              <View style={styles.row}>
                <AppText variant="label" style={styles.flex}>
                  {share.candidate.firstName} {share.candidate.lastName}
                </AppText>
                {box === "received" && !share.read ? (
                  <Badge label={t("team.new")} tone="info" />
                ) : null}
              </View>
              {share.candidate.headline === null ? null : (
                <AppText variant="caption" tone="muted">
                  {share.candidate.headline}
                </AppText>
              )}
              <AppText variant="caption" tone="muted">
                {box === "received"
                  ? t("team.sharedBy", { name: share.from })
                  : t("team.sharedWith", { name: share.to })}
              </AppText>
              {share.note === null ? null : <AppText>« {share.note} »</AppText>}
            </Pressable>
          ))
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingVertical: spacing.xs },
  flex: { flex: 1 },
  share: { paddingVertical: spacing.sm, gap: 2 },
});

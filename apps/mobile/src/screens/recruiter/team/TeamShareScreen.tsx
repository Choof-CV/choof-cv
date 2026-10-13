import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import {
  AppText,
  Button,
  Card,
  Chip,
  Input,
  Loading,
  Screen,
  useToast,
} from "../../../components/index.ts";
import type { RootStackParamList } from "../../../navigation/types.ts";
import { memberName, type TeamMember, teamApi } from "../../../services/team/index.ts";
import { spacing } from "../../../theme/tokens.ts";
import { useCandidateSession } from "../../candidate/jobs/JobParts.tsx";

type Props = NativeStackScreenProps<RootStackParamList, "TeamShare">;

/** Partager un profil avec un collègue de l'entreprise, avec un mot facultatif (CDC §7.2). */
export function TeamShareScreen({ route, navigation }: Props) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const { token } = useCandidateSession();
  const { videoCvId, candidateName } = route.params;
  const [colleagues, setColleagues] = useState<TeamMember[] | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void teamApi.get(token).then((result) => {
      setColleagues(result.ok ? result.data.members.filter((m) => !m.isMe) : []);
    });
  }, [token]);

  const send = async () => {
    if (to === null) return;
    setBusy(true);
    const result = await teamApi.share(token, {
      videoCvId,
      toUserId: to,
      note: note.trim() === "" ? null : note.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      showToast(t("team.errors.shareFailed"), { icon: "alert" });
      return;
    }
    showToast(t("team.shared"));
    navigation.goBack();
  };

  if (colleagues === null) return <Loading fullScreen label={t("common.loading")} />;
  return (
    <Screen>
      <Card title={t("team.shareTitle", { name: candidateName })}>
        {colleagues.length === 0 ? (
          <>
            <AppText tone="muted">{t("team.noColleagues")}</AppText>
            <Button
              variant="secondary"
              label={t("team.title")}
              onPress={() => navigation.navigate("RecruiterTeam")}
            />
          </>
        ) : (
          <>
            <AppText variant="label">{t("team.chooseColleague")}</AppText>
            <View style={styles.chips}>
              {colleagues.map((member) => (
                <Chip
                  key={member.userId}
                  label={memberName(member)}
                  active={to === member.userId}
                  onPress={() => setTo(member.userId)}
                />
              ))}
            </View>
            <Input
              label={t("team.note")}
              value={note}
              onChangeText={setNote}
              maxLength={500}
              multiline
            />
            <Button
              icon="send"
              label={t("team.share")}
              loading={busy}
              disabled={to === null}
              onPress={() => void send()}
            />
          </>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
});

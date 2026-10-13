import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, View } from "react-native";
import { AppText, Button, Card, Input, useToast } from "../../../components/index.ts";
import { type ReceivedInvitation, teamApi } from "../../../services/team/index.ts";
import { spacing } from "../../../theme/tokens.ts";

/**
 * Invitations à rejoindre une entreprise (CDC §7.2), pour un recruteur qui n'en a pas encore : reçues à l'adresse
 * vérifiée de son compte. Pour accepter, il indique son nom et sa fonction, visibles de ses collègues.
 */
export function ReceivedInvitations({ token, onJoined }: { token: string; onJoined: () => void }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [items, setItems] = useState<ReceivedInvitation[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [person, setPerson] = useState({ firstName: "", lastName: "", jobTitle: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void teamApi.received(token).then((result) => {
      if (result.ok) setItems(result.data);
    });
  }, [token]);

  if (items.length === 0) return null;

  const accept = async (id: string) => {
    setBusy(true);
    const result = await teamApi.accept(token, id, {
      firstName: person.firstName.trim(),
      lastName: person.lastName.trim(),
      jobTitle: person.jobTitle.trim(),
    });
    setBusy(false);
    if (!result.ok) {
      showToast(t("team.errors.joinFailed"), { icon: "alert" });
      return;
    }
    showToast(t("team.joined"));
    onJoined();
  };

  const decline = async (id: string) => {
    const result = await teamApi.decline(token, id);
    if (result.ok) setItems(items.filter((item) => item.id !== id));
  };

  return (
    <Card title={t("team.receivedTitle")}>
      {items.map((item) => (
        <View key={item.id} style={styles.item}>
          <AppText variant="label">{t("team.joinCompany", { name: item.company.name })}</AppText>
          {open === item.id ? (
            <>
              <Input
                label={t("team.firstName")}
                value={person.firstName}
                onChangeText={(firstName) => setPerson({ ...person, firstName })}
                maxLength={100}
              />
              <Input
                label={t("team.lastName")}
                value={person.lastName}
                onChangeText={(lastName) => setPerson({ ...person, lastName })}
                maxLength={100}
              />
              <Input
                label={t("team.jobTitle")}
                value={person.jobTitle}
                onChangeText={(jobTitle) => setPerson({ ...person, jobTitle })}
                maxLength={100}
              />
              <Button
                label={t("team.join")}
                loading={busy}
                disabled={
                  person.firstName.trim() === "" ||
                  person.lastName.trim() === "" ||
                  person.jobTitle.trim() === ""
                }
                onPress={() => void accept(item.id)}
              />
            </>
          ) : (
            <View style={styles.row}>
              <Button size="sm" label={t("team.accept")} onPress={() => setOpen(item.id)} />
              <Button
                size="sm"
                variant="secondary"
                label={t("team.decline")}
                onPress={() => void decline(item.id)}
              />
            </View>
          )}
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  item: { gap: spacing.sm, paddingVertical: spacing.xs },
  row: { flexDirection: "row", gap: spacing.sm },
});

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppText, BottomSheet, Button, Input, useToast } from "../../../components/index.ts";
import { teamApi, describeTeamError, type TeamErrorKey } from "../../../services/team/teamApi.ts";
import { createSingleFlight } from "../../../services/singleFlight.ts";
import { useCandidateSession } from "../../candidate/jobs/JobParts.tsx";

export function TeamShareSheet({
  videoCvId,
  onClose,
}: {
  videoCvId: string | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { token, onSessionExpired } = useCandidateSession();
  const { showToast } = useToast();
  const mutation = useRef(createSingleFlight());
  const [note, setNote] = useState("");
  const [error, setError] = useState<TeamErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setNote("");
    setError(null);
  }, [videoCvId]);
  const share = () =>
    mutation.current.run(async () => {
      if (!videoCvId) return;
      setBusy(true);
      setError(null);
      try {
        const result = await teamApi.share(token, videoCvId, note);
        if (!result.ok) {
          const view = describeTeamError(result.error);
          if (view.sessionExpired) onSessionExpired();
          setError(view.key);
          return;
        }
        showToast(t("team.shared"));
        onClose();
      } finally {
        setBusy(false);
      }
    });
  return (
    <BottomSheet
      visible={videoCvId !== null}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={t("team.share")}
    >
      <AppText tone="muted">{t("team.shareHint")}</AppText>
      <Input
        label={t("team.note")}
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={1000}
      />
      {error ? (
        <AppText tone="danger" accessibilityRole="alert">
          {t(error)}
        </AppText>
      ) : null}
      <Button
        icon="send"
        label={t("team.share")}
        loading={busy}
        disabled={busy}
        onPress={() => void share()}
      />
    </BottomSheet>
  );
}

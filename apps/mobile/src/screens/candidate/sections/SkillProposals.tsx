import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { AppText, Button, Input } from "../../../components/index.ts";
import {
  cleanProposalLabel,
  describeSectionError,
  sectionsApi,
  type SectionErrorKey,
  type SkillProposal,
  validateSkillProposal,
} from "../../../services/candidateSections/index.ts";
import {
  confirmDeletion,
  Feedback,
  type FeedbackMessage,
  ItemRow,
  SectionStatus,
  sectionStyles,
  useSectionList,
} from "./SectionParts.tsx";

/**
 * Ajout manuel contrôlé (CDC §6.2) : le candidat propose une compétence absente du catalogue. La proposition
 * reste « en attente de validation » : elle n'est ni un tag du profil ni une compétence du catalogue.
 */
export function SkillProposals({
  token,
  suggestion,
  onSessionExpired,
}: {
  token: string;
  /** Terme recherché sans résultat : pré-remplit la proposition. */
  suggestion: string;
  onSessionExpired: () => void;
}) {
  const { t } = useTranslation();
  const fetch = useCallback(() => sectionsApi.skillProposals.list(token), [token]);
  const { state, setState, reload } = useSectionList<SkillProposal>(fetch, onSessionExpired);
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<SectionErrorKey | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<FeedbackMessage | null>(null);

  const fail = (apiError: Parameters<typeof describeSectionError>[0]) => {
    const view = describeSectionError(apiError, ["label"]);
    if (view.sessionExpired) onSessionExpired();
    setError(view.fields.label);
    setMessage({ key: view.key, ok: false });
  };

  const submit = async () => {
    const found = validateSkillProposal(label, state.status === "ready" ? state.items : []);
    setError(found);
    if (found !== undefined) {
      setMessage(null);
      return;
    }
    setBusy(true);
    setMessage(null);
    const result = await sectionsApi.skillProposals.add(token, cleanProposalLabel(label));
    setBusy(false);
    if (!result.ok) {
      fail(result.error);
      return;
    }
    const created = result.data.proposal;
    setState((current) =>
      current.status === "ready"
        ? { status: "ready", items: [created, ...current.items] }
        : current,
    );
    setEditing(false);
    setLabel("");
    setMessage({ key: "sections.skills.proposalSent", ok: true });
  };

  const withdraw = (proposal: SkillProposal) =>
    confirmDeletion(t, () => {
      void (async () => {
        setBusy(true);
        setMessage(null);
        const result = await sectionsApi.skillProposals.remove(token, proposal.id);
        setBusy(false);
        if (!result.ok && !(result.error.kind === "http" && result.error.status === 404)) {
          fail(result.error);
          return;
        }
        setState((current) =>
          current.status === "ready"
            ? { status: "ready", items: current.items.filter((item) => item.id !== proposal.id) }
            : current,
        );
        setMessage({ key: "sections.skills.proposalWithdrawn", ok: true });
      })();
    });

  if (state.status !== "ready") {
    return <SectionStatus state={state} onRetry={() => void reload()} />;
  }

  return (
    <View style={sectionStyles.form}>
      {state.items.length === 0 ? null : (
        <View>
          <AppText variant="label" accessibilityRole="header">
            {t("sections.skills.proposalsTitle")}
          </AppText>
          <AppText variant="caption" tone="muted">
            {t("sections.skills.proposalsNotice")}
          </AppText>
          {state.items.map((proposal) => (
            <ItemRow key={proposal.id}>
              <AppText>{proposal.label}</AppText>
              <AppText variant="caption" tone="muted">
                {t(`sections.skills.proposalStatus.${proposal.status}`)}
              </AppText>
              {proposal.status === "APPROVED" ? null : (
                <View style={sectionStyles.actions}>
                  <Button
                    label={t("sections.skills.proposalWithdraw")}
                    variant="secondary"
                    disabled={busy}
                    accessibilityHint={proposal.label}
                    onPress={() => withdraw(proposal)}
                  />
                </View>
              )}
            </ItemRow>
          ))}
        </View>
      )}
      {editing ? (
        <View style={sectionStyles.form}>
          <AppText variant="caption" tone="muted">
            {t("sections.skills.proposeHint")}
          </AppText>
          <Input
            label={t("sections.skills.proposalLabel")}
            value={label}
            onChangeText={setLabel}
            maxLength={80}
            error={error === undefined ? undefined : t(error)}
          />
          <View style={sectionStyles.actions}>
            <Button
              label={t("sections.skills.proposalSubmit")}
              onPress={() => void submit()}
              loading={busy}
            />
            <Button
              label={t("sections.cancel")}
              variant="secondary"
              disabled={busy}
              onPress={() => {
                setEditing(false);
                setError(undefined);
                setMessage(null);
              }}
            />
          </View>
        </View>
      ) : (
        <Button
          label={t("sections.skills.propose")}
          variant="secondary"
          disabled={busy}
          onPress={() => {
            setEditing(true);
            setLabel(suggestion);
            setError(undefined);
            setMessage(null);
          }}
        />
      )}
      <Feedback message={message} />
    </View>
  );
}

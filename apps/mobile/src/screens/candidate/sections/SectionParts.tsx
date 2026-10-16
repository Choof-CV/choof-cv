import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, StyleSheet, View } from "react-native";
import { AppText, ErrorState, Icon, Loading } from "../../../components/index.ts";
import type { Language } from "../../../i18n/languages.ts";
import type { ApiResult } from "../../../services/api/types.ts";
import {
  describeSectionError,
  type SectionErrorKey,
} from "../../../services/candidateSections/index.ts";
import { colors, radius, spacing } from "../../../theme/tokens.ts";

/** Propriétés communes des rubriques du profil (expériences, formations, compétences, langues). */
export interface SectionProps {
  token: string;
  language: Language;
  /** Le profil de base existe : les éléments ne peuvent être ajoutés qu'à un profil enregistré. */
  profileExists: boolean;
  /** Session expirée (401) : retour à la connexion. */
  onSessionExpired: () => void;
  /** Nombre d'éléments de la rubrique, une fois chargée (indicateur de complétion du profil). */
  onCount?: (count: number) => void;
}

export type ListState<T> =
  | { status: "loading" }
  | { status: "error"; key: SectionErrorKey }
  | { status: "ready"; items: T[] };

/**
 * Liste d'une rubrique : chargement initial (avec indicateur) et `refresh` discret après une modification
 * (l'ordre d'affichage reste celui du serveur). `fetch` doit être stable (`useCallback`).
 */
export function useSectionList<T>(
  fetch: () => Promise<ApiResult<{ items: T[] }>>,
  onSessionExpired: () => void,
  onCount?: (count: number) => void,
) {
  const [state, setState] = useState<ListState<T>>({ status: "loading" });

  useEffect(() => {
    if (state.status === "ready") onCount?.(state.items.length);
  }, [state, onCount]);

  const refresh = useCallback(async () => {
    const result = await fetch();
    if (result.ok) {
      setState({ status: "ready", items: result.data.items });
      return;
    }
    const view = describeSectionError(result.error);
    if (view.sessionExpired) onSessionExpired();
    setState({ status: "error", key: view.key });
  }, [fetch, onSessionExpired]);

  const reload = useCallback(async () => {
    setState({ status: "loading" });
    await refresh();
  }, [refresh]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { state, setState, refresh, reload };
}

/** Chargement ou erreur (avec « Réessayer ») d'une rubrique ; rien quand la liste est prête. */
export function SectionStatus({
  state,
  onRetry,
}: {
  state: ListState<unknown>;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  if (state.status === "loading") return <Loading label={t("sections.loading")} />;
  if (state.status === "error") {
    return <ErrorState title={t(state.key)} retryLabel={t("common.retry")} onRetry={onRetry} />;
  }
  return null;
}

/** Message affiché après une action (clé i18n). */
export type FeedbackMessage = {
  key:
    | SectionErrorKey
    | "sections.saved"
    | "sections.deleted"
    | "sections.skills.proposalSent"
    | "sections.skills.proposalWithdrawn";
  ok: boolean;
};

/** Retour après une action : succès ou erreur, annoncé aux lecteurs d'écran. */
export function Feedback({ message }: { message: FeedbackMessage | null }) {
  const { t } = useTranslation();
  if (message === null) return null;
  return (
    <AppText
      tone={message.ok ? "success" : "danger"}
      accessibilityRole={message.ok ? undefined : "alert"}
      accessibilityLiveRegion="polite"
    >
      {t(message.key)}
    </AppText>
  );
}

/** Signature réduite de la traduction (évite une instanciation de types trop profonde). */
type ConfirmTranslate = (
  key:
    | "sections.confirmDelete.title"
    | "sections.confirmDelete.message"
    | "sections.cancel"
    | "sections.delete",
) => string;

/** Confirmation native avant une suppression définitive. */
export function confirmDeletion(t: ConfirmTranslate, onConfirm: () => void): void {
  Alert.alert(t("sections.confirmDelete.title"), t("sections.confirmDelete.message"), [
    { text: t("sections.cancel"), style: "cancel" },
    { text: t("sections.delete"), style: "destructive", onPress: onConfirm },
  ]);
}

/** Étiquette retirable (compétence) ; l'ordre des étiquettes suit le sens d'écriture. */
export function Tag({
  label,
  removeLabel,
  onRemove,
  disabled = false,
}: {
  label: string;
  removeLabel: string;
  onRemove: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={removeLabel}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onRemove}
      style={({ pressed }) => [styles.tag, pressed && styles.tagPressed, disabled && styles.faded]}
    >
      <AppText variant="bodySmall" style={styles.tagLabel}>
        {label}
      </AppText>
      <Icon name="x" size={16} color={colors.primaryDark} />
    </Pressable>
  );
}

/** Ligne d'un élément de liste (bordure, marges) avec ses actions. */
export function ItemRow({ children }: { children: React.ReactNode }) {
  return <View style={styles.item}>{children}</View>;
}

export const sectionStyles = StyleSheet.create({
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  tags: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  form: {
    gap: spacing.md,
  },
});

const styles = StyleSheet.create({
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: spacing.ms,
    borderRadius: radius.sm,
    backgroundColor: colors.primaryTint,
  },
  tagLabel: {
    color: colors.primaryDark,
    fontWeight: "600",
  },
  tagPressed: {
    backgroundColor: colors.primaryTintStrong,
  },
  faded: {
    opacity: 0.5,
  },
  item: {
    gap: spacing.xs,
    paddingVertical: spacing.ms,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
});

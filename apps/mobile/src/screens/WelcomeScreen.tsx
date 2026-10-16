import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, View } from "react-native";
import {
  AppText,
  Badge,
  Button,
  Icon,
  Screen,
  Scrim,
  SegmentedControl,
  TextLink,
  VideoIllustration,
  Wordmark,
  type IconName,
} from "../components/index.ts";
import { LANGUAGE_ENDONYMS, LANGUAGES, type Language } from "../i18n/languages.ts";
import type { RootStackParamList } from "../navigation/types.ts";
import type { Role } from "../services/auth/index.ts";
import { useLanguage } from "../state/LanguageProvider.tsx";
import { colors, radius, shadow, spacing } from "../theme/tokens.ts";

type Props = NativeStackScreenProps<RootStackParamList, "Welcome">;

/**
 * Accueil (CDC §2, §5, §6.1) : proposition de valeur centrée sur le CV vidéo, deux univers (candidat,
 * entreprise), choix de la langue dès l'arrivée. Wordmark provisoire : aucun logo officiel n'est inventé.
 */
export function WelcomeScreen({ navigation }: Props) {
  const { t } = useTranslation();
  const { language, setLanguage } = useLanguage();
  const [role, setRole] = useState<Role | null>(null);
  const cta =
    role === null
      ? t("welcome.signUp")
      : role === "CANDIDATE"
        ? t("welcome.continueCandidate")
        : t("welcome.continueRecruiter");

  return (
    <Screen
      edges={["top", "left", "right", "bottom"]}
      footer={
        <View style={styles.footer}>
          <Button
            label={cta}
            iconEnd="arrowRight"
            onPress={() => navigation.navigate("Register", role === null ? undefined : { role })}
            style={styles.cta}
          />
          <TextLink
            label={t("guestTalents.browse")}
            onPress={() => navigation.navigate("GuestTalents")}
          />
          <View style={styles.loginLine}>
            <AppText tone="muted">{t("welcome.haveAccount")}</AppText>
            <TextLink label={t("welcome.signIn")} onPress={() => navigation.navigate("Login")} />
          </View>
        </View>
      }
    >
      <View style={styles.top}>
        <Wordmark />
        <SegmentedControl<Language>
          compact
          label={t("settings.language.title")}
          value={language}
          onChange={(next) => void setLanguage(next)}
          options={LANGUAGES.map((code) => ({
            value: code,
            label: LANGUAGE_ENDONYMS[code],
            lang: code,
          }))}
        />
      </View>
      {language === "ar" ? (
        <View style={styles.notice}>
          <Icon name="info" size={18} color={colors.info} />
          <AppText variant="bodySmall" style={styles.noticeText}>
            {t("settings.language.arabicPending")}
          </AppText>
        </View>
      ) : null}

      <Hero />

      <View style={styles.copy}>
        <AppText variant="display" accessibilityRole="header">
          {t("welcome.headline")}
        </AppText>
        <AppText tone="muted">{t("welcome.description")}</AppText>
      </View>

      <View
        style={styles.roles}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("welcome.roleLabel")}
      >
        <RoleTile
          icon="video"
          title={t("welcome.candidateTitle")}
          subtitle={t("welcome.candidateSubtitle")}
          selected={role === "CANDIDATE"}
          onPress={() => setRole("CANDIDATE")}
        />
        <RoleTile
          icon="building"
          title={t("welcome.recruiterTitle")}
          subtitle={t("welcome.recruiterSubtitle")}
          selected={role === "RECRUITER"}
          onPress={() => setRole("RECRUITER")}
        />
      </View>
    </Screen>
  );
}

/** Éventail de trois CV vidéo illustrés (décor, sans personne réelle ni donnée). */
function Hero() {
  const { t } = useTranslation();
  const card = (
    variant: number,
    position: "left" | "center" | "right",
    label: string,
    hint: string,
  ) => (
    <View style={[styles.fanCard, styles[position]]}>
      <VideoIllustration variant={variant} />
      <Scrim style={styles.fanShade} toOpacity={0.88} />
      <View style={styles.fanPlay}>
        <Icon name="play" size={12} color={colors.onPrimary} />
      </View>
      <View style={styles.fanMeta}>
        {position === "center" ? (
          <Badge
            label={t("welcome.heroAvailable")}
            tone="accentSolid"
            dot={false}
            style={styles.fanBadge}
          />
        ) : null}
        <AppText variant="label" tone="inverse" numberOfLines={1}>
          {label}
        </AppText>
        <AppText variant="caption" tone="inverse" style={styles.fanHint} numberOfLines={2}>
          {hint}
        </AppText>
      </View>
    </View>
  );
  return (
    <View
      style={styles.hero}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {card(2, "left", t("welcome.heroSkills"), t("welcome.heroSkillsHint"))}
      {card(1, "right", t("welcome.heroExperience"), t("welcome.heroExperienceHint"))}
      {card(0, "center", t("welcome.heroVideo"), t("welcome.heroVideoHint"))}
      <View style={styles.floatChip}>
        <View style={styles.floatIcon}>
          <Icon name="briefcase" size={13} color={colors.primary} strokeWidth={2.2} />
        </View>
        <AppText variant="caption" style={styles.floatText}>
          {t("welcome.heroChip")}
        </AppText>
      </View>
    </View>
  );
}

function RoleTile({
  icon,
  title,
  subtitle,
  selected,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${title}. ${subtitle}`}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tile,
        selected && styles.tileSelected,
        pressed && styles.pressed,
      ]}
    >
      <View style={[styles.radio, selected && styles.radioSelected]} />
      <View style={[styles.tileIcon, selected && styles.tileIconSelected]}>
        <Icon name={icon} size={22} color={selected ? colors.onPrimary : colors.primary} />
      </View>
      <View>
        <AppText variant="label" style={styles.tileTitle}>
          {title}
        </AppText>
        <AppText variant="caption" tone="muted" style={styles.tileSubtitle}>
          {subtitle}
        </AppText>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.ms,
  },
  notice: {
    flexDirection: "row",
    gap: spacing.sm,
    padding: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.infoTint,
  },
  noticeText: {
    flex: 1,
    color: "#0B5566",
  },
  hero: {
    height: 290,
    marginHorizontal: -spacing.ml,
    alignItems: "center",
  },
  fanCard: {
    position: "absolute",
    top: 34,
    alignSelf: "center",
    width: 128,
    height: 228,
    borderRadius: radius.lg,
    overflow: "hidden",
    backgroundColor: colors.video,
    ...shadow.float,
  },
  center: {
    top: 8,
    width: 150,
    height: 267,
    zIndex: 2,
  },
  left: {
    transform: [{ translateX: -112 }, { rotate: "-7deg" }],
  },
  right: {
    transform: [{ translateX: 112 }, { rotate: "7deg" }],
  },
  fanShade: {
    position: "absolute",
    start: 0,
    end: 0,
    bottom: 0,
    height: "55%",
  },
  fanPlay: {
    position: "absolute",
    top: 10,
    end: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.24)",
    alignItems: "center",
    justifyContent: "center",
  },
  fanMeta: {
    position: "absolute",
    start: 10,
    end: 10,
    bottom: 10,
  },
  fanBadge: {
    marginBottom: 6,
  },
  fanHint: {
    opacity: 0.85,
    fontSize: 11,
    lineHeight: 14,
  },
  floatChip: {
    position: "absolute",
    top: 66,
    end: 12,
    zIndex: 3,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    height: 32,
    paddingStart: 6,
    paddingEnd: 12,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    ...shadow.float,
  },
  floatIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  floatText: {
    fontWeight: "700",
  },
  copy: {
    gap: spacing.sm,
  },
  roles: {
    flexDirection: "row",
    gap: spacing.ms,
  },
  tile: {
    flex: 1,
    gap: spacing.sm,
    padding: 14,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tileSelected: {
    borderWidth: 2,
    borderColor: colors.primary,
    backgroundColor: colors.primaryTint,
  },
  pressed: {
    opacity: 0.85,
  },
  radio: {
    position: "absolute",
    top: 14,
    end: 14,
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  radioSelected: {
    borderWidth: 6.5,
    borderColor: colors.primary,
  },
  tileIcon: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  tileIconSelected: {
    backgroundColor: colors.primary,
  },
  tileTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
  },
  tileSubtitle: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  footer: {
    flex: 1,
    gap: spacing.xs,
  },
  cta: {
    alignSelf: "stretch",
  },
  loginLine: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingVertical: spacing.sm,
  },
});

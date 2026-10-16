import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Animated,
  useWindowDimensions,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { IconButton } from "./IconButton.tsx";

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Actions fixées en bas de la feuille (ex. « Réinitialiser », « Voir 12 offres »). */
  footer?: ReactNode;
}

/** Feuille montante (filtres, confirmations, choix) : voile, poignée, titre, fermeture, contenu défilant. */
export function BottomSheet({ visible, onClose, title, children, footer }: BottomSheetProps) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const { width, height } = useWindowDimensions();
  const desktopWeb = Platform.OS === "web" && width >= 800;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(progress, {
        toValue: 1,
        duration: 280,
        useNativeDriver: Platform.OS !== "web",
      }).start();
    } else {
      Animated.timing(progress, { toValue: 0, duration: 200, useNativeDriver: true }).start(
        ({ finished }) => {
          if (finished) setMounted(false);
        },
      );
    }
  }, [visible, progress]);

  if (!mounted) return null;
  return (
    <Modal transparent visible animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <Animated.View style={[styles.backdrop, { opacity: progress }]}>
          <Pressable style={styles.fill} onPress={onClose} accessibilityLabel={t("common.close")} />
        </Animated.View>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            desktopWeb && {
              width: 720,
              start: (width - 720) / 2,
              end: undefined,
              bottom: spacing.lg,
              borderBottomLeftRadius: radius.lg,
              borderBottomRightRadius: radius.lg,
            },
            { maxHeight: height * 0.88 },
            {
              transform: [
                {
                  translateY: progress.interpolate({
                    inputRange: [0, 1],
                    outputRange: [height * 0.6, 0],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.handle} />
          <View style={styles.head}>
            <AppText variant="h3" accessibilityRole="header" style={styles.title}>
              {title}
            </AppText>
            <IconButton icon="x" label={t("common.close")} onPress={onClose} />
          </View>
          <ScrollView
            contentContainerStyle={[
              styles.body,
              footer === undefined && { paddingBottom: Math.max(insets.bottom, spacing.ml) },
            ]}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer === undefined ? null : (
            <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, spacing.ms) }]}>
              {footer}
            </View>
          )}
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(11, 13, 20, 0.45)",
  },
  sheet: {
    position: "absolute",
    start: 0,
    end: 0,
    bottom: 0,
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    ...shadow.float,
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: radius.pill,
    backgroundColor: "#D6D2CA",
    marginTop: spacing.sm,
  },
  head: {
    flexDirection: "row",
    alignItems: "center",
    paddingStart: spacing.ml,
    paddingEnd: spacing.sm,
    paddingTop: spacing.xs,
  },
  title: {
    flex: 1,
  },
  body: {
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.xs,
    paddingBottom: spacing.ml,
    gap: spacing.md,
  },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    paddingHorizontal: spacing.ml,
    paddingTop: spacing.ms,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderStrong,
  },
});

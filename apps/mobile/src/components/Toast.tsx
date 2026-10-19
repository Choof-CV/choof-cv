import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, radius, shadow, spacing } from "../theme/tokens.ts";
import { AppText } from "./AppText.tsx";
import { Icon, type IconName } from "./Icon.tsx";

interface ToastOptions {
  icon?: IconName;
}

interface ToastContextValue {
  /** Confirmation brève et non bloquante d'une action (ex. « Offre enregistrée »). */
  showToast: (message: string, options?: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** Messages éphémères (succès d'une action) affichés au-dessus de la barre d'onglets. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const insets = useSafeAreaInsets();
  const [toast, setToast] = useState<{ message: string; icon: IconName } | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback(
    (message: string, options?: ToastOptions) => {
      if (timer.current !== null) clearTimeout(timer.current);
      setToast({ message, icon: options?.icon ?? "check" });
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }).start();
      timer.current = setTimeout(() => {
        Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver: true }).start(
          ({ finished }) => {
            if (finished) setToast(null);
          },
        );
      }, 2600);
    },
    [opacity],
  );

  const value = useMemo(() => ({ showToast }), [showToast]);
  return (
    <ToastContext value={value}>
      {children}
      {toast === null ? null : (
        <View pointerEvents="none" style={[styles.layer, { bottom: insets.bottom + 76 }]}>
          <Animated.View
            accessibilityLiveRegion="polite"
            accessibilityRole="alert"
            style={[
              styles.toast,
              {
                opacity,
                transform: [
                  { translateY: opacity.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) },
                ],
              },
            ]}
          >
            {/* Couleurs inversées par rapport au fond de l'écran, en mode clair comme en mode sombre. */}
            <Icon name={toast.icon} size={18} color={colors.background} />
            <AppText variant="bodySmall" style={[styles.text, { color: colors.background }]}>
              {toast.message}
            </AppText>
          </Animated.View>
        </View>
      )}
    </ToastContext>
  );
}

export function useToast(): ToastContextValue {
  const context = use(ToastContext);
  if (context === null) {
    throw new Error("useToast doit être utilisé sous ToastProvider");
  }
  return context;
}

const styles = StyleSheet.create({
  layer: {
    position: "absolute",
    start: spacing.md,
    end: spacing.md,
    alignItems: "center",
  },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: "100%",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.ms,
    borderRadius: radius.md,
    backgroundColor: colors.text,
    ...shadow.float,
  },
  text: {
    flexShrink: 1,
    fontWeight: "500",
  },
});

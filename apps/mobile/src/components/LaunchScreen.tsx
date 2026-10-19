import { useEffect, useRef } from "react";
import { Animated, Easing, StatusBar, StyleSheet, Text, View } from "react-native";
import { Logo } from "./Logo.tsx";

/**
 * Écran de démarrage de Choof CV (demande du 19/10/2026) : fond noir, logo « OO » qui apparaît en douceur puis
 * respire tant que l'application se prépare (polices, session). Indépendant des polices et des traductions, qui ne
 * sont peut-être pas encore chargées ; aucune durée imposée : il disparaît dès que l'application est prête.
 */
export function LaunchScreen({ label = "Choof CV" }: { label?: string }) {
  const appear = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const intro = Animated.timing(appear, {
      toValue: 1,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(breathe, {
          toValue: 0,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    intro.start(() => loop.start());
    return () => {
      intro.stop();
      loop.stop();
    };
  }, [appear, breathe]);

  const scale = Animated.multiply(
    appear.interpolate({ inputRange: [0, 1], outputRange: [0.86, 1] }),
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }),
  );
  return (
    <View
      style={styles.screen}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={label}
    >
      <StatusBar barStyle="light-content" />
      <Animated.View style={{ opacity: appear, transform: [{ scale }] }}>
        <Logo size={112} />
      </Animated.View>
      <Animated.View
        style={{
          opacity: appear,
          transform: [
            { translateY: appear.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
          ],
        }}
      >
        <Text style={styles.wordmark}>CHOOF CV</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 18,
    // Toujours noir (charte) : identique en mode clair et en mode sombre.
    backgroundColor: "#0A0A0A",
  },
  wordmark: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "800",
    letterSpacing: 4,
  },
});

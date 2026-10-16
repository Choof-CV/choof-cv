// Accueil de référence à l'ouverture ; le POC reste disponible dans son mode dédié.
import { useEffect, useState } from "react";
import { BackHandler, Linking, Platform, StatusBar, StyleSheet, Text, View } from "react-native";
import { BUILD_VERSIONS, resolveLaunch, type Launch } from "./src/metrics/runConfig";
import { FeedScreen } from "./src/feed/FeedScreen";
import { RecruitmentApp } from "./src/recruitment/RecruitmentApp";
import { WelcomeScreen, type AccountEntry } from "./src/recruitment/WelcomeScreen";
import OriginalMobileApp from "../mobile/App";

/** SHA Git intégré au bundle au moment du build (variable EXPO_PUBLIC_, inlinée par Expo). */
const BUILD_GIT_SHA = process.env.EXPO_PUBLIC_FEED_POC_GIT_SHA ?? null;

export default function App() {
  if (process.env.EXPO_PUBLIC_APP_MODE === "feed-poc") return <FeedPocApp />;
  if (process.env.EXPO_PUBLIC_APP_MODE === "recipe") return <RecipeApp />;
  return <OriginalMobileApp />;
}

function RecipeApp() {
  const [entry, setEntry] = useState<AccountEntry | null>(null);
  useEffect(() => {
    if (!entry) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      setEntry(null);
      return true;
    });
    return () => subscription.remove();
  }, [entry]);
  if (entry) return <RecruitmentApp entry={entry} onBack={() => setEntry(null)} />;
  return <WelcomeScreen onContinue={setEntry} />;
}

function FeedPocApp() {
  const [launch, setLaunch] = useState<Launch | null>(null);

  useEffect(() => {
    let cancelled = false;
    void Linking.getInitialURL().then(
      (url) => {
        if (cancelled) return;
        setLaunch(
          resolveLaunch(url, {
            platform: Platform.OS === "ios" ? "ios" : "android",
            gitSha: BUILD_GIT_SHA,
            jsDev: __DEV__,
            versions: BUILD_VERSIONS,
          }),
        );
      },
      (error: unknown) => {
        if (!cancelled) setLaunch({ kind: "error", errors: [String(error)] });
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {launch === null ? null : launch.kind === "error" ? (
        <View style={styles.error}>
          <Text style={styles.errorTitle}>Run refusé : aucune mesure</Text>
          {launch.errors.map((e) => (
            <Text key={e} style={styles.errorText}>
              {e}
            </Text>
          ))}
        </View>
      ) : (
        <FeedScreen run={launch.kind === "run" ? launch.header : null} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#000" },
  error: { flex: 1, justifyContent: "center", padding: 24 },
  errorTitle: { color: "#fff", fontSize: 18, marginBottom: 12 },
  errorText: { color: "#fff", fontSize: 14 },
});

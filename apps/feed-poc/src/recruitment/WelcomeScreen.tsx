import { useState } from "react";
import reference from "../../assets/welcome-reference.jpg";
import {
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

export interface AccountEntry {
  language: "fr" | "ar";
  role: "candidate" | "recruiter";
  mode: "signup" | "login";
}
// Original source artwork, clipped in the native view. System bars and surrounding UI are excluded.
function Artwork({
  crop,
  width,
}: {
  crop: { x: number; y: number; width: number; height: number };
  width: number;
}) {
  const scale = width / crop.width;
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{ width, height: crop.height * scale, overflow: "hidden" }}
    >
      <Image
        source={reference}
        resizeMode="stretch"
        style={{
          position: "absolute",
          width: 590 * scale,
          height: 1280 * scale,
          left: -crop.x * scale,
          top: -crop.y * scale,
        }}
      />
    </View>
  );
}
const words = {
  fr: {
    title: "Votre talent,\nen vidéo.",
    description:
      "Présentez-vous en moins de 90 secondes. Les recruteurs découvrent vos compétences, votre expérience et votre disponibilité.",
    candidate: "Je cherche un\nemploi",
    recruiter: "Je recrute",
    candidateDetail: "Espace candidat",
    recruiterDetail: "Espace entreprise",
    continueCandidate: "Continuer comme candidat",
    continueRecruiter: "Continuer comme recruteur",
    registered: "Déjà inscrit ?",
    login: "Se connecter",
    illustration: "CV vidéo, compétences et disponibilité visibles",
  },
  ar: {
    title: "موهبتك،\nبالفيديو.",
    description: "قدّم نفسك في أقل من 90 ثانية. يكتشف المشغّلون مهاراتك وخبرتك ومدى توفّرك.",
    candidate: "أبحث عن\nعمل",
    recruiter: "أوظّف",
    candidateDetail: "فضاء المرشح",
    recruiterDetail: "فضاء الشركة",
    continueCandidate: "المتابعة كمرشح",
    continueRecruiter: "المتابعة كمشغل",
    registered: "لديك حساب؟",
    login: "تسجيل الدخول",
    illustration: "سيرة ذاتية بالفيديو مع المهارات والتوفر",
  },
};
export function WelcomeScreen({ onContinue }: { onContinue: (entry: AccountEntry) => void }) {
  const [language, setLanguage] = useState<AccountEntry["language"]>("fr");
  const [role, setRole] = useState<AccountEntry["role"]>("candidate");
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width - 40, 480);
  const t = words[language];
  const rtl = language === "ar";
  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" hidden={false} />
      <SafeAreaView style={s.safe}>
        <ScrollView
          contentContainerStyle={[s.content, { width: contentWidth }]}
          showsVerticalScrollIndicator={false}
        >
          <View style={[s.header, rtl && s.reverse]}>
            <Text accessibilityLabel="CHOOF CV" style={s.brand}>
              CHOOF <Text style={s.accent}>CV</Text>
            </Text>
            <View style={s.languages}>
              {(["fr", "ar"] as const).map((value) => (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityLabel={value === "fr" ? "Français" : "العربية"}
                  accessibilityState={{ selected: language === value }}
                  onPress={() => setLanguage(value)}
                  style={[s.language, language === value && s.languageActive]}
                >
                  <Text style={[s.languageText, language === value && s.languageSelected]}>
                    {value === "fr" ? "Français" : "العربية"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View accessibilityRole="image" accessibilityLabel={t.illustration} style={s.hero}>
            <Artwork crop={{ x: 10, y: 198, width: 570, height: 416 }} width={contentWidth + 20} />
          </View>
          <Text style={[s.title, rtl && s.rtl]}>{t.title}</Text>
          <Text style={[s.description, rtl && s.rtl]}>{t.description}</Text>
          <View accessibilityRole="radiogroup" style={[s.roles, rtl && s.reverse]}>
            {(["candidate", "recruiter"] as const).map((value) => (
              <Pressable
                key={value}
                accessibilityRole="radio"
                accessibilityState={{ checked: role === value }}
                accessibilityLabel={t[value].replace("\n", " ")}
                onPress={() => setRole(value)}
                style={[s.roleCard, role === value && s.roleSelected]}
              >
                <View style={s.cardTop}>
                  <Artwork
                    crop={
                      value === "candidate"
                        ? { x: 52, y: 931, width: 64, height: 64 }
                        : { x: 325, y: 931, width: 64, height: 64 }
                    }
                    width={42}
                  />
                  <View style={[s.radio, role === value && s.radioChecked]}>
                    {role === value && <View style={s.radioDot} />}
                  </View>
                </View>
                <Text style={[s.roleTitle, rtl && s.rtl]}>{t[value]}</Text>
                <Text style={[s.roleDetail, rtl && s.rtl]}>
                  {value === "candidate" ? t.candidateDetail : t.recruiterDetail}
                </Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
      <SafeAreaView style={s.footerSafe}>
        <View style={[s.footer, { width: contentWidth }]}>
          <Pressable
            accessibilityRole="button"
            onPress={() => onContinue({ language, role, mode: "signup" })}
            style={s.continue}
          >
            <Text style={s.continueText}>
              {role === "candidate" ? t.continueCandidate : t.continueRecruiter}
            </Text>
          </Pressable>
          <View style={[s.loginRow, rtl && s.reverse]}>
            <Text style={s.loginHint}>{t.registered}</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => onContinue({ language, role, mode: "login" })}
              style={s.loginButton}
            >
              <Text style={s.loginText}>{t.login}</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f7f6f3" },
  safe: { flex: 1, paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight ?? 24) : 0 },
  content: { alignSelf: "center", paddingTop: 18, paddingBottom: 20 },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  brand: { fontSize: 23, fontWeight: "800", color: "#111827", letterSpacing: -0.8 },
  accent: { color: "#353ed1" },
  languages: { flexDirection: "row", backgroundColor: "#eeede9", padding: 3, borderRadius: 12 },
  language: { paddingHorizontal: 11, minHeight: 32, justifyContent: "center", borderRadius: 9 },
  languageActive: {
    backgroundColor: "#fff",
    shadowColor: "#000",
    shadowOpacity: 0.07,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  languageText: { fontSize: 14, fontWeight: "600", color: "#65656a" },
  languageSelected: { color: "#15171e" },
  hero: { alignItems: "center", marginTop: 22, marginBottom: 24 },
  title: {
    fontSize: 33,
    lineHeight: 38,
    letterSpacing: -0.8,
    fontWeight: "800",
    color: "#101620",
    marginBottom: 12,
  },
  description: { fontSize: 17, lineHeight: 25, color: "#5c5c64", marginBottom: 18 },
  roles: { flexDirection: "row", gap: 12 },
  roleCard: {
    flex: 1,
    minHeight: 146,
    padding: 14,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: "#e0dfdb",
    backgroundColor: "#fff",
  },
  roleSelected: { borderWidth: 2, borderColor: "#3540cd", backgroundColor: "#efeffc" },
  cardTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 11,
  },
  radio: {
    height: 22,
    width: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: "#d0d0cc",
    alignItems: "center",
    justifyContent: "center",
  },
  radioChecked: { borderWidth: 0, backgroundColor: "#3540cd" },
  radioDot: { height: 9, width: 9, borderRadius: 5, backgroundColor: "#fff" },
  roleTitle: { fontSize: 16, lineHeight: 20, color: "#111722", fontWeight: "700" },
  roleDetail: { fontSize: 14, color: "#65656a", marginTop: 4 },
  footerSafe: { backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#eeedea" },
  footer: { alignSelf: "center", paddingTop: 12, paddingBottom: 8 },
  continue: {
    backgroundColor: "#303ed0",
    minHeight: 54,
    borderRadius: 13,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  continueText: { fontSize: 17, fontWeight: "600", color: "#fff", textAlign: "center" },
  loginRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    marginTop: 7,
  },
  loginHint: { fontSize: 16, color: "#66666b" },
  loginButton: { minHeight: 44, justifyContent: "center" },
  loginText: { fontSize: 16, fontWeight: "700", color: "#3540cd" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
  reverse: { flexDirection: "row-reverse" },
});

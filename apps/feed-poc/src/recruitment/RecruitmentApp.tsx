import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  ApiError,
  apiOrigin,
  canRegister,
  request,
  type Me,
  type Meeting,
  type Notice,
} from "./api";
import type { AccountEntry } from "./WelcomeScreen";

const copy = {
  fr: {
    login: "Connexion",
    signup: "Inscription",
    email: "E-mail",
    password: "Mot de passe (12 caractères minimum)",
    name: "Nom complet",
    candidate: "Candidat",
    recruiter: "Recruteur",
    verify: "Vérifier le code",
    code: "Code à six chiffres",
    resend: "Renvoyer le code",
    forgot: "Mot de passe oublié",
    reset: "Changer le mot de passe",
    consent: "J’accepte les textes affichés et le traitement de mes données pour cette recette.",
    meetings: "Rencontres",
    profile: "Mon profil",
    notices: "Notifications",
    logout: "Déconnexion",
    refresh: "Actualiser",
    save: "Enregistrer",
    city: "Ville",
    title: "Métier",
    skills: "Compétences séparées par des virgules",
    urgentConsent: "Recevoir les alertes de recrutement urgent",
    companyName: "Entreprise",
    sector: "Secteur",
    representativeFunction: "Fonction du représentant",
    phone: "Téléphone",
    description: "Description",
    register: "S’inscrire",
    withdraw: "Se désinscrire",
    checkin: "Je suis présent",
    empty: "Aucun élément pour le moment.",
    network: "Connexion impossible. Vérifiez l’adresse API et le réseau.",
    expired: "Session expirée. Reconnectez-vous.",
    saved: "Enregistré.",
    mark: "Marquer comme lu",
    server: "Adresse API",
    test: "Environnement de recette",
    web: "Ouvrir la console web",
    pending: "Entreprise : validation admin requise",
    verified: "Entreprise vérifiée",
    verifiedCode: "Compte vérifié. Connectez-vous.",
    successReset: "Mot de passe changé. Connectez-vous.",
    slot: "Créneau",
    read: "Lu",
    apiHelp:
      "Sur téléphone, utilisez l’adresse réseau du PC. Une modification déconnecte votre session.",
  },
  ar: {
    login: "تسجيل الدخول",
    signup: "إنشاء حساب",
    email: "البريد الإلكتروني",
    password: "كلمة المرور (12 حرفاً على الأقل)",
    name: "الاسم الكامل",
    candidate: "مرشح",
    recruiter: "مشغل",
    verify: "تأكيد الرمز",
    code: "رمز من ستة أرقام",
    resend: "إعادة إرسال الرمز",
    forgot: "نسيت كلمة المرور",
    reset: "تغيير كلمة المرور",
    consent: "أوافق على النصوص المعروضة ومعالجة بياناتي في بيئة الاختبار.",
    meetings: "اللقاءات",
    profile: "ملفي",
    notices: "الإشعارات",
    logout: "تسجيل الخروج",
    refresh: "تحديث",
    save: "حفظ",
    city: "المدينة",
    title: "المهنة",
    skills: "المهارات مفصولة بفواصل",
    urgentConsent: "تلقي تنبيهات التوظيف العاجل",
    companyName: "الشركة",
    sector: "القطاع",
    representativeFunction: "وظيفة ممثل الشركة",
    phone: "الهاتف",
    description: "الوصف",
    register: "التسجيل",
    withdraw: "إلغاء التسجيل",
    checkin: "أنا حاضر",
    empty: "لا توجد عناصر حالياً.",
    network: "تعذر الاتصال. تحقق من عنوان الخادم والشبكة.",
    expired: "انتهت الجلسة. سجل الدخول مجدداً.",
    saved: "تم الحفظ.",
    mark: "تحديد كمقروء",
    server: "عنوان الخادم",
    test: "بيئة الاختبار",
    web: "فتح لوحة الويب",
    pending: "الشركة: تنتظر موافقة الإدارة",
    verified: "شركة معتمدة",
    verifiedCode: "تم تأكيد الحساب. سجل الدخول.",
    successReset: "تم تغيير كلمة المرور. سجل الدخول.",
    slot: "الموعد",
    read: "مقروء",
    apiHelp: "على الهاتف استعمل عنوان الحاسوب على الشبكة. تغيير العنوان ينهي الجلسة.",
  },
};
type Field =
  | "name"
  | "city"
  | "title"
  | "skills"
  | "companyName"
  | "sector"
  | "representativeFunction"
  | "phone"
  | "description";
const blank = {
  name: "",
  city: "",
  title: "",
  skills: "",
  companyName: "",
  sector: "",
  representativeFunction: "",
  phone: "",
  description: "",
};
const states: Record<string, [string, string]> = {
  published: ["Publié", "منشور"],
  open: ["Ouvert", "مفتوح"],
  closed: ["Clôturé", "مغلق"],
  cancelled: ["Annulé", "ملغى"],
  confirmed: ["Confirmé", "مؤكد"],
  waitlisted: ["Liste d’attente", "قائمة الانتظار"],
  completed: ["Terminé", "مكتمل"],
  absent: ["Absent", "غائب"],
  shortlisted: ["Présélectionné", "منتقى"],
  follow_up: ["À recontacter", "للمتابعة"],
  hired: ["Recruté", "مقبول"],
  rejected: ["Refusé", "مرفوض"],
  review: ["À examiner", "قيد المراجعة"],
  urgent: ["Recrutement urgent", "توظيف عاجل"],
  invitation: ["Invitation", "دعوة"],
  promoted: ["Place attribuée", "تم تخصيص مكان"],
  reminder: ["Rappel de créneau", "تذكير بالموعد"],
  opening_reminder: ["Ouverture prochaine", "الافتتاح قريباً"],
  called: ["Vous êtes appelé", "تم استدعاؤك"],
  decision: ["Décision disponible", "القرار متاح"],
};

export function RecruitmentApp({ onBack, entry }: { onBack?: () => void; entry?: AccountEntry }) {
  const [lang, setLang] = useState<"fr" | "ar">(entry?.language ?? "fr");
  const t = copy[lang];
  const rtl = lang === "ar";
  const [origin, setOrigin] = useState(
    process.env.EXPO_PUBLIC_API_URL ??
      (Platform.OS === "android" ? "http://10.0.2.2:3000" : "http://127.0.0.1:3000"),
  );
  const [draftOrigin, setDraftOrigin] = useState(origin);
  const [token, setToken] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<"login" | "signup" | "verify" | "reset">(entry?.mode ?? "login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState<"candidate" | "recruiter">(entry?.role ?? "candidate");
  const [consent, setConsent] = useState(false);
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [legal, setLegal] = useState<{
    version: string;
    terms: string;
    privacy: string;
    termsAr: string;
    privacyAr: string;
  } | null>(null);
  const [tab, setTab] = useState<"meetings" | "profile" | "notices">("meetings");
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [form, setForm] = useState(blank);
  const [urgent, setUrgent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const inFlight = useRef(false);
  const status = (key: string) => states[key]?.[rtl ? 1 : 0] ?? key;
  const clearSession = () => {
    generation.current++;
    setToken("");
    setMe(null);
    setMeetings([]);
    setNotices([]);
    setForm(blank);
    setPassword("");
    setCode("");
    setChallenge("");
    setMode("login");
  };
  const api = <T,>(path: string, method = "GET", body?: unknown, auth = token) =>
    request<T>(origin, path, auth, method, body);
  const errorText = (error: unknown) =>
    error instanceof ApiError
      ? `${rtl ? "تعذر تنفيذ الطلب" : "Demande refusée"} (${error.code})`
      : t.network;
  async function action(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage("");
    try {
      await task();
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
        setMessage(t.expired);
      } else setMessage(errorText(error));
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  async function refresh(auth = token, session = generation.current) {
    const [events, messages] = await Promise.all([
      api<Meeting[]>("speed-meetings", "GET", undefined, auth),
      api<Notice[]>("speed-meetings/notifications", "GET", undefined, auth),
    ]);
    if (generation.current === session) {
      setMeetings(events);
      setNotices(messages);
    }
  }
  function fill(user: Me) {
    setMe(user);
    const p = user.profile;
    setForm({ ...blank, ...p, name: user.name, skills: (p?.skills ?? []).join(", ") });
    setUrgent(p?.urgentConsent ?? false);
  }
  useEffect(() => {
    let active = true;
    setLegal(null);
    void request<typeof legal>(origin, "auth/legal").then(
      (value) => {
        if (active) setLegal(value);
      },
      (error) => {
        if (active) setMessage(errorText(error));
      },
    );
    return () => {
      active = false;
    };
    // Changing language does not fetch a new legal version.
  }, [origin]);
  useEffect(() => {
    if (!token) return;
    let active = true;
    let polling = false;
    const poll = async () => {
      if (!active || polling || AppState.currentState !== "active" || inFlight.current) return;
      polling = true;
      try {
        await refresh();
      } catch (error) {
        if (active) {
          if (error instanceof ApiError && error.status === 401) {
            clearSession();
            setMessage(t.expired);
          } else setMessage(errorText(error));
        }
      } finally {
        polling = false;
      }
    };
    const timer = setInterval(() => {
      void poll();
    }, 15000);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void poll();
    });
    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();
    };
    // The session's API origin is immutable; callbacks are replaced after login/language change.
  }, [token, origin, lang]);
  const button = (label: string, task: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: busy || disabled }}
      disabled={busy || disabled}
      onPress={task}
      style={[s.button, (busy || disabled) && s.disabled]}
    >
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
  const input = (
    label: string,
    value: string,
    change: (value: string) => void,
    secret = false,
    numeric = false,
  ) => (
    <View key={label}>
      <Text style={[s.label, rtl && s.rtl]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={[s.input, rtl && s.rtl]}
        value={value}
        onChangeText={change}
        secureTextEntry={secret}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={numeric ? "number-pad" : label === t.email ? "email-address" : "default"}
        editable={!busy}
      />
    </View>
  );
  async function authenticate() {
    if (mode === "login") {
      const session = await api<{ token: string }>("auth/login", "POST", { email, password });
      const user = await api<Me>("auth/me", "GET", undefined, session.token);
      generation.current++;
      setToken(session.token);
      setPassword("");
      fill(user);
      await refresh(session.token);
    } else if (mode === "signup" && legal && consent) {
      const result = await api<{ challengeId: string }>("auth/signup", "POST", {
        email,
        password,
        name,
        role,
        language: lang,
        termsVersion: legal.version,
        privacyVersion: legal.version,
        processingConsent: true,
      });
      setChallenge(result.challengeId);
      setCode("");
      setPassword("");
      setMode("verify");
    } else if (mode === "verify" || mode === "reset") {
      await api(mode === "verify" ? "auth/verify" : "auth/reset-password", "POST", {
        challengeId: challenge,
        code,
        ...(mode === "reset" ? { password } : {}),
      });
      setMode("login");
      setCode("");
      setChallenge("");
      setPassword("");
      setMessage(mode === "verify" ? t.verifiedCode : t.successReset);
    }
  }
  async function save() {
    const body =
      me?.role === "candidate"
        ? {
            name: form.name,
            city: form.city,
            title: form.title,
            skills: form.skills
              .split(/[,،]/)
              .map((v) => v.trim())
              .filter(Boolean),
            urgentConsent: urgent,
            language: lang,
          }
        : {
            name: form.name,
            city: form.city,
            companyName: form.companyName,
            sector: form.sector,
            representativeFunction: form.representativeFunction,
            phone: form.phone,
            description: form.description,
            language: lang,
          };
    await api(`profiles/${me?.role === "candidate" ? "candidate" : "company"}`, "PUT", body);
    fill(await api<Me>("auth/me"));
    await refresh();
    setMessage(t.saved);
  }
  return (
    <SafeAreaView style={s.root}>
      <KeyboardAvoidingView style={s.root} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {onBack && button(rtl ? "العودة" : "Retour", onBack)}
          <Text style={s.heading}>CHOOF CV</Text>
          <Text style={[s.label, rtl && s.rtl]}>{t.test}</Text>
          {button(rtl ? "Français" : "العربية", () => setLang(rtl ? "fr" : "ar"))}
          {busy && <ActivityIndicator accessibilityLabel={rtl ? "جار التحميل" : "Chargement"} />}
          {!!message && (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[s.message, rtl && s.rtl]}
            >
              {message}
            </Text>
          )}
          {!me ? (
            <View style={s.card}>
              {input(t.server, draftOrigin, setDraftOrigin)}
              <Text style={[s.label, rtl && s.rtl]}>{t.apiHelp}</Text>
              {button(t.save, () => {
                void action(async () => {
                  const value = apiOrigin(draftOrigin);
                  clearSession();
                  setOrigin(value);
                  setConsent(false);
                });
              })}
              <Text style={[s.title, rtl && s.rtl]}>
                {t[mode === "verify" ? "verify" : mode === "reset" ? "reset" : mode]}
              </Text>
              {input(t.email, email, setEmail)}
              {mode === "signup" && (
                <>
                  {input(t.name, name, setName)}
                  {button(t[role], () => setRole(role === "candidate" ? "recruiter" : "candidate"))}
                  <Text style={[s.label, rtl && s.rtl]}>{rtl ? legal?.termsAr : legal?.terms}</Text>
                  <Text style={[s.label, rtl && s.rtl]}>
                    {rtl ? legal?.privacyAr : legal?.privacy}
                  </Text>
                  <View style={s.row}>
                    <Switch
                      accessibilityLabel={t.consent}
                      value={consent}
                      onValueChange={setConsent}
                      disabled={busy}
                    />
                    <Text style={[s.flex, rtl && s.rtl]}>{t.consent}</Text>
                  </View>
                </>
              )}
              {mode !== "verify" && input(t.password, password, setPassword, true)}
              {(mode === "verify" || mode === "reset") && input(t.code, code, setCode, false, true)}
              {button(
                t[mode === "verify" ? "verify" : mode === "reset" ? "reset" : mode],
                () => {
                  void action(authenticate);
                },
                mode === "signup" && (!legal || !consent),
              )}
              {button(mode === "signup" ? t.login : t.signup, () => {
                setMode(mode === "signup" ? "login" : "signup");
                setPassword("");
                setMessage("");
                setConsent(false);
              })}
              {mode !== "login" &&
                button(t.login, () => {
                  setMode("login");
                  setPassword("");
                  setMessage("");
                })}
              {button(mode === "verify" ? t.resend : t.forgot, () => {
                void action(async () => {
                  const result = await api<{ challengeId: string }>(
                    mode === "verify" ? "auth/resend" : "auth/forgot-password",
                    "POST",
                    { email },
                  );
                  setChallenge(result.challengeId);
                  setCode("");
                  setPassword("");
                  setMode(mode === "verify" ? "verify" : "reset");
                });
              })}
            </View>
          ) : (
            <>
              <Text style={[s.title, rtl && s.rtl]}>{me.name}</Text>
              <View style={[s.row, rtl && s.rowRtl]}>
                {(["meetings", "profile", "notices"] as const).map((item) => (
                  <View key={item} style={s.flex}>
                    {button(
                      t[item] +
                        (item === "notices" ? ` (${notices.filter((n) => !n.read).length})` : ""),
                      () => setTab(item),
                    )}
                  </View>
                ))}
              </View>
              {button(t.logout, () => {
                void action(async () => {
                  try {
                    await api("auth/logout", "POST");
                  } finally {
                    clearSession();
                  }
                });
              })}
              {tab === "profile" ? (
                <View style={s.card}>
                  {me.role === "admin" ? (
                    button(t.web, () => {
                      void action(async () => {
                        await Linking.openURL(`${origin}/recruitment`);
                      });
                    })
                  ) : (
                    <>
                      {me.role === "recruiter" && (
                        <Text style={[s.label, rtl && s.rtl]}>
                          {me.profile?.verificationStatus === "verified" ? t.verified : t.pending}
                        </Text>
                      )}
                      {(me.role === "candidate"
                        ? ["name", "city", "title", "skills"]
                        : [
                            "name",
                            "companyName",
                            "city",
                            "sector",
                            "representativeFunction",
                            "phone",
                            "description",
                          ]
                      ).map((key) =>
                        input(t[key as Field], form[key as Field], (value) =>
                          setForm((current) => ({ ...current, [key]: value })),
                        ),
                      )}
                      {me.role === "candidate" && (
                        <View style={s.row}>
                          <Switch
                            accessibilityLabel={t.urgentConsent}
                            value={urgent}
                            onValueChange={setUrgent}
                            disabled={busy}
                          />
                          <Text style={[s.flex, rtl && s.rtl]}>{t.urgentConsent}</Text>
                        </View>
                      )}
                      {button(t.save, () => {
                        void action(save);
                      })}
                      {button(t.refresh, () => {
                        void action(async () => fill(await api<Me>("auth/me")));
                      })}
                    </>
                  )}
                </View>
              ) : (
                <>
                  {button(t.refresh, () => {
                    void action(() => refresh());
                  })}
                  {tab === "notices" ? (
                    <>
                      {notices.length === 0 && <Text style={s.label}>{t.empty}</Text>}
                      {[...notices].reverse().map((notice) => (
                        <View key={notice.id} style={s.card}>
                          <Text style={[s.title, rtl && s.rtl]}>{status(notice.kind)}</Text>
                          <Text style={s.label}>
                            {meetings.find((event) => event.id === notice.meetingId)?.title ?? ""}
                          </Text>
                          <Text style={s.label}>
                            {new Date(notice.createdAt).toLocaleString(lang)}
                          </Text>
                          {notice.read ? (
                            <Text style={s.label}>{t.read}</Text>
                          ) : (
                            button(t.mark, () => {
                              void action(async () => {
                                await api(`speed-meetings/notifications/${notice.id}/read`, "POST");
                                await refresh();
                              });
                            })
                          )}
                        </View>
                      ))}
                    </>
                  ) : (
                    <>
                      {me.role !== "candidate" &&
                        button(t.web, () => {
                          void action(async () => {
                            await Linking.openURL(`${origin}/recruitment`);
                          });
                        })}
                      {meetings.length === 0 && <Text style={s.label}>{t.empty}</Text>}
                      {meetings.map((event) => {
                        const mine = event.registrations.find((reg) => reg.candidateId === me.id);
                        return (
                          <View key={event.id} style={s.card}>
                            <Text style={[s.title, rtl && s.rtl]}>{event.title}</Text>
                            <Text style={[s.label, rtl && s.rtl]}>
                              {event.company} · {event.city}
                            </Text>
                            <Text style={[s.label, rtl && s.rtl]}>{event.description}</Text>
                            <Text style={[s.label, rtl && s.rtl]}>
                              {status(event.status)}
                              {event.urgent ? ` · ${status("urgent")}` : ""}
                            </Text>
                            <Text style={s.label}>
                              {new Date(event.startsAt).toLocaleString(lang)} ·{" "}
                              {event.counts.confirmed}/{event.capacity}
                            </Text>
                            <Text style={[s.label, rtl && s.rtl]}>
                              {event.skills.join("، ")}
                              {event.mode === "in_person" ? ` · ${event.location}` : ""}
                            </Text>
                            {mine && (
                              <>
                                <Text style={[s.label, rtl && s.rtl]}>
                                  {status(mine.status)}
                                  {mine.decision ? ` · ${status(mine.decision)}` : ""}
                                </Text>
                                {mine.slot !== null && (
                                  <Text style={s.label}>
                                    {t.slot}:{" "}
                                    {new Date(
                                      Date.parse(event.startsAt) +
                                        mine.slot * event.durationMinutes * 60000,
                                    ).toLocaleString(lang)}
                                  </Text>
                                )}
                              </>
                            )}
                            {canRegister(event) &&
                              button(t.register, () => {
                                void action(async () => {
                                  await api(`speed-meetings/${event.id}/register`, "POST");
                                  await refresh();
                                });
                              })}
                            {mine &&
                              ["confirmed", "waitlisted"].includes(mine.status) &&
                              button(t.withdraw, () => {
                                void action(async () => {
                                  await api(`speed-meetings/${event.id}/withdraw`, "POST");
                                  await refresh();
                                });
                              })}
                            {mine?.status === "confirmed" &&
                              !mine.checkedInAt &&
                              event.status === "open" &&
                              button(t.checkin, () => {
                                void action(async () => {
                                  await api(`speed-meetings/${event.id}/check-in`, "POST");
                                  await refresh();
                                });
                              })}
                          </View>
                        );
                      })}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#f4f6fa" },
  content: { padding: 20, gap: 12, paddingBottom: 48 },
  heading: { fontSize: 27, fontWeight: "700", color: "#183653" },
  title: { fontSize: 19, fontWeight: "600", color: "#183653", marginBottom: 8 },
  card: { backgroundColor: "#fff", padding: 16, borderRadius: 14, gap: 10 },
  label: { color: "#334155", fontSize: 15, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: "#64748b",
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 12,
    color: "#172b43",
    fontSize: 16,
    minHeight: 48,
  },
  button: {
    backgroundColor: "#174d75",
    padding: 12,
    borderRadius: 8,
    minHeight: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: { color: "#fff", fontWeight: "600", textAlign: "center" },
  disabled: { opacity: 0.5 },
  message: { color: "#8b251c", padding: 12, backgroundColor: "#fff0eb" },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  rowRtl: { flexDirection: "row-reverse" },
  flex: { flex: 1, color: "#334155" },
  rtl: { textAlign: "right", writingDirection: "rtl" },
});

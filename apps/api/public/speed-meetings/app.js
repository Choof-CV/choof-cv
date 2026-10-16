const $ = (selector) => document.querySelector(selector);
const fr = {
  eyebrow: "RENCONTREZ VOTRE PROCHAINE ÉQUIPE",
  heroTitle: "Un échange court.\nUne vraie opportunité.",
  heroCopy:
    "Organisez vos Speed Meetings et rencontrez les candidats disponibles pour vos recrutements urgents.",
  meetings: "Speed Meetings",
  notices: "Notifications",
  create: "+ Créer un événement",
  list: "Vos rencontres",
  createTitle: "Nouvelle rencontre",
  publish: "Publier la rencontre",
  logout: "Déconnexion",
  title: "Poste à pourvoir",
  company: "Entreprise",
  city: "Ville",
  mode: "Format",
  starts: "Début",
  ends: "Fin",
  duration: "Minutes par entretien",
  capacity: "Nombre de places",
  access: "Accès",
  targetCity: "Ville ciblée (facultatif)",
  skills: "Compétences requises, séparées par virgules",
  location: "Adresse (obligatoire en présentiel)",
  description: "Présentation de la rencontre",
  urgentCheck: "Recrutement urgent · alerter les candidats éligibles ayant donné leur consentement",
  published: "Inscriptions ouvertes",
  open: "Salle ouverte",
  closed: "Terminé",
  cancelled: "Annulé",
  pending: "En attente de validation",
  verified: "Entreprise vérifiée",
  remote: "À distance · vidéo",
  in_person: "Présentiel",
  urgent: "URGENT",
  public: "Ouvert sur inscription",
  invitation: "Sur invitation",
  confirmed: "Confirmé",
  waitlisted: "Liste d'attente",
  withdrawn: "Retiré",
  completed: "Entretien réalisé",
  absent: "Absent",
  shortlisted: "Présélectionné",
  follow_up: "Entretien complémentaire",
  hired: "Retenu",
  rejected: "Refusé",
  review: "À revoir",
  details: "Voir la rencontre",
  noMeetings: "Votre prochaine rencontre commence ici",
  emptyCopy: "Publiez un événement ou choisissez un compte candidat pour découvrir les rencontres.",
  register: "Confirmer mon inscription",
  withdraw: "Me désinscrire",
  checkIn: "Entrer dans la salle d'attente",
  waiting: "Vous êtes dans la salle d'attente. Le recruteur vous appellera ici.",
  waitlistCopy: "Vous serez confirmé automatiquement dès qu'une place se libère.",
  ineligible: "Votre profil ne correspond pas aux critères de cette rencontre.",
  inviteRequired: "Une invitation est nécessaire pour vous inscrire.",
  slot: "Votre créneau",
  candidates: "Candidats",
  status: "Statut",
  actions: "Actions",
  call: "Appeler",
  markAbsent: "Marquer absent",
  openRoom: "Ouvrir la salle",
  close: "Clôturer",
  cancel: "Annuler",
  invite: "Inviter les candidats éligibles",
  join: "Rejoindre l'entretien vidéo",
  noRoster: "Les inscriptions apparaîtront ici.",
  present: "Présents",
  decision: "Décision",
  internalNote: "Note interne (privée)",
  finish: "Enregistrer et terminer",
  saved: "Action enregistrée.",
  refreshError: "Connexion interrompue. Nouvelle tentative automatique.",
  unknownError: "L'action a échoué. Réessayez.",
  confirmedNotice: "Votre inscription a été enregistrée.",
  urgentNotice: "Une entreprise recrute en urgence près de vous.",
  invitationNotice: "Vous êtes invité à un Speed Meeting.",
  promotedNotice: "Une place s'est libérée : votre inscription est confirmée.",
  reminderNotice: "Votre entretien commence dans moins de cinq minutes.",
  opening_reminderNotice: "Le Speed Meeting commence dans moins de quinze minutes.",
  calledNotice: "Le recruteur vous attend en entretien.",
  decisionNotice: "Le résultat de votre entretien est disponible.",
  cancelledNotice: "La rencontre a été annulée.",
  noNotices: "Vous êtes à jour",
  read: "Marquer comme lu",
  callLabel: "ENTRETIEN EN DIRECT",
  connecting: "Connexion en cours…",
  connected: "Vous êtes en direct",
  disconnected: "Connexion interrompue. Quittez puis rejoignez l'appel.",
  mediaError:
    "Caméra ou micro indisponible. Vérifiez les autorisations du navigateur, puis rejoignez à nouveau.",
  rtcError:
    "Le direct n'a pas pu se connecter. Quittez puis rejoignez l'appel ; un relais TURN peut être nécessaire entre réseaux différents.",
  peerLeft: "Votre interlocuteur a quitté l'appel.",
  microphone: "Micro",
  camera: "Caméra",
  leave: "Quitter l'appel",
  timingHint:
    "Prévoir assez de temps pour toutes les places. Les horaires affichés suivent votre fuseau local.",
  callHint:
    "L'appel n'est pas enregistré. Autorisez la caméra et le micro. Utilisez deux onglets ou fenêtres avec des comptes différents.",
};
const ar = {
  ...fr,
  eyebrow: "التقوا بفريقكم القادم",
  heroTitle: "لقاء قصير.\nفرصة حقيقية.",
  heroCopy: "نظموا لقاءات توظيف سريعة وتواصلوا مع المرشحين المتاحين للتوظيف العاجل.",
  meetings: "لقاءات سريعة",
  notices: "الإشعارات",
  create: "+ إنشاء لقاء",
  list: "اللقاءات",
  createTitle: "لقاء جديد",
  publish: "نشر اللقاء",
  logout: "تسجيل الخروج",
  title: "المنصب المطلوب",
  company: "الشركة",
  city: "المدينة",
  mode: "نوع اللقاء",
  starts: "البداية",
  ends: "النهاية",
  duration: "مدة المقابلة بالدقائق",
  capacity: "عدد الأماكن",
  access: "الدخول",
  targetCity: "المدينة المستهدفة (اختياري)",
  skills: "المهارات المطلوبة، مفصولة بفواصل",
  location: "العنوان (إجباري للحضور)",
  description: "وصف اللقاء",
  urgentCheck: "توظيف عاجل · إشعار المرشحين المؤهلين الذين وافقوا على التنبيهات",
  published: "التسجيل مفتوح",
  open: "القاعة مفتوحة",
  closed: "انتهى",
  cancelled: "ألغي",
  pending: "في انتظار التحقق",
  verified: "شركة مؤكدة",
  remote: "عن بعد · فيديو",
  in_person: "حضوري",
  urgent: "عاجل",
  public: "متاح بالتسجيل",
  invitation: "بدعوة فقط",
  confirmed: "مؤكد",
  waitlisted: "قائمة الانتظار",
  withdrawn: "انسحب",
  completed: "أجريت المقابلة",
  absent: "غائب",
  shortlisted: "اختير مبدئيا",
  follow_up: "مقابلة إضافية",
  hired: "مقبول",
  rejected: "مرفوض",
  review: "للمراجعة",
  details: "عرض اللقاء",
  noMeetings: "لقاؤكم القادم يبدأ هنا",
  emptyCopy: "انشروا لقاء أو اختاروا حساب مرشح لاستعراض الفرص.",
  register: "تأكيد التسجيل",
  withdraw: "إلغاء تسجيلي",
  checkIn: "الدخول إلى قاعة الانتظار",
  waiting: "أنت في قاعة الانتظار. سيستدعيك مسؤول التوظيف هنا.",
  waitlistCopy: "سيؤكد تسجيلك تلقائيا عند توفر مكان.",
  ineligible: "ملفك لا يطابق شروط هذا اللقاء.",
  inviteRequired: "تحتاج إلى دعوة للتسجيل.",
  slot: "موعدك",
  candidates: "المرشحون",
  status: "الحالة",
  actions: "الإجراءات",
  call: "استدعاء",
  markAbsent: "تسجيل غياب",
  openRoom: "فتح القاعة",
  close: "إنهاء اللقاء",
  cancel: "إلغاء",
  invite: "دعوة المرشحين المؤهلين",
  join: "الدخول إلى مقابلة الفيديو",
  noRoster: "ستظهر التسجيلات هنا.",
  present: "الحاضرون",
  decision: "القرار",
  internalNote: "ملاحظة داخلية (خاصة)",
  finish: "حفظ وإنهاء",
  saved: "تم حفظ الإجراء.",
  refreshError: "انقطع الاتصال. سنحاول مجددا تلقائيا.",
  unknownError: "تعذر إتمام الإجراء. حاول مجددا.",
  confirmedNotice: "تم تسجيل طلبك.",
  urgentNotice: "شركة توظف بشكل عاجل بالقرب منك.",
  invitationNotice: "وصلتك دعوة إلى لقاء سريع.",
  promotedNotice: "توفر مكان وتم تأكيد تسجيلك.",
  reminderNotice: "تبدأ مقابلتك خلال أقل من خمس دقائق.",
  opening_reminderNotice: "يبدأ اللقاء خلال أقل من خمس عشرة دقيقة.",
  calledNotice: "مسؤول التوظيف ينتظرك في المقابلة.",
  decisionNotice: "نتيجة مقابلتك متاحة.",
  cancelledNotice: "تم إلغاء اللقاء.",
  noNotices: "لا إشعارات جديدة",
  read: "تحديد كمقروء",
  callLabel: "مقابلة مباشرة",
  connecting: "جاري الاتصال…",
  connected: "أنت في مقابلة مباشرة",
  disconnected: "انقطع الاتصال. غادر المكالمة ثم عد إليها.",
  mediaError: "الكاميرا أو الميكروفون غير متاح. تحقق من أذونات المتصفح ثم أعد المحاولة.",
  rtcError: "تعذر الاتصال المباشر. أعد المحاولة. قد تحتاج الشبكات المختلفة إلى خادم TURN.",
  peerLeft: "غادر الطرف الآخر المكالمة.",
  microphone: "الميكروفون",
  camera: "الكاميرا",
  leave: "مغادرة المكالمة",
  timingHint: "خصص وقتا كافيا لجميع المقابلات. الأوقات معروضة بتوقيتك المحلي.",
  callHint:
    "المكالمة غير مسجلة. اسمح باستخدام الكاميرا والميكروفون. استعمل نافذتين بحسابين مختلفين.",
};
const reasons = {
  START_IN_PAST: ["Choisissez une date actuelle ou future.", "اختر موعدا حاليا أو مستقبليا."],
  CRITERIA_NOT_MET: [fr.ineligible, ar.ineligible],
  INVITATION_REQUIRED: [fr.inviteRequired, ar.inviteRequired],
  ALREADY_REGISTERED: ["Vous êtes déjà inscrit.", "أنت مسجل بالفعل."],
  MEETING_ENDED: ["Cette rencontre est terminée ou annulée.", "انتهى اللقاء أو ألغي."],
  OUTSIDE_OPENING_WINDOW: [
    "La salle ouvre au plus tôt 15 minutes avant le début.",
    "يمكن فتح القاعة قبل البداية بخمس عشرة دقيقة.",
  ],
  CANNOT_START_INTERVIEW: [
    "Attendez le début de l'événement et la présence du candidat. Un seul entretien peut être actif.",
    "انتظر بدء اللقاء وحضور المرشح. يمكن إجراء مقابلة واحدة في كل مرة.",
  ],
  CANNOT_MARK_ABSENT: [
    "L'absence se constate à partir du créneau prévu, pour un candidat non présent.",
    "يسجل الغياب بعد الموعد المحدد إذا لم يحضر المرشح.",
  ],
  FINISH_ACTIVE_INTERVIEW: ["Terminez d'abord l'entretien actif.", "أنه المقابلة الجارية أولا."],
  VALIDATION_FAILED: [
    "Vérifiez les champs et prévoyez assez de temps pour toutes les places.",
    "تحقق من الحقول وخصص وقتا كافيا لكل الأماكن.",
  ],
  WAITING_ROOM_UNAVAILABLE: [
    "La salle n'est pas ouverte ou votre inscription n'est pas confirmée.",
    "القاعة غير مفتوحة أو التسجيل غير مؤكد.",
  ],
  INELIGIBLE_INVITATION: [
    "Les invitations doivent respecter les critères de la rencontre.",
    "يجب أن تطابق الدعوات شروط اللقاء.",
  ],
};
let language = sessionStorage.getItem("sm-language") || "fr";
let session = JSON.parse(sessionStorage.getItem("sm-session") || "null");
let identityMode = false,
  legal = null,
  identityProfile = null;
let accounts = [],
  meetings = [],
  notices = [],
  selectedId = null,
  refreshing = false,
  callState = null;
const t = (key) => (language === "ar" ? ar : fr)[key] || key;
const escape = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char],
  );
const date = (value) =>
  new Intl.DateTimeFormat(language === "ar" ? "ar-MA" : "fr-MA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
const btn = (action, label, id = "", style = "") =>
  `<button data-action="${action}" data-id="${escape(id)}" class="${style}">${escape(t(label))}</button>`;
const feedback = (message, error = false) => {
  $("#feedback").hidden = false;
  $("#feedback").className = error ? "error" : "";
  $("#feedback").textContent = message;
};
async function api(path = "", method = "GET", body) {
  const response = await fetch(`/v1/speed-meetings${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      session = null;
      sessionStorage.removeItem("sm-session");
    }
    const error = new Error(
      reasons[data.reason || data.code]?.[language === "ar" ? 1 : 0] || t("unknownError"),
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
function translate() {
  document.documentElement.lang = language;
  document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  $("#language").textContent = language === "ar" ? "Français" : "العربية";
  const mapping = {
    "#eyebrow": "eyebrow",
    "#hero-title": "heroTitle",
    "#hero-copy": "heroCopy",
    "#meetings-tab": "meetings",
    "#new-meeting": "create",
    "#list-title": "list",
    "#create-title": "createTitle",
    "#publish": "publish",
    "#logout": "logout",
    "#call-label": "callLabel",
    "#microphone": "microphone",
    "#camera": "camera",
    "#leave-call": "leave",
    "#timing-hint": "timingHint",
    "#call-hint": "callHint",
  };
  for (const [selector, key] of Object.entries(mapping)) $(selector).textContent = t(key);
  $("#hero-title").style.whiteSpace = "pre-line";
  $("#notices-tab").firstChild.textContent = `${t("notices")} `;
  document.querySelectorAll("[data-t]").forEach((element) => {
    element.textContent = t(element.dataset.t);
  });
  document.querySelectorAll('select[name="mode"] option').forEach((option) => {
    option.textContent = t(option.value);
  });
  document.querySelectorAll('select[name="access"] option').forEach((option) => {
    option.textContent = t(option.value);
  });
  render();
}
function render() {
  const recruiter = session?.account.role === "recruiter";
  $("#new-meeting").hidden = !recruiter;
  $("#account").value = session?.account.id || "";
  $("#logout").hidden = !session;
  if (identityMode) renderIdentity();
  $("#meeting-count").textContent = meetings.length;
  $("#unread").textContent = notices.filter((notice) => !notice.read).length;
  $("#meetings").innerHTML = meetings.length
    ? meetings
        .slice()
        .reverse()
        .map(
          (meeting) =>
            `<article class="card ${meeting.id === selectedId ? "selected" : ""}"><span class="badge">${escape(t(meeting.status))}</span>${meeting.urgent ? `<span class="badge urgent">${escape(t("urgent"))}</span>` : ""}<h3>${escape(meeting.title)}</h3><p class="meta">${escape(meeting.company)} · ${escape(meeting.city)}<br>${escape(date(meeting.startsAt))}<br>${escape(t(meeting.mode))} · ${meeting.durationMinutes} min</p>${btn("select", "details", meeting.id)}</article>`,
        )
        .join("")
    : `<div class="empty"><strong>${escape(t("noMeetings"))}</strong>${escape(t("emptyCopy"))}</div>`;
  renderDetail();
  $("#notifications").innerHTML = notices.length
    ? notices
        .slice()
        .reverse()
        .map(
          (notice) =>
            `<article class="notice"><div><span class="badge">${escape(date(notice.createdAt))}</span><p>${escape(t(`${notice.kind}Notice`))}</p><strong>${escape(meetings.find((meeting) => meeting.id === notice.meetingId)?.title || "Speed Meeting")}</strong></div>${notice.read ? "" : btn("read", "read", notice.id)}</article>`,
        )
        .join("")
    : `<div class="empty">${escape(t("noNotices"))}</div>`;
}
function renderDetail() {
  const meeting = meetings.find((item) => item.id === selectedId);
  $("#detail").hidden = !meeting;
  if (!meeting) return;
  const recruiter = session?.account.id === meeting.ownerId;
  const ended =
    ["closed", "cancelled"].includes(meeting.status) || Date.parse(meeting.endsAt) <= Date.now();
  const mine = meeting.registrations.find(
    (item) => item.candidateId === session?.account.id && item.status !== "withdrawn",
  );
  const active = meeting.registrations.find((item) => item.id === meeting.activeRegistrationId);
  const slotAt = (item) =>
    item.slot === null
      ? "—"
      : date(new Date(Date.parse(meeting.startsAt) + item.slot * meeting.durationMinutes * 60000));
  let content = `<div class="section-heading"><h2>${escape(meeting.title)}</h2><span class="badge">${escape(t(meeting.status))}</span></div><p class="meta">${escape(meeting.company)} · ${escape(meeting.city)} · ${escape(t(meeting.mode))}<br>${escape(date(meeting.startsAt))} → ${escape(date(meeting.endsAt))}</p><p>${escape(meeting.description)}</p><p class="meta">${escape(meeting.skills.join(" · "))} ${escape(meeting.targetCity)} ${escape(meeting.location)}</p>`;
  if (recruiter) {
    content += `<div class="stats">${["confirmed", "waitlisted", "present", "completed", "absent"].map((key) => `<div class="stat"><b>${meeting.counts[key]}</b>${escape(t(key))}</div>`).join("")}</div>`;
    if (!ended)
      content += `<div class="actions">${meeting.status === "published" ? btn("open", "openRoom", "", "primary") : ""}${btn("invite", "invite")}${btn("close", "close")}${btn("cancel", "cancel", "", "danger")}</div>`;
    content += `<h3>${escape(t("candidates"))}</h3><div class="table-scroll"><table class="roster"><thead><tr><th>${escape(t("candidates"))}</th><th>${escape(t("slot"))}</th><th>${escape(t("status"))}</th><th>${escape(t("actions"))}</th></tr></thead><tbody>${meeting.registrations.map((item) => `<tr><td>${escape(item.candidateName)}${item.checkedInAt ? " ●" : ""}</td><td>${escape(slotAt(item))}</td><td>${escape(t(item.status))}${item.decision ? ` · ${escape(t(item.decision))}` : ""}</td><td>${item.status === "confirmed" && meeting.status === "open" ? (item.checkedInAt ? (!active ? btn("call", "call", item.id) : "") : btn("absent", "markAbsent", item.id)) : ""}</td></tr>`).join("")}</tbody></table></div>`;
    if (!meeting.registrations.length) content += `<p class="muted">${escape(t("noRoster"))}</p>`;
    if (active) {
      content += `<div class="note">${escape(active.candidateName)} · ${escape(t("callLabel"))}</div>${meeting.mode === "remote" ? btn("join", "join", active.id, "primary") : ""}<form id="finish-form" class="decision-form"><label>${escape(t("decision"))}<select name="decision">${["shortlisted", "follow_up", "hired", "rejected", "review"].map((value) => `<option value="${value}">${escape(t(value))}</option>`).join("")}</select></label><label>${escape(t("internalNote"))}<input name="note" maxlength="2000"></label><button class="primary">${escape(t("finish"))}</button></form>`;
    }
  } else if (mine) {
    content += `<div class="note"><strong>${escape(t(mine.status))}</strong><br>${escape(t("slot"))} : ${escape(slotAt(mine))}${mine.decision ? `<br>${escape(t("decision"))} : ${escape(t(mine.decision))}` : ""}</div>`;
    if (mine.status === "waitlisted")
      content += `<p class="muted">${escape(t("waitlistCopy"))}</p>`;
    if (!ended && ["confirmed", "waitlisted"].includes(mine.status) && !active)
      content += `<div class="actions">${mine.status === "confirmed" && meeting.status === "open" && !mine.checkedInAt ? btn("check-in", "checkIn", "", "primary") : ""}${btn("withdraw", "withdraw")}</div>`;
    if (mine.checkedInAt && mine.status === "confirmed" && !active)
      content += `<div class="note">${escape(t("waiting"))}</div>`;
    if (active && meeting.mode === "remote") content += btn("join", "join", active.id, "primary");
  } else if (!ended) {
    content +=
      meeting.eligible && (meeting.access === "public" || meeting.invited)
        ? btn("register", "register", "", "primary")
        : `<div class="note">${escape(t(meeting.eligible ? "inviteRequired" : "ineligible"))}</div>`;
  }
  // Keep an in-progress decision note intact during polling.
  const form = $("#finish-form");
  const note = form?.elements.note.value;
  const decision = form?.elements.decision.value;
  const focused = document.activeElement?.name;
  $("#detail").innerHTML = content;
  if (note !== undefined && $("#finish-form") && form.dataset.registration === active?.id) {
    $("#finish-form").elements.note.value = note;
    $("#finish-form").elements.decision.value = decision;
    if (focused === "note" || focused === "decision") $("#finish-form").elements[focused].focus();
  }
  if ($("#finish-form")) $("#finish-form").dataset.registration = active?.id;
}
async function refresh() {
  if (!session || refreshing) return;
  refreshing = true;
  try {
    [meetings, notices] = await Promise.all([api(), api("/notifications")]);
    if (callState) {
      const meeting = meetings.find((item) => item.id === callState.meetingId);
      if (!meeting || meeting.activeRegistrationId !== callState.registrationId)
        await leaveCall(false);
    }
    render();
  } catch (error) {
    if (error.status === 401 && identityMode) {
      identityProfile = null;
      render();
      $("#identity-panel").hidden = false;
    }
    feedback(error.status === 401 ? error.message : t("refreshError"), true);
  } finally {
    refreshing = false;
  }
}
async function chooseAccount(id) {
  await leaveCall();
  if (session) await api("/logout", "POST").catch(() => undefined);
  selectedId = null;
  meetings = [];
  notices = [];
  if (!id) {
    session = null;
    sessionStorage.removeItem("sm-session");
    identityProfile = null;
    if (identityMode) {
      renderIdentity();
      $("#identity-panel").hidden = false;
    }
    render();
    return;
  }
  session = await api("/session", "POST", { accountId: id });
  sessionStorage.setItem("sm-session", JSON.stringify(session));
  $("#create-panel").hidden = true;
  $("#feedback").hidden = true;
  await refresh();
}
function tab(notifications) {
  $("#meetings-view").hidden = notifications;
  $("#notifications").hidden = !notifications;
  $("#create-panel").hidden = true;
  $("#meetings-tab").classList.toggle("selected", !notifications);
  $("#notices-tab").classList.toggle("selected", notifications);
}
$("#account").addEventListener("change", (event) =>
  chooseAccount(event.target.value).catch((error) => feedback(error.message, true)),
);
$("#logout").addEventListener("click", () =>
  chooseAccount("").catch((error) => feedback(error.message, true)),
);
$("#language").addEventListener("click", () => {
  language = language === "fr" ? "ar" : "fr";
  sessionStorage.setItem("sm-language", language);
  translate();
});
$("#meetings-tab").addEventListener("click", () => tab(false));
$("#notices-tab").addEventListener("click", () => tab(true));
$("#new-meeting").addEventListener("click", () => {
  tab(false);
  $("#create-panel").hidden = false;
  $("#create-panel").scrollIntoView({ behavior: "smooth" });
});
$("#close-create").addEventListener("click", () => {
  $("#create-panel").hidden = true;
});
function localInput(time) {
  const d = new Date(time);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
$("#create-form").elements.startsAt.value = localInput(Date.now() + 60000);
$("#create-form").elements.endsAt.value = localInput(Date.now() + 31 * 60000);
$("#create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = $("#publish");
  submit.disabled = true;
  try {
    const values = Object.fromEntries(new FormData(event.target));
    const meeting = await api("", "POST", {
      ...values,
      startsAt: new Date(values.startsAt).toISOString(),
      endsAt: new Date(values.endsAt).toISOString(),
      durationMinutes: Number(values.durationMinutes),
      capacity: Number(values.capacity),
      urgent: values.urgent === "on",
      skills: values.skills
        .split(",")
        .map((skill) => skill.trim())
        .filter(Boolean),
    });
    selectedId = meeting.id;
    $("#create-panel").hidden = true;
    await refresh();
    feedback(t("saved"));
  } catch (error) {
    feedback(error.message, true);
  } finally {
    submit.disabled = false;
  }
});
document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.disabled) return;
  button.disabled = true;
  try {
    const action = button.dataset.action,
      id = button.dataset.id;
    if (action === "select") {
      selectedId = id;
      render();
      $("#detail").scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    if (action === "read") await api(`/notifications/${id}/read`, "POST");
    else if (action === "join") {
      await joinCall(selectedId, id);
      return;
    } else if (action === "invite") {
      const meeting = meetings.find((item) => item.id === selectedId);
      const ids = accounts
        .filter(
          (account) =>
            account.role === "candidate" &&
            (!meeting.targetCity ||
              account.city.toLowerCase() === meeting.targetCity.toLowerCase()) &&
            meeting.skills.every((skill) =>
              account.skills.some((s) => s.toLowerCase() === skill.toLowerCase()),
            ),
        )
        .map((account) => account.id);
      if (!ids.length) throw new Error(t("ineligible"));
      await api(`/${selectedId}/invitations`, "POST", { candidateIds: ids });
    } else if (["open", "close", "cancel"].includes(action))
      await api(`/${selectedId}/status`, "POST", {
        status: { open: "open", close: "closed", cancel: "cancelled" }[action],
      });
    else if (action === "call" || action === "absent")
      await api(`/${selectedId}/registrations/${id}/${action}`, "POST");
    else await api(`/${selectedId}/${action}`, "POST");
    await refresh();
    feedback(t("saved"));
  } catch (error) {
    feedback(error.message, true);
  } finally {
    button.disabled = false;
  }
});
document.addEventListener("submit", async (event) => {
  if (event.target.id !== "finish-form") return;
  event.preventDefault();
  const meeting = meetings.find((item) => item.id === selectedId);
  const button = event.target.querySelector("button");
  button.disabled = true;
  try {
    await api(
      `/${selectedId}/registrations/${meeting.activeRegistrationId}/finish`,
      "POST",
      Object.fromEntries(new FormData(event.target)),
    );
    await leaveCall(false);
    await refresh();
    feedback(t("saved"));
  } catch (error) {
    feedback(error.message, true);
  } finally {
    button.disabled = false;
  }
});

async function joinCall(meetingId, registrationId) {
  await leaveCall();
  const meeting = meetings.find((item) => item.id === meetingId);
  const state = {
    meetingId,
    registrationId,
    pc: null,
    stream: null,
    cursor: 0,
    queue: [],
    polling: false,
    timer: null,
    clock: null,
    disposed: false,
  };
  callState = state;
  $("#call-title").textContent = meeting.title;
  $("#call-status").textContent = t("connecting");
  $("#call-dialog").showModal();
  const send = (kind, payload) =>
    api(`/${meetingId}/rooms/${registrationId}/signals`, "POST", { kind, payload });
  try {
    const config = await api("/rtc-config");
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("MEDIA_UNAVAILABLE");
    state.stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
    });
    if (state.disposed) {
      state.stream.getTracks().forEach((track) => track.stop());
      return;
    }
    $("#local-video").srcObject = state.stream;
    state.pc = new RTCPeerConnection(config);
    for (const track of state.stream.getTracks()) state.pc.addTrack(track, state.stream);
    state.pc.ontrack = (event) => {
      $("#remote-video").srcObject = event.streams[0] || new MediaStream([event.track]);
    };
    state.pc.onicecandidate = (event) => {
      if (event.candidate && !state.disposed)
        send("ice", event.candidate.toJSON()).catch(() => {
          $("#call-status").textContent = t("rtcError");
        });
    };
    state.pc.onconnectionstatechange = () => {
      if (state.disposed) return;
      const status = state.pc.connectionState;
      $("#call-status").textContent = t(
        status === "connected"
          ? "connected"
          : ["failed", "disconnected"].includes(status)
            ? "disconnected"
            : "connecting",
      );
    };
    const initial = await api(`/${meetingId}/rooms/${registrationId}/signals?after=0`);
    state.cursor = initial.cursor;
    const offer = async () => {
      if (state.pc.signalingState === "have-local-offer")
        await state.pc.setLocalDescription({ type: "rollback" });
      const description = await state.pc.createOffer({ iceRestart: true });
      await state.pc.setLocalDescription(description);
      await send("offer", { type: description.type, sdp: description.sdp });
    };
    if (session.account.role === "candidate") {
      await send("renegotiate", null);
    } else if (
      initial.signals.some((signal) => signal.kind === "renegotiate") &&
      initial.signals.at(-1)?.kind !== "leave"
    ) {
      await offer();
    }
    const poll = async () => {
      if (state.polling || state.disposed) return;
      state.polling = true;
      try {
        const response = await api(
          `/${meetingId}/rooms/${registrationId}/signals?after=${state.cursor}`,
        );
        for (const signal of response.signals) {
          if (state.disposed) return;
          if (signal.kind === "leave") {
            $("#call-status").textContent = t("peerLeft");
            continue;
          }
          if (signal.kind === "renegotiate") {
            await offer();
            continue;
          }
          if (signal.kind === "ice") {
            if (state.pc.remoteDescription) await state.pc.addIceCandidate(signal.payload);
            else state.queue.push(signal.payload);
          } else {
            if (signal.kind === "answer" && state.pc.signalingState !== "have-local-offer")
              continue;
            await state.pc.setRemoteDescription(signal.payload);
            for (const candidate of state.queue.splice(0))
              await state.pc.addIceCandidate(candidate);
            if (signal.kind === "offer") {
              const answer = await state.pc.createAnswer();
              await state.pc.setLocalDescription(answer);
              await send("answer", { type: answer.type, sdp: answer.sdp });
            }
          }
        }
        state.cursor = response.cursor;
      } catch (error) {
        if (error.status === 403) await leaveCall(false);
        else if (!state.disposed) $("#call-status").textContent = t("rtcError");
      } finally {
        state.polling = false;
      }
    };
    state.timer = setInterval(poll, 700);
    await poll();
    state.clock = setInterval(() => {
      const seconds = Math.max(
        0,
        meeting.durationMinutes * 60 -
          Math.floor((Date.now() - Date.parse(meeting.activeStartedAt)) / 1000),
      );
      $("#timer").textContent =
        `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
      if (seconds === 0) {
        void leaveCall(false);
      }
    }, 1000);
  } catch (error) {
    state.stream?.getTracks().forEach((track) => track.stop());
    state.pc?.close();
    clearInterval(state.timer);
    clearInterval(state.clock);
    $("#call-status").textContent = t(
      ["NotAllowedError", "NotFoundError", "NotReadableError"].includes(error.name) ||
        error.message === "MEDIA_UNAVAILABLE"
        ? "mediaError"
        : "rtcError",
    );
  }
}
async function leaveCall(notify = true) {
  const state = callState;
  if (!state) return;
  state.disposed = true;
  callState = null;
  clearInterval(state.timer);
  clearInterval(state.clock);
  state.stream?.getTracks().forEach((track) => track.stop());
  state.pc?.close();
  $("#local-video").srcObject = null;
  $("#remote-video").srcObject = null;
  $("#call-dialog").close();
  if (notify && session)
    await api(`/${state.meetingId}/rooms/${state.registrationId}/signals`, "POST", {
      kind: "leave",
      payload: null,
    }).catch(() => undefined);
}
$("#leave-call").addEventListener("click", () => leaveCall());
$("#call-dialog").addEventListener("cancel", (event) => {
  event.preventDefault();
  leaveCall();
});
for (const [selector, kind] of [
  ["#microphone", "audio"],
  ["#camera", "video"],
])
  $(selector).addEventListener("click", () => {
    const track = callState?.stream?.getTracks().find((item) => item.kind === kind);
    if (track) {
      track.enabled = !track.enabled;
      $(selector).classList.toggle("danger", !track.enabled);
      $(selector).setAttribute("aria-pressed", String(!track.enabled));
    }
  });
window.addEventListener("pagehide", () => {
  callState?.stream?.getTracks().forEach((track) => track.stop());
  callState?.pc?.close();
});
async function boot() {
  const probe = await fetch("/v1/auth/legal");
  identityMode = probe.ok;
  const mode = identityMode ? "real" : "demo";
  if (sessionStorage.getItem("sm-mode") !== mode) {
    session = null;
    sessionStorage.removeItem("sm-session");
  }
  sessionStorage.setItem("sm-mode", mode);
  if (identityMode) {
    legal = await probe.json();
    setupIdentity();
    translate();
    if (session) await reloadIdentity();
    await refresh();
    setInterval(refresh, 2500);
    return;
  }
  accounts = await api("/accounts");
  $("#account").innerHTML =
    `<option value="">${language === "ar" ? "اختيار حساب تجريبي" : "Choisir un compte de test"}</option>${accounts.map((account) => `<option value="${escape(account.id)}">${escape(account.name)}</option>`).join("")}`;
  translate();
  await refresh();
  setInterval(refresh, 2500);
}
boot().catch((error) => feedback(error.message, true));

let identityFingerprint = "";
const word = (frText, arText) => (language === "ar" ? arText : frText);
async function identityRequest(path, method = "GET", body) {
  const response = await fetch(`/v1/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(session ? { Authorization: `Bearer ${session.token}` } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    const messages = {
      INVALID_CREDENTIALS: word(
        "E-mail/mot de passe incorrect, compte non vérifié ou suspendu.",
        "بيانات الدخول غير صحيحة أو الحساب غير مؤكد أو موقوف.",
      ),
      INVALID_OR_EXPIRED_CODE: word(
        "Code incorrect, expiré ou déjà utilisé. Demandez un nouveau code.",
        "الرمز غير صحيح أو منتهي أو مستخدم. اطلب رمزا جديدا.",
      ),
      AUTH_RATE_LIMIT: word(
        "Trop de tentatives. Réessayez dans quinze minutes.",
        "محاولات كثيرة. أعد المحاولة بعد خمس عشرة دقيقة.",
      ),
      VALIDATION_FAILED: word(
        "Vérifiez les champs, les consentements et la longueur du mot de passe (12 caractères minimum).",
        "تحقق من الحقول والموافقة وكلمة المرور (12 حرفا على الأقل).",
      ),
      COMPANY_PROFILE_INCOMPLETE: word(
        "Complétez tous les champs de l'entreprise avant vérification.",
        "أكمل معلومات الشركة قبل التحقق.",
      ),
    };
    if (response.status === 401 && path === "auth/me") {
      session = null;
      identityProfile = null;
      sessionStorage.removeItem("sm-session");
    }
    throw new Error(
      messages[data.reason || data.code] ||
        word(
          "Action impossible. Vérifiez vos droits ou réessayez.",
          "تعذر الإجراء. تحقق من الصلاحيات أو أعد المحاولة.",
        ),
    );
  }
  return data;
}
function setupIdentity() {
  $("#account").hidden = true;
  $(".demo").textContent = word("Recette · comptes personnels", "اختبار · حسابات شخصية");
  const panel = document.createElement("section");
  panel.id = "identity-panel";
  panel.className = "identity-panel";
  $("main").insertBefore(panel, $(".tabs"));
  const button = document.createElement("button");
  button.id = "identity-tab";
  button.textContent = word("Mon compte", "حسابي");
  button.addEventListener("click", async () => {
    $("#identity-panel").hidden = !$("#identity-panel").hidden;
    if (!$("#identity-panel").hidden && session) {
      try {
        await reloadIdentity();
      } catch (error) {
        feedback(error.message, true);
      }
    }
  });
  $(".tabs").insertBefore(button, $("#new-meeting"));
  renderIdentity();
}
async function reloadIdentity() {
  identityProfile = await identityRequest("auth/me");
  const profile = identityProfile.profile || {};
  session.account = {
    ...session.account,
    name: identityProfile.name,
    city: profile.city || "",
    skills: profile.skills || [],
    urgentConsent: profile.urgentConsent || false,
    companyName: profile.companyName || "",
    companyVerified: profile.verificationStatus === "verified",
  };
  sessionStorage.setItem("sm-session", JSON.stringify(session));
  accounts =
    session.account.role === "admin" || session.account.companyVerified
      ? await api("/accounts")
      : [];
  if (session.account.role === "admin")
    identityProfile.companies = await identityRequest("profiles/companies");
  renderIdentity();
  render();
}
function renderIdentity() {
  if (!$("#identity-panel")) return;
  const fingerprint = JSON.stringify({ account: session?.account, identityProfile, language });
  $("#identity-tab").textContent = word("Mon compte", "حسابي");
  $(".demo").textContent = word("Recette · comptes personnels", "اختبار · حسابات شخصية");
  $("#new-meeting").disabled =
    session?.account.role === "recruiter" && !session.account.companyVerified;
  if (identityFingerprint === fingerprint) return;
  identityFingerprint = fingerprint;
  const field = (name, label, value = "", type = "text", attributes = "") =>
    `<label>${escape(label)}<input name="${name}" value="${escape(value)}" type="${type}" ${attributes}></label>`;
  let content = `<div class="section-heading"><h2>${escape(word("Votre compte CHOOF CV", "حسابك CHOOF CV"))}</h2><span class="badge">${escape(word("Environnement de recette", "بيئة اختبار"))}</span></div>`;
  if (!session) {
    content += `<form id="identity-auth"><div class="form-grid">${field("email", word("Adresse e-mail", "البريد الإلكتروني"), "", "email", 'required autocomplete="email"')}${field("password", word("Mot de passe", "كلمة المرور"), "", "password", 'maxlength="128" autocomplete="current-password"')}${field("name", word("Nom complet (inscription)", "الاسم الكامل (التسجيل)"), "", "text", 'maxlength="120" autocomplete="name"')}<label>${escape(word("Votre rôle", "نوع الحساب"))}<select name="role"><option value="candidate">${escape(word("Candidat", "مرشح"))}</option><option value="recruiter">${escape(word("Recruteur", "مسؤول توظيف"))}</option></select></label><label class="checkbox full"><input name="consent" type="checkbox">${escape(word("J'accepte les conditions de test, la politique de confidentialité et le traitement des données.", "أوافق على شروط الاختبار وسياسة الخصوصية ومعالجة البيانات."))}</label></div><details><summary>${escape(word("Lire les textes de test", "قراءة نصوص الاختبار"))}</summary><p class="muted">${escape(word(legal.terms, legal.termsAr))}</p><p class="muted">${escape(word(legal.privacy, legal.privacyAr))}</p></details><div class="actions"><button name="intent" value="login" class="primary">${escape(word("Se connecter", "الدخول"))}</button><button name="intent" value="signup">${escape(word("Créer mon compte", "إنشاء حساب"))}</button><button name="intent" value="resend">${escape(word("Renvoyer le code", "إعادة إرسال الرمز"))}</button><button name="intent" value="forgot">${escape(word("Mot de passe oublié", "نسيت كلمة المرور"))}</button></div></form>`;
    const challenge = JSON.parse(sessionStorage.getItem("sm-challenge") || "null");
    if (challenge)
      content += `<form id="identity-verify" class="decision-form"><label>${escape(word("Code reçu (valable dix minutes)", "الرمز المرسل (صالح لعشر دقائق)"))}<input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" required></label>${challenge.purpose === "reset" ? field("password", word("Nouveau mot de passe", "كلمة المرور الجديدة"), "", "password", 'required minlength="12" maxlength="128" autocomplete="new-password"') : ""}<button class="primary">${escape(word(challenge.purpose === "reset" ? "Changer le mot de passe" : "Vérifier mon e-mail", challenge.purpose === "reset" ? "تغيير كلمة المرور" : "تأكيد البريد الإلكتروني"))}</button></form><p class="muted">${escape(word("Les codes de recette arrivent dans Mailpit local : localhost:8025. Aucun e-mail externe n'est envoyé.", "رموز الاختبار متاحة في Mailpit المحلي: localhost:8025. لا نرسل رسائل خارجية."))}</p>`;
  } else if (session.account.role === "admin") {
    content += `<p>${escape(session.account.name)}</p><div class="table-scroll"><table class="roster"><thead><tr><th>${escape(word("Entreprise", "الشركة"))}</th><th>${escape(word("Statut", "الحالة"))}</th><th>${escape(word("Décision", "القرار"))}</th></tr></thead><tbody>${(identityProfile?.companies || []).map((company) => `<tr><td>${escape(company.name)} · ${escape(company.city)}<br>${escape(company.representative)} · ${escape(company.email)}<br>${escape(company.sector)} · ${escape(company.phone)}<br>${escape(company.description)}</td><td>${escape(t(company.verification_status))}</td><td><form class="company-review" data-company="${escape(company.owner_id)}"><label class="sr-only">${escape(word("Motif", "السبب"))}</label><input name="reason" minlength="3" maxlength="1000" required placeholder="${escape(word("Motif de la décision", "سبب القرار"))}"><button name="decision" value="verified">${escape(word("Valider", "تأكيد"))}</button><button name="decision" value="rejected" class="danger">${escape(word("Refuser", "رفض"))}</button></form></td></tr>`).join("")}</tbody></table></div>`;
  } else {
    const p = identityProfile?.profile || {},
      recruiter = session.account.role === "recruiter";
    if (recruiter)
      content += `<div class="note">${escape(word("Vérification entreprise", "التحقق من الشركة"))} : <strong>${escape(t(p.verificationStatus || "pending"))}</strong>${p.verificationReason ? `<br>${escape(p.verificationReason)}` : ""}<br>${escape(word("La validation administrateur est nécessaire avant publication. Modifier votre fiche demande une nouvelle validation.", "تحتاج الشركة إلى تأكيد الإدارة قبل النشر. تعديل المعلومات يتطلب تأكيدا جديدا."))}</div>`;
    content += `<form id="identity-profile"><div class="form-grid">${field("name", word("Nom complet", "الاسم الكامل"), session.account.name, "text", 'required minlength="2" maxlength="120"')}${field("city", t("city"), p.city || "", "text", 'required minlength="2" maxlength="80"')}${recruiter ? `${field("companyName", t("company"), p.companyName, "text", 'required minlength="2" maxlength="120"')}${field("sector", word("Secteur", "القطاع"), p.sector, "text", 'required minlength="2" maxlength="80"')}${field("representativeFunction", word("Fonction du représentant", "صفة الممثل"), p.representativeFunction, "text", 'required minlength="2" maxlength="120"')}${field("phone", word("Téléphone", "الهاتف"), p.phone, "tel", 'required minlength="8" maxlength="30"')}<label class="full">${escape(t("description"))}<textarea name="description" maxlength="2000">${escape(p.description)}</textarea></label>` : `${field("title", word("Titre professionnel", "المسمى المهني"), p.title, "text", 'maxlength="120"')}${field("skills", t("skills"), (p.skills || []).join(", "), "text", 'maxlength="1500"')}<label class="checkbox full"><input name="urgentConsent" type="checkbox" ${p.urgentConsent ? "checked" : ""}>${escape(word("Je souhaite recevoir les alertes de recrutement urgent correspondant à mon profil.", "أوافق على تنبيهات التوظيف العاجل المناسبة لملفي."))}</label>`}</div><div class="actions"><button class="primary">${escape(word("Enregistrer mon profil", "حفظ ملفي"))}</button><button type="button" id="identity-reload">${escape(word("Actualiser mon statut", "تحديث الحالة"))}</button></div></form>`;
  }
  $("#identity-panel").innerHTML = content;
}
document.addEventListener("click", async (event) => {
  if (event.target.id === "identity-reload") {
    try {
      await reloadIdentity();
    } catch (error) {
      feedback(error.message, true);
    }
  }
});
document.addEventListener("submit", async (event) => {
  const form = event.target;
  if (
    !["identity-auth", "identity-verify", "identity-profile"].includes(form.id) &&
    !form.classList.contains("company-review")
  )
    return;
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    const values = Object.fromEntries(new FormData(form));
    if (form.id === "identity-auth") {
      const intent = submit?.value || "login";
      if (intent === "login") {
        session = await identityRequest("auth/login", "POST", {
          email: values.email,
          password: values.password,
        });
        sessionStorage.setItem("sm-session", JSON.stringify(session));
        await reloadIdentity();
        await refresh();
      } else {
        if (intent === "signup" && values.consent !== "on")
          throw new Error(
            word("Votre consentement explicite est nécessaire.", "الموافقة الصريحة ضرورية."),
          );
        const result =
          intent === "signup"
            ? await identityRequest("auth/signup", "POST", {
                email: values.email,
                password: values.password,
                name: values.name,
                role: values.role,
                language,
                termsVersion: legal.version,
                privacyVersion: legal.version,
                processingConsent: true,
              })
            : await identityRequest(
                intent === "resend" ? "auth/resend" : "auth/forgot-password",
                "POST",
                { email: values.email },
              );
        sessionStorage.setItem(
          "sm-challenge",
          JSON.stringify({
            id: result.challengeId,
            purpose: intent === "forgot" ? "reset" : "verify",
          }),
        );
        identityFingerprint = "";
        renderIdentity();
        feedback(
          word(
            "Si la demande est éligible, le code arrive dans Mailpit local.",
            "إذا كان الطلب صالحا، ستجد الرمز في Mailpit المحلي.",
          ),
        );
        return;
      }
    } else if (form.id === "identity-verify") {
      const challenge = JSON.parse(sessionStorage.getItem("sm-challenge") || "null");
      if (!challenge) return;
      await identityRequest(
        challenge.purpose === "reset" ? "auth/reset-password" : "auth/verify",
        "POST",
        {
          challengeId: challenge.id,
          code: values.code,
          ...(challenge.purpose === "reset" ? { password: values.password } : {}),
        },
      );
      sessionStorage.removeItem("sm-challenge");
      identityFingerprint = "";
      renderIdentity();
      feedback(
        word(
          "Vérification enregistrée. Vous pouvez vous connecter.",
          "تم التأكيد. يمكنك الآن الدخول.",
        ),
      );
      return;
    } else if (form.id === "identity-profile") {
      const recruiter = session.account.role === "recruiter";
      await identityRequest(recruiter ? "profiles/company" : "profiles/candidate", "PUT", {
        ...values,
        language,
        ...(recruiter
          ? {}
          : {
              skills: values.skills
                .split(",")
                .map((skill) => skill.trim())
                .filter(Boolean),
              urgentConsent: values.urgentConsent === "on",
            }),
      });
      await reloadIdentity();
    } else {
      await identityRequest(`profiles/companies/${form.dataset.company}/verification`, "POST", {
        status: submit.value,
        reason: values.reason,
      });
      await reloadIdentity();
    }
    feedback(t("saved"));
  } catch (error) {
    feedback(error.message, true);
  } finally {
    if (submit) submit.disabled = false;
  }
});

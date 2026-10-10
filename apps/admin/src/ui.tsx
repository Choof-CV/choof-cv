import { useEffect, useRef, useState, type ReactNode } from "react";
import { AdminError } from "./api.ts";
import { redactText } from "../../mobile/src/services/errorReporting/redaction.ts";

export const LABELS: Record<string, string> = {
  id: "Identifiant",
  name: "Nom",
  title: "Titre",
  role: "Rôle",
  status: "État",
  email: "E-mail",
  phone: "Téléphone",
  company: "Entreprise",
  createdAt: "Création",
  verifiedAt: "Vérification",
  suspendedAt: "Suspension",
  suspensionReason: "Motif de suspension",
  verificationStatus: "Vérification entreprise",
  verificationReason: "Motif",
  decidedAt: "Décision",
  sector: "Secteur",
  city: "Ville",
  sizeRange: "Taille",
  description: "Description",
  websiteUrl: "Site",
  socialUrls: "Réseaux sociaux",
  representative: "Représentant",
  firstName: "Prénom",
  lastName: "Nom",
  jobTitle: "Fonction",
  professionalEmail: "E-mail professionnel",
  professionalPhone: "Téléphone professionnel",
  accountStatus: "État du compte",
  published: "Publiées",
  total: "Total",
  offers: "Offres",
  activity: "Activité",
  applications: "Candidatures",
  videoCvs: "CV vidéo",
  reportsFiled: "Signalements déposés",
  reportsReceived: "Signalements reçus",
  history: "Historique",
  decision: "Décision",
  reason: "Motif",
  moderatorRole: "Rôle du responsable",
  moderatorId: "Responsable",
  candidate: "Candidat",
  durationMs: "Durée (ms)",
  mimeType: "Format",
  publishedAt: "Publication",
  reviewedAt: "Examen",
  pendingReview: "À examiner",
  openReports: "Signalements ouverts",
  refusalReason: "Type de refus",
  moderationReason: "Motif de modération",
  reports: "Signalements",
  targetType: "Objet signalé",
  targetId: "Identifiant signalé",
  category: "Catégorie",
  urgency: "Urgence",
  reporter: "Auteur du signalement",
  decisionReason: "Motif de décision",
  handledAt: "Traitement",
  concerned: "Comptes concernés",
  evidence: "Preuve conservée",
  removal: "Retrait",
  removedAt: "Retrait le",
  code: "Code",
  labelFr: "Libellé français",
  labelAr: "Libellé arabe fourni",
  isActive: "Actif",
  sortOrder: "Ordre",
  synonymsFr: "Synonymes français",
  synonymsAr: "Synonymes arabes",
  kind: "Type",
  regionId: "Région",
  parentId: "Famille parente",
  latitude: "Latitude",
  longitude: "Longitude",
  updatedAt: "Mise à jour",
  consentType: "Consentement",
  documentVersion: "Version acceptée",
  documentLanguage: "Langue",
  acceptedAt: "Accepté le",
  document: "Document lié",
  version: "Version",
  bodySha256: "Empreinte du document",
  acceptedCount: "Acceptations",
  body: "Texte",
  language: "Langue",
  audience: "Public",
  startsAt: "Début",
  endsAt: "Fin",
  minDurationSeconds: "Durée minimale (s)",
  maxDurationSeconds: "Durée maximale (s)",
  maxMessagesPerMinute: "Messages par minute",
  maxUnansweredMessages: "Messages sans réponse",
  maxNewConversationsPerDay: "Conversations par jour",
  maxReportsPerDay: "Signalements par jour",
  unverifiedMaxOpenOffers: "Offres ouvertes avant vérification",
  dailyInvitationLimit: "Invitations par jour",
  minVersionIos: "Version iOS minimale",
  minVersionAndroid: "Version Android minimale",
  skills: "Compétences",
  occupation: "Métier",
  location: "Localisation",
  experience: "Expérience",
  availability: "Disponibilité",
  languagesEducation: "Langues et formation",
  createdByUserId: "Auteur",
  userRole: "Rôle",
  userId: "Compte",
  note: "Note",
  recipients: "Destinataires",
  push: "Push",
  date: "Date",
  startTime: "Heure de début",
  endTime: "Heure de fin",
  interviewMinutes: "Durée d’entretien (min)",
  places: "Capacité",
  placesLeft: "Places libres",
  mode: "Modalité",
  address: "Lieu",
  access: "Accès",
  urgent: "Urgent",
  criteria: "Critères",
  availableByEvent: "Disponible à la date de l’événement",
  minExperienceYears: "Expérience minimale (années)",
  jobOffer: "Offre liée",
  cancelReason: "Motif d’annulation",
  visioUrl: "Lien de visio privé",
  alertReach: "Portée de l’alerte",
  alert: "Alerte",
  sentAt: "Envoi",
  count: "Nombre",
  dashboard: "Suivi",
  openedAt: "Ouverture",
  closedAt: "Clôture",
  cancelledAt: "Annulation",
  confirmed: "Confirmés",
  waitlisted: "Liste d’attente",
  invited: "Invités",
  declined: "Refusés",
  cancelled: "Annulés",
  checkedIn: "Présents",
  inInterview: "En entretien",
  done: "Terminés",
  noShow: "Absents",
  decisions: "Décisions",
};
const VALUES: Record<string, string> = {
  ADMIN: "Administrateur",
  MODERATOR: "Modérateur",
  CANDIDATE: "Candidat",
  RECRUITER: "Recruteur",
  ACTIVE: "Actif",
  SUSPENDED: "Suspendu",
  PENDING_VERIFICATION: "À vérifier",
  DELETION_PENDING: "Suppression demandée",
  VERIFIED: "Vérifiée",
  UNVERIFIED: "Non vérifiée",
  PENDING: "En attente",
  REJECTED: "Refusé",
  RESTRICTED: "Restreinte",
  PUBLISHED: "Publié",
  DRAFT: "Brouillon",
  PROCESSING: "Traitement",
  REFUSED: "Refusé",
  ARCHIVED: "Archivé",
  PAUSED: "En pause",
  CLOSED: "Clôturé",
  OPEN: "Ouvert",
  IN_REVIEW: "En cours",
  RESOLVED: "Traité",
  DISMISSED: "Sans suite",
  LOW: "Faible",
  NORMAL: "Normale",
  HIGH: "Haute",
  APPROVED: "Approuvé",
  ACTION_TAKEN: "Action prise",
  NO_ACTION: "Aucune action",
  EXPORT: "Export",
  DELETION: "Suppression",
  COMPLETED: "Terminé",
  CANCELLED: "Annulé",
  ALL: "Tous",
  FAMILY: "Famille",
  OCCUPATION: "Métier",
  TERMS: "CGU",
  PRIVACY: "Confidentialité",
  DATA_PROCESSING: "Traitement des données",
  SENT: "Envoyée",
  VIEWED: "Consultée",
  SHORTLISTED: "Présélectionnée",
  INTERVIEW: "Entretien",
  HIRED: "Retenue",
  WITHDRAWN: "Retirée",
  SPAM: "Spam",
  HARASSMENT: "Harcèlement",
  INAPPROPRIATE: "Contenu inapproprié",
  FRAUD: "Fraude",
  OTHER: "Autre",
  VIDEO_CV: "CV vidéo",
  MESSAGE: "Message",
  CONVERSATION: "Conversation",
  SPEED_MEETING: "Speed Meeting",
  JOB_OFFER: "Offre",
  CAMPAIGN: "Annonce",
  COMPANY: "Entreprise",
  APPROVE: "Approbation",
  REMOVE: "Retrait",
  REINSTATE: "Réactivation",
  VERIFY: "Vérification",
  RESTRICT: "Restriction",
  REVIEW: "Prise en charge",
  RESOLVE: "Clôture",
  DISMISS: "Sans suite",
  REJECT: "Refus",
  SUSPEND: "Suspension",
  PROCESSING_FAILED: "Échec du traitement",
  MODERATION: "Modération",
  pending: "À traiter",
  all: "Tous",
  open: "Ouverts",
  closed: "Traités",
  fr: "Français",
  ar: "Arabe fourni",
  LIVE: "En cours",
  ENDED: "Terminé",
  REMOVED: "Retiré",
  IN_PERSON: "Présentiel",
  REMOTE: "À distance",
  PUBLIC: "Public",
  REGISTRATION: "Sur inscription",
  INVITATION: "Sur invitation",
};
export function label(key: string) {
  return LABELS[key] ?? VALUES[key] ?? key;
}
export function display(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Oui" : "Non";
  if (typeof value === "object") {
    if (Array.isArray(value)) return `${value.length} élément(s)`;
    const v = value as Record<string, unknown>;
    return String(
      v["name"] ??
        v["labelFr"] ??
        v["title"] ??
        (v["firstName"] ? `${v["firstName"]} ${v["lastName"] ?? ""}`.trim() : undefined) ??
        v["id"] ??
        "Détails",
    );
  }
  if (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:/.test(value) &&
    !Number.isNaN(Date.parse(value))
  )
    return new Date(value).toLocaleString("fr-FR");
  return VALUES[String(value)] ?? String(value);
}
export function failure(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "issues" in error &&
    Array.isArray(error.issues)
  ) {
    const fields = error.issues.slice(0, 10).map((issue: unknown) => {
      if (
        typeof issue !== "object" ||
        issue === null ||
        !("path" in issue) ||
        !Array.isArray(issue.path)
      )
        return "formulaire";
      return label(String(issue.path.at(-1) ?? "formulaire"));
    });
    return `Vérifiez les champs : ${[...new Set(fields)].join(", ")}.`;
  }
  return error instanceof AdminError
    ? error.message
    : "Formulaire invalide ou opération indisponible. Vérifiez les champs et réessayez.";
}
export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div className="notice error" role="alert">
      <p>{message}</p>
      {retry && (
        <button type="button" onClick={retry}>
          Réessayer
        </button>
      )}
    </div>
  );
}
export function Empty({ children = "Aucun résultat." }: { children?: ReactNode }) {
  return <div className="empty">{children}</div>;
}
export function Details({ value, evidence = false }: { value: unknown; evidence?: boolean }) {
  if (value === null || typeof value !== "object")
    return (
      <span className="preserve">
        {evidence && typeof value === "string" ? redactText(value) : display(value)}
      </span>
    );
  if (Array.isArray(value))
    return value.length ? (
      <div className="detail-list">
        {value.map((item, i) => (
          <div className="nested" key={i}>
            <Details value={item} evidence={evidence} />
          </div>
        ))}
      </div>
    ) : (
      <span>Aucun élément.</span>
    );
  return (
    <dl className="details">
      {Object.entries(value as Record<string, unknown>).map(([key, item]) => (
        <div key={key}>
          <dt>{label(key)}</dt>
          <dd>
            {/(password|passwd|secret|token|authorization|cookie|credential|storage.?key|video.?key|thumbnail.?key|visioUrl)/i.test(
              key,
            ) ? (
              "[Masqué]"
            ) : (
              <Details value={item} evidence={evidence || key === "evidence"} />
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
export interface Field {
  name: string;
  label: string;
  type?: "text" | "textarea" | "number" | "checkbox" | "select" | "datetime-local";
  required?: boolean;
  options?: readonly string[];
  min?: number;
  max?: number;
  step?: string;
  maxLength?: number;
  help?: string;
  readOnly?: boolean;
}
export type FormValues = Record<string, string | boolean>;
export function readForm(form: HTMLFormElement, fields: Field[]): FormValues {
  const data = new FormData(form);
  return Object.fromEntries(
    fields.map((f) => [
      f.name,
      f.type === "checkbox" ? data.has(f.name) : String(data.get(f.name) ?? "").trim(),
    ]),
  );
}
export function Fields({
  fields,
  initial = {},
}: {
  fields: Field[];
  initial?: Record<string, unknown>;
}) {
  return (
    <div className="form-grid">
      {fields.map((f) => (
        <label className={f.type === "textarea" ? "wide" : ""} key={f.name}>
          <span>
            {f.label}
            {f.required ? " *" : ""}
          </span>
          {f.type === "select" ? (
            <select
              name={f.name}
              required={f.required}
              defaultValue={String(initial[f.name] ?? f.options?.[0] ?? "")}
            >
              {f.options?.map((v) => (
                <option key={v} value={v}>
                  {v === "" ? "Tous" : display(v)}
                </option>
              ))}
            </select>
          ) : f.type === "textarea" ? (
            <textarea
              name={f.name}
              required={f.required}
              maxLength={f.maxLength}
              defaultValue={String(initial[f.name] ?? "")}
              rows={5}
            />
          ) : f.type === "checkbox" ? (
            <input type="checkbox" name={f.name} defaultChecked={Boolean(initial[f.name])} />
          ) : (
            <input
              name={f.name}
              type={f.type ?? "text"}
              required={f.required}
              min={f.min}
              max={f.max}
              step={f.step}
              maxLength={f.maxLength}
              readOnly={f.readOnly}
              defaultValue={String(initial[f.name] ?? "")}
            />
          )}
          {f.help && <small>{f.help}</small>}
        </label>
      ))}
    </div>
  );
}
export interface DialogAction {
  title: string;
  description: string;
  fields: Field[];
  initial?: Record<string, unknown>;
  preview?: unknown;
  execute: (values: FormValues) => Promise<void>;
}
export function ActionDialog({ action, close }: { action: DialogAction; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="action-title"
      onCancel={(e) => {
        if (busy) e.preventDefault();
        else close();
      }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const values = readForm(e.currentTarget, action.fields);
          setBusy(true);
          setError("");
          try {
            await action.execute(values);
            close();
          } catch (err) {
            setError(failure(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h2 id="action-title">{action.title}</h2>
        <p>{action.description}</p>
        {action.preview !== undefined && <Details value={action.preview} />}
        <fieldset disabled={busy}>
          <Fields fields={action.fields} initial={action.initial} />
        </fieldset>
        {error && <ErrorState message={error} />}
        <div className="actions">
          <button type="button" disabled={busy} onClick={close}>
            Annuler
          </button>
          <button className="primary" disabled={busy} type="submit">
            {busy ? "En cours…" : "Confirmer"}
          </button>
        </div>
        <small>
          Une seule demande est envoyée. En cas de délai dépassé, vérifiez l’état avant de
          réessayer.
        </small>
      </form>
    </dialog>
  );
}
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

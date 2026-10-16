import { useEffect, useState } from "react";
import { AdminError, itemSchema, listSchema, queryPath } from "./api.ts";
import {
  approveProposalSchema,
  optionalReasonSchema,
  reasonInputSchema,
  resolveInputSchema,
  userConsentSchema,
  type Page,
} from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { allowedActions, type Resource } from "./resources.ts";
import {
  ActionDialog,
  Details,
  display,
  Empty,
  ErrorState,
  failure,
  Fields,
  label,
  readForm,
  Section,
  type DialogAction,
  type Field,
} from "./ui.tsx";

type Row = Record<string, unknown>;
const actionLabels: Record<string, string> = {
  suspend: "Suspendre",
  reactivate: "Réactiver",
  verify: "Vérifier",
  reject: "Refuser",
  restrict: "Restreindre",
  approve: "Approuver",
  refuse: "Refuser et retirer du fil",
  "public-listing/remove": "Retirer du fil public",
  "public-listing/restore": "Lever le retrait du fil public",
  review: "Prendre en charge",
  resolve: "Clore avec décision",
  dismiss: "Classer sans suite",
  remove: "Retirer l’offre",
  cancel: "Annuler la demande de suppression",
  erase: "Effacer définitivement / reprendre l’effacement",
};

/** Média privé lu avec la session (vidéo ou image), jamais par une URL publique. */
export function PrivateMedia({
  path,
  kind,
  label,
}: {
  path: string;
  kind: "video" | "image";
  label: string;
}) {
  const { api, session } = useAdmin();
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setUrl("");
    setError("");
    void api
      .media(path, session.token, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setError(failure(err));
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [api, session.token, path]);
  if (error) return <ErrorState message={error} />;
  if (!url) return <p role="status">Chargement du média privé…</p>;
  return kind === "video" ? (
    <video
      className="moderation-video"
      src={url}
      controls
      preload="metadata"
      playsInline
      aria-label={label}
    />
  ) : (
    <img className="moderation-video" src={url} alt={label} />
  );
}

export function PrivateVideo({ id }: { id: string }) {
  return (
    <PrivateMedia
      path={`/v1/admin/video-cvs/${encodeURIComponent(id)}/video`}
      kind="video"
      label="CV vidéo à modérer"
    />
  );
}

/** Médias d'une annonce à modérer (§7.5, §10) : vidéo traitée et image, quand l'annonce en a. */
export function CampaignMedia({ campaign }: { campaign: Row }) {
  const id = encodeURIComponent(String(campaign["id"]));
  const media = campaign["media"] as
    { image: unknown; video: { status: string } | null } | undefined;
  if (!media || (media.image === null && media.video === null))
    return <p className="muted">Annonce sans image ni vidéo.</p>;
  return (
    <>
      {media.video?.status === "READY" && (
        <PrivateMedia
          path={`/v1/admin/campaigns/${id}/media/video`}
          kind="video"
          label="Vidéo de l’annonce à modérer"
        />
      )}
      {media.video && media.video.status !== "READY" && (
        <p className="muted">Vidéo de l’annonce : {media.video.status}</p>
      )}
      {media.image !== null && (
        <PrivateMedia
          path={`/v1/admin/campaigns/${id}/media/image`}
          kind="image"
          label="Image de l’annonce à modérer"
        />
      )}
    </>
  );
}
function Consents({ id }: { id: string }) {
  const { api, session } = useAdmin();
  const [data, setData] = useState<unknown>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    void api
      .get(
        `/v1/admin/content/consents/${encodeURIComponent(id)}`,
        listSchema(userConsentSchema),
        session.token,
      )
      .then((r) => {
        if (active) setData(r.items);
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, id]);
  return (
    <Section title="Consentements">
      {error ? (
        <ErrorState message={error} />
      ) : data ? (
        <Details value={data} />
      ) : (
        <p role="status">Chargement…</p>
      )}
    </Section>
  );
}
export function ResourceScreen({
  resource,
  initialCompany = "",
}: {
  resource: Resource;
  initialCompany?: string;
}) {
  const { api, session } = useAdmin();
  const [query, setQuery] = useState<Record<string, string | undefined>>(
    initialCompany ? { companyId: initialCompany } : {},
  );
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const [page, setPage] = useState<Page<unknown>>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<Row>();
  const [detail, setDetail] = useState<Row>();
  const [detailError, setDetailError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogAction>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    setBusy(true);
    setError("");
    setPage(undefined);
    void api
      .get(
        queryPath(resource.path, { ...query, cursor, limit: "30" }),
        listSchema(resource.schema),
        session.token,
      )
      .then((r) => {
        if (active) setPage(r);
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [api, session.token, resource, query, cursor, revision]);
  useEffect(() => {
    let active = true;
    setDetail(undefined);
    setDetailError("");
    if (!selected) return;
    if (!resource.detail) {
      setDetail(selected);
      return;
    }
    void api
      .get(
        `${resource.path}/${encodeURIComponent(String(selected["id"]))}`,
        itemSchema(resource.envelope ?? "item", resource.detail),
        session.token,
      )
      .then((r) => {
        if (active) setDetail(r as Row);
      })
      .catch((e: unknown) => {
        if (active) setDetailError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, resource, selected, revision]);
  function openAction(action: string, row: Row) {
    if (action === "erase") {
      const id = String(row["id"]);
      setDialog({
        title: actionLabels["erase"] ?? "Effacement définitif",
        description:
          "Opération irréversible. Efface les données applicatives et les médias ; les preuves nécessitant une revue bloquent l’opération. Recopiez l’identifiant de demande pour confirmer. Les copies de sauvegarde nécessitent leur procédure distincte.",
        fields: [
          { name: "confirmRequestId", label: "Identifiant de demande", required: true, help: id },
        ],
        execute: async (values) => {
          const confirmRequestId = String(values["confirmRequestId"] ?? "");
          if (confirmRequestId !== id)
            throw new AdminError("L’identifiant de confirmation ne correspond pas.");
          const result = await api.post(
            `${resource.path}/${encodeURIComponent(id)}/erase`,
            {
              parse(value: unknown) {
                const row = value as { completed?: unknown; pendingMedia?: unknown };
                if (
                  !row ||
                  typeof row.completed !== "boolean" ||
                  typeof row.pendingMedia !== "number" ||
                  !Number.isInteger(row.pendingMedia) ||
                  row.pendingMedia < 0 ||
                  row.completed !== (row.pendingMedia === 0)
                )
                  throw new Error("Réponse invalide");
                return { completed: row.completed, pendingMedia: row.pendingMedia };
              },
            },
            session.token,
            { confirmRequestId },
          );
          setSelected(undefined);
          setDetail(undefined);
          setRevision((v) => v + 1);
          setNotice(
            result.completed
              ? "Données applicatives et médias effacés."
              : `Effacement des médias en attente (${result.pendingMedia}). Reprenez l’opération pour réessayer.`,
          );
        },
      });
      return;
    }
    const required = !["verify", "approve", "reactivate", "public-listing/restore"].includes(
      action,
    );
    const fields: Field[] =
      action === "review"
        ? []
        : [{ name: "reason", label: "Motif", type: "textarea", required, maxLength: 1000 }];
    if (action === "resolve")
      fields.unshift({
        name: "decision",
        label: "Décision",
        type: "select",
        options: ["ACTION_TAKEN", "NO_ACTION"],
        required: true,
      });
    if (resource.id === "skill-proposals" && action === "approve")
      fields.splice(
        0,
        fields.length,
        {
          name: "skillId",
          label: "Identifiant d’une compétence existante",
          help: "Rattachez une compétence approuvée, OU fournissez les trois champs de création ci-dessous.",
        },
        { name: "code", label: "Code de la nouvelle compétence" },
        { name: "labelFr", label: "Libellé français approuvé" },
        {
          name: "labelAr",
          label: "Libellé arabe approuvé",
          help: "Aucune traduction automatique ou inventée.",
        },
      );
    const title = actionLabels[action] ?? action;
    setDialog({
      title,
      description: `${title} : ${display(row["name"] ?? row["title"] ?? row["label"] ?? row["id"])}. Confirmez cette opération ; les règles et le journal existants s’appliquent.`,
      fields,
      execute: async (values) => {
        const input =
          action === "review"
            ? undefined
            : resource.id === "skill-proposals" && action === "approve"
              ? approveProposalSchema.parse(
                  values["skillId"]
                    ? { skillId: values["skillId"] }
                    : {
                        skill: {
                          code: values["code"],
                          labelFr: values["labelFr"],
                          labelAr: values["labelAr"],
                        },
                      },
                )
              : action === "resolve"
                ? resolveInputSchema.parse(values)
                : required
                  ? reasonInputSchema.parse({ reason: values["reason"] })
                  : optionalReasonSchema.parse({ reason: values["reason"] || null });
        await api.post(
          `${resource.path}/${encodeURIComponent(String(row["id"]))}/${action}`,
          itemSchema(resource.envelope ?? "item", resource.detail ?? resource.schema),
          session.token,
          input,
        );
        // Clear list-snapshot details too (proposal/data-request endpoints have no detail GET).
        setSelected(undefined);
        setDetail(undefined);
        setRevision((v) => v + 1);
        setNotice("Opération enregistrée.");
      },
    });
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Administration</p>
          <h1>{resource.title}</h1>
        </div>
        <button onClick={() => setRevision((v) => v + 1)}>Actualiser</button>
      </header>
      {notice && (
        <p role="status" className="notice success">
          {notice}
        </p>
      )}
      <form
        className="panel filters"
        onSubmit={(e) => {
          e.preventDefault();
          const values = readForm(e.currentTarget, resource.filters);
          setQuery(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, String(v)])));
          setCursors([undefined]);
          setSelected(undefined);
        }}
      >
        <Fields
          fields={resource.filters}
          initial={initialCompany ? { companyId: initialCompany } : {}}
        />
        <button className="primary" type="submit">
          Filtrer
        </button>
      </form>
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {busy && <p role="status">Chargement…</p>}
      {page && (
        <div className={selected ? "split" : ""}>
          <section className="panel list-panel" aria-label={resource.title}>
            {page.items.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {resource.columns.map((c) => (
                        <th key={c} scope="col">
                          {label(c)}
                        </th>
                      ))}
                      <th scope="col">Dossier</th>
                    </tr>
                  </thead>
                  <tbody>
                    {page.items.map((item) => {
                      const row = item as Row;
                      return (
                        <tr key={String(row["id"])}>
                          {resource.columns.map((c) => (
                            <td key={c}>{display(row[c])}</td>
                          ))}
                          <td>
                            <button
                              onClick={() => setSelected(row)}
                              aria-label={`Inspecter ${display(row["name"] ?? row["title"] ?? row["id"])}`}
                            >
                              Inspecter
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty />
            )}
            <div className="pagination">
              <button
                disabled={cursors.length === 1}
                onClick={() => {
                  setCursors((v) => v.slice(0, -1));
                  setSelected(undefined);
                }}
              >
                Précédent
              </button>
              <span>Page {cursors.length}</span>
              <button
                disabled={!page.nextCursor}
                onClick={() => {
                  setCursors((v) => [...v, page.nextCursor ?? undefined]);
                  setSelected(undefined);
                }}
              >
                Suivant
              </button>
            </div>
          </section>
          {selected && (
            <aside className="panel dossier" aria-label="Dossier sélectionné">
              <div className="actions">
                <h2>Dossier</h2>
                <button onClick={() => setSelected(undefined)}>Fermer</button>
              </div>
              {detailError && (
                <ErrorState message={detailError} retry={() => setRevision((v) => v + 1)} />
              )}
              {!detail && !detailError && <p role="status">Chargement du dossier…</p>}
              {detail && (
                <>
                  {resource.id === "video-cvs" && <PrivateVideo id={String(detail["id"])} />}
                  {resource.id === "campaigns" && <CampaignMedia campaign={detail} />}
                  {resource.id === "video-cvs" && <SubtitlesText value={detail["subtitles"]} />}
                  <Details value={detail} />
                  <div className="actions">
                    {allowedActions(resource.id, detail, session.user.id).map((a) => (
                      <button
                        key={a}
                        className={
                          [
                            "suspend",
                            "reject",
                            "restrict",
                            "refuse",
                            "remove",
                            "public-listing/remove",
                          ].includes(a)
                            ? "danger"
                            : ""
                        }
                        onClick={() => openAction(a, detail)}
                      >
                        {actionLabels[a]}
                      </button>
                    ))}
                  </div>
                  {resource.id === "users" && (
                    <>
                      <p className="muted">
                        La vérification est consultable. L’API ne permet pas de vérifier
                        manuellement un compte.
                      </p>
                      <Consents id={String(detail["id"])} />
                    </>
                  )}
                  {resource.id === "companies" && (
                    <>
                      <p className="muted">
                        Une restriction suspend la publication et les actions sortantes selon les
                        règles existantes. Le plafond avant vérification est visible dans
                        Paramètres.
                      </p>
                      <a
                        className="button"
                        href={`#/jobs?companyId=${encodeURIComponent(String(detail["id"]))}`}
                      >
                        Offres de cette entreprise
                      </a>
                    </>
                  )}
                  {resource.id === "reports" && (
                    <p className="muted">
                      Le statut et la décision sont conservés ; la clôture notifie l’auteur dans
                      l’application. Aucun accusé de réception push/e-mail n’est exposé. Les secrets
                      de la preuve sont masqués à l’affichage.
                    </p>
                  )}
                  {resource.id === "data-requests" && (
                    <p className="muted">
                      L’effacement définitif n’est pas disponible. Annuler une demande réactive le
                      compte selon la règle existante.
                    </p>
                  )}
                  {resource.id === "reports" && detail["targetType"] === "SPEED_MEETING" && (
                    <a
                      className="button"
                      href={`#/speed-meeting-moderation?id=${encodeURIComponent(String(detail["targetId"]))}`}
                    >
                      Inspecter l’événement signalé
                    </a>
                  )}
                  {resource.id === "reports" && reportedCompanyLink(detail) && (
                    <a className="button" href={reportedCompanyLink(detail)}>
                      {detail["targetType"] === "COMPANY"
                        ? "Voir l’entreprise signalée"
                        : detail["targetType"] === "CAMPAIGN"
                          ? "Voir les annonces de l’entreprise"
                          : "Voir les offres de l’entreprise"}
                    </a>
                  )}
                </>
              )}
            </aside>
          )}
        </div>
      )}
      {dialog && <ActionDialog action={dialog} close={() => setDialog(undefined)} />}
    </>
  );
}

/** Offre, annonce ou entreprise signalée : liste de l'entreprise concernée, où se trouvent retrait et restriction. */
function reportedCompanyLink(detail: Row): string | undefined {
  const concerned = detail["concerned"] as { companyId?: unknown } | undefined;
  const companyId = typeof concerned?.companyId === "string" ? concerned.companyId : undefined;
  if (companyId === undefined) return undefined;
  const id = encodeURIComponent(companyId);
  switch (detail["targetType"]) {
    case "JOB_OFFER":
      return `#/jobs?companyId=${id}`;
    case "CAMPAIGN":
      return `#/campaigns?companyId=${id}`;
    case "COMPANY": {
      const evidence = detail["evidence"] as { company?: { name?: unknown } } | undefined;
      const name = evidence?.company?.name;
      return typeof name === "string" ? `#/companies?q=${encodeURIComponent(name)}` : undefined;
    }
    default:
      return undefined;
  }
}

/** Sous-titres saisis par le candidat (§6.3), lisibles pour la modération : temps et texte de chaque phrase. */
function SubtitlesText({ value }: { value: unknown }) {
  const subtitles = value as
    | { language: string; cues: { startMs: number; endMs: number; text: string }[] }
    | null
    | undefined;
  if (subtitles === null || subtitles === undefined) return null;
  const time = (ms: number) =>
    `${String(Math.floor(ms / 60_000))}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, "0")}`;
  return (
    <section aria-label="Sous-titres">
      <h3>Sous-titres ({subtitles.language === "ar" ? "arabe" : "français"})</h3>
      <ol dir={subtitles.language === "ar" ? "rtl" : "ltr"} lang={subtitles.language}>
        {subtitles.cues.map((cue) => (
          <li key={`${String(cue.startMs)}-${String(cue.endMs)}`}>
            <span className="muted">
              {time(cue.startMs)}–{time(cue.endMs)}
            </span>{" "}
            <span style={{ whiteSpace: "pre-line" }}>{cue.text}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

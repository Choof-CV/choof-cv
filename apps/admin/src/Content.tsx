import { useEffect, useState } from "react";
import { itemSchema, listSchema, queryPath } from "./api.ts";
import {
  CONTENT_KINDS,
  contentPageSchema,
  contentPageInputSchema,
  contentVersionSchema,
  contentVersionDetailSchema,
  bannerSchema,
  bannerInputSchema,
  announcementInputSchema,
  type BannerView,
  type ContentPageView,
  type ContentKind,
  type ContentVersionView,
  type Schema,
} from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import {
  ActionDialog,
  Details,
  display,
  Empty,
  ErrorState,
  failure,
  Section,
  type DialogAction,
  type Field,
} from "./ui.tsx";

const recipientsSchema: Schema<{ recipients: number }> = {
  parse(value) {
    const v = value as { recipients: number };
    if (!Number.isInteger(v.recipients) || v.recipients < 0) throw new Error("invalid recipients");
    return v;
  },
};
export function localDate(value: string) {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export function Content() {
  const { api, session } = useAdmin();
  const [pages, setPages] = useState<ContentPageView[]>();
  const [banners, setBanners] = useState<BannerView[]>();
  const [versions, setVersions] = useState<ContentVersionView[]>();
  const [version, setVersion] = useState<unknown>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogAction>();
  const [language, setLanguage] = useState<"fr" | "ar">("fr");
  useEffect(() => {
    let active = true;
    setError("");
    setPages(undefined);
    setVersion(undefined);
    void Promise.all([
      api.get("/v1/admin/content/pages", listSchema(contentPageSchema), session.token),
      api.get("/v1/admin/content/banners", listSchema(bannerSchema), session.token),
      api.get(
        queryPath("/v1/admin/content/versions", { language }),
        listSchema(contentVersionSchema),
        session.token,
      ),
    ])
      .then(([p, b, v]) => {
        if (active) {
          setPages(p.items);
          setBanners(b.items);
          setVersions(v.items);
        }
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, revision, language]);
  function editPage(kind: ContentKind) {
    const existing = pages?.find((p) => p.kind === kind && p.language === language);
    const capturedLanguage = language;
    setDialog({
      title: `${display(kind)} · ${capturedLanguage}`,
      description:
        "Enregistrer crée une nouvelle version. Publiez seulement un contenu approuvé ; cette console ne valide pas les textes juridiques.",
      fields: [
        { name: "title", label: "Titre", required: true, maxLength: 160 },
        {
          name: "body",
          label: "Texte approuvé",
          type: "textarea",
          required: true,
          maxLength: 100_000,
        },
        { name: "published", label: "Publier", type: "checkbox" },
      ],
      initial: existing ?? { published: false },
      execute: async (values) => {
        await api.put(
          `/v1/admin/content/pages/${kind}/${capturedLanguage}`,
          itemSchema("page", contentPageSchema),
          session.token,
          contentPageInputSchema.parse(values),
        );
        setRevision((v) => v + 1);
        setNotice("Page enregistrée.");
      },
    });
  }
  function editBanner(existing?: BannerView) {
    const fields: Field[] = [
      {
        name: "audience",
        label: "Public",
        type: "select",
        options: ["ALL", "CANDIDATE", "RECRUITER"],
        required: true,
      },
      { name: "language", label: "Langue", type: "select", options: ["fr", "ar"], required: true },
      { name: "title", label: "Titre", required: true, maxLength: 120 },
      { name: "body", label: "Texte (facultatif)", type: "textarea", maxLength: 500 },
      {
        name: "startsAt",
        label: "Début (heure locale du navigateur)",
        type: "datetime-local",
        required: true,
      },
      {
        name: "endsAt",
        label: "Fin (heure locale du navigateur)",
        type: "datetime-local",
        required: true,
      },
      { name: "isActive", label: "Activer", type: "checkbox" },
    ];
    setDialog({
      title: existing ? "Modifier la bannière" : "Créer une bannière",
      description:
        "Confirmez le public et la période de diffusion. Aucun texte arabe n’est généré.",
      fields,
      initial: existing
        ? {
            ...existing,
            startsAt: localDate(existing.startsAt),
            endsAt: localDate(existing.endsAt),
          }
        : { language, isActive: false },
      execute: async (values) => {
        const payload = bannerInputSchema.parse({
          ...values,
          body: values["body"] || null,
          startsAt: new Date(String(values["startsAt"])).toISOString(),
          endsAt: new Date(String(values["endsAt"])).toISOString(),
        });
        if (existing)
          await api.put(
            `/v1/admin/content/banners/${encodeURIComponent(existing.id)}`,
            itemSchema("banner", bannerSchema),
            session.token,
            payload,
          );
        else
          await api.post(
            "/v1/admin/content/banners",
            itemSchema("banner", bannerSchema),
            session.token,
            payload,
          );
        setRevision((v) => v + 1);
        setNotice("Bannière enregistrée.");
      },
    });
  }
  function announce() {
    setDialog({
      title: "Envoyer une communication",
      description:
        "Cet envoi informe les comptes actifs du public choisi et est journalisé. Le push réel reste dépendant du fournisseur ; l’API ne prouve pas sa réception.",
      fields: [
        {
          name: "audience",
          label: "Public",
          type: "select",
          options: ["ALL", "CANDIDATE", "RECRUITER"],
          required: true,
        },
        { name: "title", label: "Titre", required: true, maxLength: 120 },
        { name: "body", label: "Message", type: "textarea", required: true, maxLength: 1000 },
        { name: "push", label: "Demander également un push", type: "checkbox" },
      ],
      initial: { push: false },
      execute: async (values) => {
        const result = await api.post(
          "/v1/admin/content/announcements",
          recipientsSchema,
          session.token,
          announcementInputSchema.parse(values),
        );
        setNotice(`Communication enregistrée pour ${result.recipients} compte(s).`);
      },
    });
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Plateforme</p>
          <h1>Contenus</h1>
        </div>
        <button onClick={announce}>Envoyer une communication</button>
      </header>
      <p className="notice">
        Les textes légaux nécessitent une approbation externe. Un contenu absent reste absent ;
        aucun texte de remplacement n’est publié.
      </p>
      <label className="language">
        Langue du contenu
        <select value={language} onChange={(e) => setLanguage(e.target.value as "fr" | "ar")}>
          <option value="fr">Français</option>
          <option value="ar">Arabe fourni par l’équipe</option>
        </select>
      </label>
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {!pages && !error && <p role="status">Chargement…</p>}
      {pages && (
        <Section title="FAQ, règles, aide et pages légales">
          <div className="content-grid">
            {CONTENT_KINDS.map((kind) => {
              const p = pages.find((v) => v.kind === kind && v.language === language);
              return (
                <article className="content-card" key={kind}>
                  <h3>{display(kind)}</h3>
                  <p>
                    {p
                      ? `${p.published ? "Publié" : "Brouillon"} · version ${p.version}`
                      : "Contenu approuvé non fourni"}
                  </p>
                  {p && <p>{p.title}</p>}
                  <button onClick={() => editPage(kind)}>
                    {p ? "Modifier" : "Saisir un contenu approuvé"}
                  </button>
                </article>
              );
            })}
          </div>
        </Section>
      )}
      {banners && (
        <Section title="Bannières">
          <button onClick={() => editBanner()}>Créer une bannière</button>
          {banners.filter((b) => b.language === language).length ? (
            banners
              .filter((b) => b.language === language)
              .map((b) => (
                <article className="nested" key={b.id}>
                  <Details value={b} />
                  <button onClick={() => editBanner(b)}>Modifier {b.title}</button>
                </article>
              ))
          ) : (
            <Empty>Aucune bannière dans cette langue.</Empty>
          )}
        </Section>
      )}
      {versions && (
        <Section title="Versions publiées et preuve documentaire">
          {versions.length ? (
            versions.map((v) => (
              <article className="nested" key={v.id}>
                <p>
                  {display(v.kind)} · {v.language} · version {v.version} · {v.acceptedCount}{" "}
                  acceptation(s)
                </p>
                <button
                  onClick={() => {
                    setVersion(undefined);
                    void api
                      .get(
                        `/v1/admin/content/versions/${encodeURIComponent(v.id)}`,
                        itemSchema("version", contentVersionDetailSchema),
                        session.token,
                      )
                      .then(setVersion)
                      .catch((e: unknown) => setError(failure(e)));
                  }}
                >
                  Lire la version {v.version}
                </button>
              </article>
            ))
          ) : (
            <Empty>Aucune version publiée.</Empty>
          )}
          {version !== undefined && <Details value={version} />}
        </Section>
      )}
      {dialog && <ActionDialog action={dialog} close={() => setDialog(undefined)} />}
    </>
  );
}

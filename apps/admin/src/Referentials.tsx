import { useEffect, useState } from "react";
import { itemSchema, listSchema, queryPath } from "./api.ts";
import {
  adminReferentialSchema,
  referentialCreateSchema,
  referentialUpdateSchema,
  REFERENTIAL_TYPES,
  type AdminReferentialView,
  type ReferentialType,
} from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { ReferentialImportPanel } from "./ReferentialImportPanel.tsx";
import {
  ActionDialog,
  display,
  Empty,
  ErrorState,
  failure,
  type DialogAction,
  type Field,
  type FormValues,
} from "./ui.tsx";

const NAMES: Record<ReferentialType, string> = {
  regions: "Régions",
  cities: "Villes",
  sectors: "Secteurs",
  occupations: "Métiers",
  skills: "Compétences",
  "contract-types": "Contrats",
  languages: "Langues",
  "education-levels": "Niveaux de formation",
  "responsibility-levels": "Niveaux de responsabilité",
  "education-domains": "Domaines de formation",
};
export function referentialPayload(type: ReferentialType, values: FormValues, create: boolean) {
  const payload: Record<string, unknown> = {
    labelFr: values["labelFr"],
    labelAr: values["labelAr"],
    isActive: values["isActive"],
    sortOrder: Number(values["sortOrder"]),
  };
  if (create) payload["code"] = values["code"];
  if (type === "cities") {
    payload["regionId"] = values["regionId"];
    payload["latitude"] = Number(values["latitude"]);
    payload["longitude"] = Number(values["longitude"]);
  }
  if (type === "occupations") payload["parentId"] = values["parentId"] || null;
  if (type === "skills") payload["status"] = values["status"];
  if (type === "skills" || type === "occupations")
    for (const key of ["synonymsFr", "synonymsAr"])
      payload[key] = String(values[key] ?? "")
        .split("\n")
        .map((v) => v.trim())
        .filter(Boolean);
  return create ? referentialCreateSchema.parse(payload) : referentialUpdateSchema.parse(payload);
}
export function Referentials() {
  const { api, session } = useAdmin();
  const [type, setType] = useState<ReferentialType>("occupations");
  const [query, setQuery] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [items, setItems] = useState<AdminReferentialView[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogAction>();
  const [notice, setNotice] = useState("");
  const [importing, setImporting] = useState(false);
  useEffect(() => {
    let active = true;
    setItems(undefined);
    setError("");
    void api
      .get(
        queryPath(`/v1/admin/referentials/${type}`, {
          q: query,
          active: activeFilter,
          limit: "500",
        }),
        listSchema(adminReferentialSchema),
        session.token,
      )
      .then((r) => {
        if (active) setItems(r.items);
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, type, query, activeFilter, revision]);
  function edit(item?: AdminReferentialView) {
    const fields: Field[] = [
      ...(!item ? [{ name: "code", label: "Code stable", required: true, maxLength: 64 }] : []),
      { name: "labelFr", label: "Libellé français", required: true, maxLength: 200 },
      {
        name: "labelAr",
        label: "Libellé arabe approuvé",
        required: true,
        maxLength: 200,
        help: "À fournir par l’équipe ; aucune traduction inventée.",
      },
      { name: "sortOrder", label: "Ordre", type: "number", required: true, min: 0, max: 100_000 },
      { name: "isActive", label: "Actif", type: "checkbox" },
    ];
    if (type === "cities")
      fields.push(
        { name: "regionId", label: "Identifiant de la région", required: true },
        {
          name: "latitude",
          label: "Latitude",
          type: "number",
          required: true,
          min: -90,
          max: 90,
          step: "any",
        },
        {
          name: "longitude",
          label: "Longitude",
          type: "number",
          required: true,
          min: -180,
          max: 180,
          step: "any",
        },
      );
    if (type === "occupations")
      fields.push({
        name: "parentId",
        label: "Identifiant de la famille parente",
        help: "Vide pour une famille. Pour un métier, indiquez une famille existante.",
      });
    if (type === "skills")
      fields.push({
        name: "status",
        label: "État",
        type: "select",
        options: ["PENDING", "APPROVED", "REJECTED"],
        required: true,
      });
    if (type === "occupations" || type === "skills")
      fields.push(
        { name: "synonymsFr", label: "Synonymes français (un par ligne)", type: "textarea" },
        {
          name: "synonymsAr",
          label: "Synonymes arabes approuvés (un par ligne)",
          type: "textarea",
        },
      );
    const capturedType = type;
    setDialog({
      title: item ? `Modifier ${item.code}` : `Ajouter · ${NAMES[type]}`,
      description:
        "Confirmez les valeurs. Désactiver une référence ne supprime pas les données existantes. Utilisez uniquement des libellés approuvés.",
      fields,
      initial: item
        ? {
            ...item,
            synonymsFr: item.synonymsFr?.join("\n"),
            synonymsAr: item.synonymsAr?.join("\n"),
          }
        : { sortOrder: 0, isActive: true, status: "PENDING" },
      execute: async (values) => {
        const input = referentialPayload(capturedType, values, !item);
        const path = `/v1/admin/referentials/${capturedType}${item ? `/${encodeURIComponent(item.id)}` : ""}`;
        if (item)
          await api.put(path, itemSchema("item", adminReferentialSchema), session.token, input);
        else await api.post(path, itemSchema("item", adminReferentialSchema), session.token, input);
        setRevision((v) => v + 1);
        setNotice("Référence enregistrée.");
      },
    });
  }
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Données de référence</p>
          <h1>Référentiels</h1>
        </div>
        <div className="actions">
          <button onClick={() => setImporting((v) => !v)} aria-expanded={importing}>
            Importer un fichier
          </button>
          <button className="primary" onClick={() => edit()}>
            Ajouter une référence
          </button>
        </div>
      </header>
      {importing && (
        <ReferentialImportPanel
          key={type}
          type={type}
          name={NAMES[type]}
          imported={() => {
            setRevision((v) => v + 1);
            setNotice("Import enregistré.");
          }}
        />
      )}
      <form
        className="panel filters"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          setType(String(data.get("type")) as ReferentialType);
          setQuery(String(data.get("q") ?? "").trim());
          setActiveFilter(String(data.get("active") ?? ""));
        }}
      >
        <label>
          Référentiel
          <select name="type" defaultValue={type}>
            {REFERENTIAL_TYPES.map((t) => (
              <option key={t} value={t}>
                {NAMES[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Recherche
          <input name="q" maxLength={64} />
        </label>
        <label>
          État
          <select name="active">
            <option value="">Tous</option>
            <option value="true">Actifs</option>
            <option value="false">Inactifs</option>
          </select>
        </label>
        <button type="submit">Afficher</button>
      </form>
      <p className="muted">
        L’API retourne au plus 500 valeurs, sans pagination. Affinez la recherche si la limite est
        atteinte.
      </p>
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {!items && !error && <p role="status">Chargement…</p>}
      {items && (
        <section className="panel">
          {items.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Identifiant de référence</th>
                    <th scope="col">Français</th>
                    <th scope="col">Arabe fourni</th>
                    <th scope="col">État</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td>{item.code}</td>
                      <td>
                        <code>{item.id}</code>
                      </td>
                      <td>{item.labelFr}</td>
                      <td dir="auto">{item.labelAr}</td>
                      <td>
                        {display(item.isActive)}
                        {item.status ? ` · ${display(item.status)}` : ""}
                      </td>
                      <td>
                        <button onClick={() => edit(item)}>Modifier {item.code}</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>
              Aucune référence. Les jeux de données doivent être approuvés avant leur saisie.
            </Empty>
          )}
        </section>
      )}
      {dialog && <ActionDialog action={dialog} close={() => setDialog(undefined)} />}
    </>
  );
}

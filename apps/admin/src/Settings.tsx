import { useEffect, useState } from "react";
import { itemSchema, type AdminApi } from "./api.ts";
import {
  settingsInputSchema,
  settingsSchema,
  weightsInputSchema,
  weightsSchema,
  type SettingsView,
  type Schema,
} from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import {
  ActionDialog,
  Details,
  ErrorState,
  failure,
  Fields,
  label,
  readForm,
  Section,
  type DialogAction,
  type Field,
  type FormValues,
} from "./ui.tsx";

type Weights = ReturnType<typeof weightsSchema.parse>;
const weightsEnvelope: Schema<{ current: Weights; history: Weights[] }> = {
  parse(value) {
    const v = value as { current: unknown; history: unknown[] };
    return {
      current: weightsSchema.parse(v.current),
      history: v.history.map((w) => weightsSchema.parse(w)),
    };
  },
};
export function settingPayload(values: FormValues): SettingsView {
  const numeric = (k: string) => (values[k] === "" ? null : Number(values[k]));
  return settingsInputSchema.parse({
    videoCv: {
      minDurationSeconds: Number(values["videoCv.minDurationSeconds"]),
      maxDurationSeconds: Number(values["videoCv.maxDurationSeconds"]),
    },
    messaging: Object.fromEntries(
      [
        "maxMessagesPerMinute",
        "maxUnansweredMessages",
        "maxNewConversationsPerDay",
        "maxReportsPerDay",
      ].map((k) => [k, numeric(`messaging.${k}`)]),
    ),
    recruiter: Object.fromEntries(
      ["unverifiedMaxOpenOffers", "dailyInvitationLimit"].map((k) => [
        k,
        numeric(`recruiter.${k}`),
      ]),
    ),
    app: {
      minVersionIos: values["app.minVersionIos"] || null,
      minVersionAndroid: values["app.minVersionAndroid"] || null,
    },
  });
}
async function fetchWeights(api: AdminApi, token: string) {
  return api.get("/v1/admin/matching/weights", weightsEnvelope, token);
}
export function Settings() {
  const { api, session } = useAdmin();
  const [settings, setSettings] = useState<SettingsView>();
  const [weights, setWeights] = useState<{ current: Weights; history: Weights[] }>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogAction>();
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    setError("");
    void Promise.all([
      api.get("/v1/admin/settings", settingsSchema, session.token),
      fetchWeights(api, session.token),
    ])
      .then(([s, w]) => {
        if (active) {
          setSettings(s);
          setWeights(w);
        }
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, revision]);
  const flat = settings
    ? Object.fromEntries(
        Object.entries(settings).flatMap(([group, values]) =>
          Object.entries(values).map(([k, v]) => [`${group}.${k}`, v]),
        ),
      )
    : {};
  const fields: Field[] = Object.keys(flat).map((name) => ({
    name,
    label: label(name.split(".")[1] ?? name),
    type: name.startsWith("app.") ? "text" : "number",
    min: 1,
    max: name.startsWith("videoCv.") ? 600 : 100_000,
    required: name.startsWith("videoCv."),
    help: name.startsWith("videoCv.")
      ? undefined
      : "Vide = aucune limite. Ne modifiez une valeur qu’après validation.",
  }));
  const weightFields: Field[] = [
    "skills",
    "occupation",
    "location",
    "experience",
    "availability",
    "languagesEducation",
  ].map((name) => ({ name, label: label(name), type: "number", min: 0, max: 100, required: true }));
  weightFields.push({
    name: "reason",
    label: "Motif du changement",
    type: "textarea",
    required: true,
    maxLength: 1000,
  });
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Plateforme</p>
          <h1>Paramètres</h1>
        </div>
        <button onClick={() => setRevision((v) => v + 1)}>Actualiser</button>
      </header>
      <p className="notice">
        Les valeurs affichées sont celles de l’API. Les seuils provisoires ne constituent pas des
        décisions métier validées.
      </p>
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      {!settings && !error && <p role="status">Chargement…</p>}
      {settings && (
        <Section title="Vidéo, messagerie, publication et versions">
          <form
            key={revision}
            onSubmit={(e) => {
              e.preventDefault();
              try {
                const payload = settingPayload(readForm(e.currentTarget, fields));
                setDialog({
                  title: "Enregistrer les paramètres",
                  description: "Confirmez l’application de ces valeurs à la plateforme.",
                  fields: [],
                  preview: payload,
                  execute: async () => {
                    setSettings(
                      await api.put("/v1/admin/settings", settingsSchema, session.token, payload),
                    );
                    setNotice("Paramètres enregistrés.");
                    setRevision((v) => v + 1);
                  },
                });
              } catch (err) {
                setError(failure(err));
              }
            }}
          >
            <Fields fields={fields} initial={flat} />
            <button type="submit" className="primary">
              Vérifier et enregistrer
            </button>
          </form>
        </Section>
      )}
      {weights && (
        <>
          <Section title={`Pondérations du matching · version ${weights.current.version}`}>
            <p>
              La somme doit être exactement 100. La modification crée une nouvelle version et
              conserve l’historique.
            </p>
            <form
              key={weights.current.version}
              onSubmit={(e) => {
                e.preventDefault();
                try {
                  const values = readForm(e.currentTarget, weightFields);
                  const payload = weightsInputSchema.parse(
                    Object.fromEntries(
                      Object.entries(values).map(([k, v]) => [k, k === "reason" ? v : Number(v)]),
                    ),
                  );
                  if (
                    [
                      payload.skills,
                      payload.occupation,
                      payload.location,
                      payload.experience,
                      payload.availability,
                      payload.languagesEducation,
                    ].reduce((a, b) => a + b, 0) !== 100
                  ) {
                    setError("La somme des pondérations doit être égale à 100.");
                    return;
                  }
                  setDialog({
                    title: "Modifier les pondérations",
                    description: "Confirmez la création d’une nouvelle version des pondérations.",
                    fields: [],
                    preview: payload,
                    execute: async () => {
                      await api.put(
                        "/v1/admin/matching/weights",
                        itemSchema("weights", weightsSchema),
                        session.token,
                        payload,
                      );
                      setWeights(await fetchWeights(api, session.token));
                      setNotice("Pondérations enregistrées.");
                    },
                  });
                } catch (err) {
                  setError(failure(err));
                }
              }}
            >
              <Fields fields={weightFields} initial={{ ...weights.current, reason: "" }} />
              <button className="primary" type="submit">
                Vérifier et enregistrer
              </button>
            </form>
          </Section>
          <Section title="Historique des pondérations">
            <Details value={weights.history} />
          </Section>
        </>
      )}
      {dialog && <ActionDialog action={dialog} close={() => setDialog(undefined)} />}
    </>
  );
}

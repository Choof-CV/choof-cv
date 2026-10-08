import { useEffect, useState } from "react";
import { itemSchema } from "./api.ts";
import { adminSpeedMeetingSchema, removalInputSchema } from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import {
  ActionDialog,
  Details,
  Empty,
  ErrorState,
  failure,
  Section,
  type DialogAction,
} from "./ui.tsx";

export function SpeedMeetingModeration({ initialId }: { initialId: string }) {
  const { api, session } = useAdmin();
  const [id, setId] = useState(initialId);
  const [meeting, setMeeting] = useState<ReturnType<typeof adminSpeedMeetingSchema.parse>>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<DialogAction>();
  useEffect(() => {
    let active = true;
    setMeeting(undefined);
    setError("");
    if (!id) return;
    void api
      .get(
        `/v1/admin/speed-meetings/${encodeURIComponent(id)}`,
        itemSchema("speedMeeting", adminSpeedMeetingSchema),
        session.token,
      )
      .then((value) => {
        if (active) setMeeting(value);
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, id, revision]);
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Modération</p>
          <h1>Événements signalés</h1>
        </div>
      </header>
      <p className="muted">
        Ouvrez un événement depuis son signalement ou son identifiant. L’API d’administration ne
        fournit pas de liste générale.
      </p>
      <form
        className="panel filters"
        onSubmit={(e) => {
          e.preventDefault();
          setId(String(new FormData(e.currentTarget).get("id")));
          setRevision((v) => v + 1);
        }}
      >
        <label>
          Identifiant de l’événement
          <input
            name="id"
            required
            pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
            defaultValue={initialId}
          />
        </label>
        <button type="submit">Inspecter l’événement</button>
      </form>
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {!id && <Empty>Aucun événement sélectionné.</Empty>}
      {id && !meeting && !error && <p role="status">Chargement…</p>}
      {meeting && (
        <Section title={meeting.title}>
          <Details value={meeting} />
          {["PUBLISHED", "LIVE"].includes(meeting.status) && (
            <button
              className="danger"
              onClick={() => {
                const capturedId = meeting.id;
                setDialog({
                  title: "Retirer l’événement",
                  description: `Confirmez le retrait de « ${meeting.title} ». Les inscriptions actives sont annulées et l’entreprise/les inscrits sont notifiés selon les règles existantes.`,
                  fields: [
                    {
                      name: "reason",
                      label: "Motif",
                      type: "textarea",
                      required: true,
                      maxLength: 1000,
                    },
                  ],
                  execute: async (values) => {
                    setMeeting(
                      await api.post(
                        `/v1/admin/speed-meetings/${encodeURIComponent(capturedId)}/remove`,
                        itemSchema("speedMeeting", adminSpeedMeetingSchema),
                        session.token,
                        removalInputSchema.parse(values),
                      ),
                    );
                  },
                });
              }}
            >
              Retirer l’événement
            </button>
          )}
        </Section>
      )}
      {dialog && <ActionDialog action={dialog} close={() => setDialog(undefined)} />}
    </>
  );
}

import { useEffect, useRef, useState } from "react";
import { useAdmin } from "./context.tsx";
import { ErrorState, failure, Section } from "./ui.tsx";
export function ReportAttachments({ detail }: { detail: Record<string, unknown> }) {
  const { api, session } = useAdmin();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => {
    request.current?.abort();
    setBusy(false);
    setError("");
    return () => request.current?.abort();
  }, [detail]);
  const evidence = detail["evidence"] as { message?: unknown; messages?: unknown[] } | undefined;
  const messages = evidence?.message ? [evidence.message] : (evidence?.messages ?? []);
  const attachments = messages.filter(
    (item): item is { id: string; attachment: { filename: string } } => {
      if (
        typeof item !== "object" ||
        item === null ||
        !("id" in item) ||
        typeof item.id !== "string" ||
        !("attachment" in item)
      )
        return false;
      const file = item.attachment;
      return (
        typeof file === "object" &&
        file !== null &&
        "filename" in file &&
        typeof file.filename === "string"
      );
    },
  );
  if (!attachments.length) return null;
  return (
    <Section title="Pièces du signalement">
      {error && <ErrorState message={error} />}
      {attachments.map((message) => (
        <button
          key={message.id}
          disabled={busy}
          onClick={async () => {
            const controller = new AbortController();
            request.current = controller;
            setBusy(true);
            setError("");
            let objectUrl = "";
            try {
              const blob = await api.media(
                `/v1/admin/reports/${encodeURIComponent(String(detail["id"]))}/messages/${encodeURIComponent(message.id)}/attachment`,
                session.token,
                controller.signal,
              );
              if (controller.signal.aborted) return;
              objectUrl = URL.createObjectURL(blob);
              const anchor = document.createElement("a");
              anchor.href = objectUrl;
              anchor.download =
                message.attachment.filename
                  .replaceAll("/", "_")
                  .replaceAll("\\", "_")
                  .slice(0, 150) || "piece-signalement";
              document.body.append(anchor);
              anchor.click();
              anchor.remove();
            } catch (err) {
              if (!controller.signal.aborted) setError(failure(err));
            } finally {
              if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
              if (!controller.signal.aborted) setBusy(false);
            }
          }}
        >
          Télécharger {message.attachment.filename}
        </button>
      ))}
    </Section>
  );
}

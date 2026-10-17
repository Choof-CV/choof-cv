import { useState } from "react";
import {
  REFERENTIAL_IMPORT_MAX,
  referentialImportReportSchema,
  type ReferentialImportReport,
  type ReferentialImportRow,
  type ReferentialType,
} from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { describeImportError, rowsFromCsv, templateCsv } from "./referentialImport.ts";
import { failure } from "./ui.tsx";

/**
 * Import d'un référentiel (demande de Choof CV du 17/10/2026) : modèle à remplir dans Excel, fichier « CSV UTF-8 »,
 * vérification par l'API (rien n'est enregistré), puis import tout ou rien. Chaque valeur est désignée par son code :
 * créée si elle n'existe pas, mise à jour sinon.
 */
export function ReferentialImportPanel({
  type,
  name,
  imported,
}: {
  type: ReferentialType;
  name: string;
  imported: () => void;
}) {
  const { api, session } = useAdmin();
  const [rows, setRows] = useState<ReferentialImportRow[]>();
  const [problems, setProblems] = useState<string[]>([]);
  const [report, setReport] = useState<ReferentialImportReport>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const send = async (next: ReferentialImportRow[], dryRun: boolean) => {
    setBusy(true);
    setError("");
    try {
      const result = await api.post(
        `/v1/admin/referentials/${type}/import`,
        referentialImportReportSchema,
        session.token,
        { rows: next, dryRun },
      );
      setReport(result);
      if (result.applied) imported();
    } catch (e: unknown) {
      setError(failure(e));
    } finally {
      setBusy(false);
    }
  };

  const read = async (file: File) => {
    setReport(undefined);
    setError("");
    const parsed = rowsFromCsv(type, await file.text());
    const issues = parsed.problems.map((p) => `Ligne ${String(p.line)} · ${p.message}`);
    if (parsed.rows.length > REFERENTIAL_IMPORT_MAX)
      issues.push(
        `${String(parsed.rows.length)} lignes : ${String(REFERENTIAL_IMPORT_MAX)} au plus par fichier. Découpez le fichier.`,
      );
    setProblems(issues);
    setRows(parsed.rows);
    if (issues.length === 0) await send(parsed.rows, true);
  };

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([templateCsv(type)], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `modele-${type}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const ready = rows !== undefined && problems.length === 0 && report !== undefined;
  return (
    <section className="panel" aria-labelledby="import-title">
      <h2 id="import-title">Importer un fichier · {name}</h2>
      <ol>
        <li>
          <button type="button" onClick={download}>
            Télécharger le modèle
          </button>{" "}
          puis remplissez-le dans Excel (une ligne par valeur ; synonymes séparés par « | »).
        </li>
        <li>Dans Excel : Fichier › Enregistrer sous › « CSV UTF-8 ».</li>
        <li>
          <label>
            Fichier CSV
            <input
              type="file"
              accept=".csv,text/csv,text/plain"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) void read(file);
              }}
            />
          </label>
        </li>
      </ol>
      <p className="muted">
        Chaque valeur est désignée par son code : créée si elle n’existe pas, mise à jour sinon. Le
        fichier est d’abord vérifié sans rien enregistrer ; l’import est complet ou n’a pas lieu.
      </p>
      {busy && <p role="status">Vérification…</p>}
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {problems.length > 0 && (
        <ul className="notice error" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {report && (
        <div role="status">
          <p className={report.errors.length ? "notice error" : "notice success"}>
            {report.applied ? "Import terminé" : "Vérification"} : {report.created} à créer ou
            créée(s), {report.updated} modifiée(s), {report.unchanged} inchangée(s)
            {report.errors.length
              ? `, ${String(report.errors.length)} erreur(s) — rien n’est enregistré.`
              : "."}
          </p>
          {report.errors.length > 0 && (
            <ul>
              {report.errors.map((e) => (
                <li key={`${String(e.row)}-${e.path}-${e.code}`}>{describeImportError(e)}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {ready && !report.applied && report.errors.length === 0 && rows && (
        <button className="primary" disabled={busy} onClick={() => void send(rows, false)}>
          Importer {rows.length} ligne(s)
        </button>
      )}
    </section>
  );
}

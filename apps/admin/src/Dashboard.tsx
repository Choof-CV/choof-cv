import { useEffect, useState } from "react";
import { statsSchema, type StatsView } from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { Details, ErrorState, failure, Section } from "./ui.tsx";

export function Dashboard() {
  const { api, session } = useAdmin();
  const [stats, setStats] = useState<StatsView>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setStats(undefined);
    setError("");
    void api
      .get("/v1/admin/stats", statsSchema, session.token)
      .then((r) => {
        if (active) setStats(r);
      })
      .catch((e: unknown) => {
        if (active) setError(failure(e));
      });
    return () => {
      active = false;
    };
  }, [api, session.token, revision]);
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Vue d’ensemble</p>
          <h1>Tableau de bord</h1>
        </div>
        <button onClick={() => setRevision((v) => v + 1)}>Actualiser</button>
      </header>
      {error && <ErrorState message={error} retry={() => setRevision((v) => v + 1)} />}
      {!stats && !error && <p role="status">Chargement des statistiques…</p>}
      {stats && (
        <>
          <p className="muted">
            Données du {new Date(stats.generatedAt).toLocaleString("fr-FR")}. Les comptes « actifs »
            désignent un état de compte, pas une mesure de présence.
          </p>
          <div className="metric-grid">
            {[
              ["Inscriptions · 30 jours", stats.accounts.registeredLast30Days],
              [
                "Taux de vérification",
                stats.accounts.verificationRate === null
                  ? "—"
                  : `${(stats.accounts.verificationRate * 100).toFixed(1)} %`,
              ],
              ["CV publiés", stats.videos["PUBLISHED"] ?? 0],
              ["Offres publiées", stats.offers["PUBLISHED"] ?? 0],
              ["Candidatures", Object.values(stats.applications).reduce((a, b) => a + b, 0)],
              [
                "Signalements ouverts",
                (stats.moderation.reports["OPEN"] ?? 0) +
                  (stats.moderation.reports["IN_REVIEW"] ?? 0),
              ],
            ].map(([name, value]) => (
              <article className="metric" key={name}>
                <span>{name}</span>
                <strong>{value}</strong>
              </article>
            ))}
          </div>
          <div className="two-columns">
            <Section title="Comptes par rôle et état">
              <Details value={stats.accounts.byRoleAndStatus} />
            </Section>
            <Section title="Activation mesurée">
              <Details
                value={{
                  "Profils candidats existants (non complétude)":
                    stats.activation.candidatesWithProfile,
                  "Candidats avec vidéo publiée": stats.activation.candidatesWithPublishedVideo,
                  "Candidats ayant postulé": stats.activation.candidatesWithApplication,
                  "Recruteurs avec entreprise": stats.activation.recruitersWithCompany,
                  "Entreprises vérifiées": stats.activation.companiesVerified,
                  "Entreprises ayant publié": stats.activation.companiesWithPublishedOffer,
                  "Recruteurs avec profil enregistré": stats.activation.recruitersWithSavedProfile,
                }}
              />
            </Section>
            <Section title="Vidéos">
              <Details value={stats.videos} />
            </Section>
            <Section title="Offres">
              <Details value={stats.offers} />
            </Section>
            <Section title="Candidatures">
              <Details value={stats.applications} />
            </Section>
            <Section title="Résultats de recrutement">
              <Details
                value={{
                  "Candidatures consultées": stats.recruitment.applicationsViewed,
                  Présélections: stats.recruitment.shortlisted,
                  Entretiens: stats.recruitment.interviews,
                  "Recrutements déclarés": stats.recruitment.hired,
                  "Décisions Speed Meeting": stats.recruitment.speedMeetingDecisions,
                }}
              />
            </Section>
            <Section title="Engagement">
              <Details
                value={{
                  "Messages · 30 jours": stats.engagement.messagesLast30Days,
                  "Favoris d’offres": stats.engagement.jobFavorites,
                  "Favoris de profils": stats.engagement.candidateFavorites,
                  "Vues vidéo agrégées · 30 jours": stats.engagement.videoViewsLast30Days,
                }}
              />
            </Section>
            <Section title="Modération">
              <Details
                value={{
                  "Signalements par état": stats.moderation.reports,
                  "Délai moyen de traitement (h)": stats.moderation.averageHandlingHours,
                  "Vidéos refusées": stats.moderation.videosRefused,
                  "Comptes suspendus": stats.moderation.accountsSuspended,
                  "Suppressions en attente": stats.moderation.deletionRequestsPending,
                  "Offres retirées": stats.moderation.offersRemoved,
                  "Speed Meetings retirés": stats.moderation.speedMeetingsRemoved,
                }}
              />
            </Section>
          </div>
          <Section title="Indicateurs non disponibles">
            <p>
              Les taux de conversion détaillés, utilisateurs actifs hebdomadaires, erreurs, crashes,
              disponibilité et latence opérationnelle ne sont pas exposés par cette API. Aucun
              chiffre n’est estimé.
            </p>
          </Section>
        </>
      )}
    </>
  );
}

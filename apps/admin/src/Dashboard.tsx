import { useEffect, useState } from "react";
import { statsSchema, type StatsView } from "./contracts.ts";
import { useAdmin } from "./context.tsx";
import { Details, ErrorState, failure, Section } from "./ui.tsx";

const percent = (value: number | null, digits = 1) =>
  value === null ? "—" : `${(value * 100).toFixed(digits)} %`;
const ms = (value: number | null) =>
  value === null ? "—" : value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${value} ms`;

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
            <Section title="Origine des inscriptions · 30 jours">
              <Details
                value={{
                  "Application iPhone": stats.accounts.originLast30Days.byPlatform.ios,
                  "Application Android": stats.accounts.originLast30Days.byPlatform.android,
                  "Plateforme inconnue": stats.accounts.originLast30Days.byPlatform.unknown,
                }}
              />
              {stats.accounts.originLast30Days.bySource.length ? (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Source du lien</th>
                        <th scope="col">Inscriptions</th>
                        <th scope="col">Vérifiées</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stats.accounts.originLast30Days.bySource.map((s) => (
                        <tr key={s.source}>
                          <td>
                            <code>{s.source}</code>
                          </td>
                          <td>{s.registrations}</td>
                          <td>{s.verified}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="muted">Aucune inscription par lien de source sur la période.</p>
              )}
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
                  "Recherches avec filtre · 30 jours": stats.engagement.searchesLast30Days,
                  "Comptes actifs · 7 jours": stats.engagement.activeUsersLast7Days,
                  "Comptes revenus d’une semaine à l’autre":
                    stats.engagement.returningUsersLast7Days,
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
            <Section title="Technique">
              <Details
                value={{
                  "Erreurs de l’API · 7 jours": stats.technical.apiErrorsLast7Days,
                  "Erreurs de l’application · 7 jours": stats.technical.mobileErrorsLast7Days,
                  "Vidéos en échec de traitement": stats.technical.videoProcessingFailures,
                  "Taux d’échec vidéo": percent(stats.technical.videoFailureRate),
                }}
              />
            </Section>
            <Section title="Délais et disponibilité · 7 jours">
              <Details
                value={{
                  "Requêtes mesurées": stats.technical.responseTimes.requestsLast7Days,
                  "Délai médian": ms(stats.technical.responseTimes.medianMs),
                  "Délai 95 % des requêtes": ms(stats.technical.responseTimes.p95Ms),
                  "Requêtes au-delà de 2 s (cible §12.2)": percent(
                    stats.technical.responseTimes.over2sRate,
                  ),
                  "Erreurs serveur": percent(stats.technical.responseTimes.serverErrorRate),
                  "Envois de fichiers (hors cible)": stats.technical.responseTimes.uploadsLast7Days,
                  "Délai 95 % des envois": ms(stats.technical.responseTimes.uploadP95Ms),
                  "Disponibilité observée par l’API": percent(
                    stats.technical.availability.last7Days,
                    2,
                  ),
                  "Mesurée depuis":
                    stats.technical.availability.observedSince === null
                      ? "—"
                      : new Date(stats.technical.availability.observedSince).toLocaleString(
                          "fr-FR",
                        ),
                }}
              />
            </Section>
          </div>
          <Section title="Opérations les plus lentes · 7 jours">
            {stats.technical.responseTimes.slowestOperations.length ? (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Opération</th>
                      <th scope="col">Requêtes</th>
                      <th scope="col">Moyenne</th>
                      <th scope="col">95 %</th>
                      <th scope="col">Au-delà de 2 s</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stats.technical.responseTimes.slowestOperations.map((o) => (
                      <tr key={o.operation}>
                        <td>
                          <code>{o.operation}</code>
                        </td>
                        <td>{o.requests}</td>
                        <td>{ms(o.averageMs)}</td>
                        <td>{ms(o.p95Ms)}</td>
                        <td>{percent(o.over2sRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted">Pas encore assez de requêtes mesurées (10 par opération).</p>
            )}
          </Section>
          <Section title="Indicateurs non disponibles">
            <p>
              Le coût par inscription n’est pas calculé ici : il se calcule hors de l’application, à
              partir des dépenses de chaque campagne et des inscriptions de sa source de lien. Les
              délais sont mesurés par l’API, de l’arrivée de la requête au début de la réponse (le
              réseau et l’affichage sur le téléphone n’y sont pas) ; centiles estimés par tranches
              de durée. La disponibilité est celle observée par l’API elle-même : une panne du
              réseau ou de l’hébergeur n’y apparaît pas (supervision externe à prévoir avec
              l’hébergement). Aucun chiffre n’est estimé.
            </p>
          </Section>
        </>
      )}
    </>
  );
}

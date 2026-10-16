import { useEffect, useMemo, useState } from "react";
import { createAdminApi } from "./api.ts";
import type { StaffSession } from "./contracts.ts";
import { AdminContext, useAdmin } from "./context.tsx";
import { Dashboard } from "./Dashboard.tsx";
import { ResourceScreen } from "./ResourceScreen.tsx";
import { Referentials } from "./Referentials.tsx";
import { Content } from "./Content.tsx";
import { Settings } from "./Settings.tsx";
import { SpeedMeetingModeration } from "./SpeedMeetingModeration.tsx";
import { canAccess, RESOURCES } from "./resources.ts";
import { Details, ErrorState, failure, Section } from "./ui.tsx";

export function routeFromHash(hash: string) {
  const [path, query] = hash.replace(/^#\/?/, "").split("?");
  return {
    page: path || "dashboard",
    companyId: new URLSearchParams(query).get("companyId") ?? "",
    targetId: new URLSearchParams(query).get("id") ?? "",
  };
}
const extra = [
  { id: "speed-meeting-moderation", title: "Événements signalés" },
  { id: "referentials", title: "Référentiels" },
  { id: "content", title: "Contenus" },
  { id: "settings", title: "Paramètres" },
  { id: "staff", title: "Personnel et sécurité" },
];
function Staff() {
  const { session } = useAdmin();
  return (
    <>
      <header className="page-heading">
        <div>
          <p className="eyebrow">Accès</p>
          <h1>Personnel et sécurité</h1>
        </div>
      </header>
      <Section title="Compte connecté">
        <Details value={session.user} />
      </Section>
      <Section title="Droits et journal">
        <p>
          Les administrateurs disposent de l’ensemble de la console. Les modérateurs accèdent aux
          statistiques, vidéos, signalements, offres et compétences proposées. Chaque opération
          reste contrôlée côté serveur.
        </p>
        <p>
          Les décisions de modération et leurs motifs sont visibles dans les dossiers. Les
          changements de plateforme conservent le journal existant.
        </p>
      </Section>
      <Section title="Fonctions non disponibles">
        <p>
          La création de comptes du personnel, la modification des rôles, la vérification manuelle
          des utilisateurs et la consultation globale du journal de plateforme ne sont pas exposées
          par les API actuelles.
        </p>
        <p>
          L’effacement d’un compte candidat est accessible depuis les demandes de suppression. Les
          dossiers soumis à une conservation restent en attente de traitement.
        </p>
      </Section>
    </>
  );
}
function Screen({
  page,
  companyId,
  targetId,
}: {
  page: string;
  companyId: string;
  targetId: string;
}) {
  const { session } = useAdmin();
  if (!canAccess(session.user.role, page))
    return <ErrorState message="Cette page n’existe pas ou n’est pas autorisée pour votre rôle." />;
  const resource = RESOURCES.find((r) => r.id === page);
  if (resource)
    return (
      <ResourceScreen key={`${page}:${companyId}`} resource={resource} initialCompany={companyId} />
    );
  if (page === "dashboard") return <Dashboard />;
  if (page === "referentials") return <Referentials />;
  if (page === "content") return <Content />;
  if (page === "settings") return <Settings />;
  if (page === "speed-meeting-moderation")
    return <SpeedMeetingModeration key={targetId} initialId={targetId} />;
  return <Staff />;
}
export function App() {
  const [session, setSession] = useState<StaffSession | null>(null);
  const [route, setRoute] = useState(() => routeFromHash(window.location.hash));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const api = useMemo(
    () =>
      createAdminApi(window.location.origin, {
        unauthorized: () => {
          setSession(null);
          setError("Session expirée ou révoquée. Reconnectez-vous.");
        },
      }),
    [],
  );
  useEffect(() => {
    const changed = () => {
      setRoute(routeFromHash(window.location.hash));
      setMenu(false);
    };
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>("main h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus();
  }, [route.page, session]);
  if (!session)
    return (
      <main className="login-page">
        <section className="login-card">
          <p className="brand">
            CHOOF<span>CV</span>
          </p>
          <p className="eyebrow">Console d’administration</p>
          <h1>Connexion du personnel</h1>
          <p>Utilisez votre compte administrateur ou modérateur.</p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              const data = new FormData(e.currentTarget);
              const passwordInput = e.currentTarget.elements.namedItem(
                "password",
              ) as HTMLInputElement;
              const password = String(data.get("password"));
              passwordInput.value = "";
              setBusy(true);
              setError("");
              try {
                setSession(await api.login(String(data.get("identifier")).trim(), password));
              } catch (err) {
                setError(failure(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            <fieldset disabled={busy}>
              <label>
                Adresse e-mail
                <input
                  type="email"
                  name="identifier"
                  required
                  autoComplete="username"
                  maxLength={254}
                />
              </label>
              <label>
                Mot de passe
                <input
                  name="password"
                  required
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                />
              </label>
              <button type="submit" className="primary">
                {busy ? "Connexion…" : "Se connecter"}
              </button>
            </fieldset>
          </form>
          {error && <ErrorState message={error} />}
          <small>
            La session reste en mémoire et se ferme localement au rechargement. Aucun jeton n’est
            enregistré dans le navigateur.
          </small>
        </section>
      </main>
    );
  const navigation = [
    { id: "dashboard", title: "Tableau de bord" },
    ...RESOURCES.map(({ id, title }) => ({ id, title })),
    ...extra,
  ].filter((item) => canAccess(session.user.role, item.id));
  return (
    <AdminContext value={{ api, session }}>
      <a className="skip-link" href="#main-content">
        Aller au contenu
      </a>
      <div className="app-shell">
        <aside className={`sidebar ${menu ? "expanded" : ""}`} id="navigation">
          <a className="brand" href="#/dashboard">
            CHOOF<span>CV</span>
          </a>
          <p className="sidebar-caption">ADMINISTRATION</p>
          <nav aria-label="Navigation de l’administration">
            {navigation.map((item) => (
              <a
                key={item.id}
                href={`#/${item.id}`}
                aria-current={route.page === item.id ? "page" : undefined}
              >
                <span className="nav-mark" aria-hidden="true">
                  {item.title.slice(0, 1)}
                </span>
                {item.title}
              </a>
            ))}
          </nav>
          <p className="sidebar-note">
            {session.user.role === "ADMIN" ? "Administrateur" : "Modérateur"}
            <br />
            Accès contrôlé par le serveur
          </p>
        </aside>
        <div className="workspace">
          <header className="topbar">
            <button
              className="menu-toggle"
              aria-controls="navigation"
              aria-expanded={menu}
              onClick={() => setMenu((v) => !v)}
            >
              Menu
            </button>
            <span>CHOOF CV · Console du personnel</span>
            <div className="actions">
              <span className="user-label">
                {session.user.email ?? session.user.phone ?? "Personnel"}
              </span>
              <button
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api.logout(session.token);
                    setError("");
                  } catch {
                    setError(
                      "Session locale fermée. La révocation côté serveur n’a pas pu être confirmée.",
                    );
                  } finally {
                    setSession(null);
                    setBusy(false);
                  }
                }}
              >
                Déconnexion
              </button>
            </div>
          </header>
          <main id="main-content" className="main-content">
            <Screen
              key={route.page}
              page={route.page}
              companyId={route.companyId}
              targetId={route.targetId}
            />
          </main>
        </div>
      </div>
    </AdminContext>
  );
}

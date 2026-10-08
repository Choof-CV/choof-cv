import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { colors } from "../../mobile/src/theme/tokens.ts";
import { App } from "./App.tsx";
import "./styles.css";

for (const [key, value] of Object.entries(colors))
  document.documentElement.style.setProperty(`--${key}`, value);
class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? (
      <main className="login-page">
        <div className="login-card" role="alert">
          <h1>Console indisponible</h1>
          <p>Rechargez la page pour ouvrir une nouvelle session.</p>
          <button onClick={() => window.location.reload()}>Recharger</button>
        </div>
      </main>
    ) : (
      this.props.children
    );
  }
}
const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <Boundary>
      <App />
    </Boundary>,
  );

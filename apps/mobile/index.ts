// Apparence (clair ou sombre) fixée avant tout style : doit rester le premier import.
import "./src/theme/colorScheme.ts";
import { registerRootComponent } from "expo";
import App from "./App";

registerRootComponent(App);

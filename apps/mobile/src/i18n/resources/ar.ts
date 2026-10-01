import type { DeepPartial } from "../catalog.ts";
import type { Catalog } from "./fr.ts";

// Catalogue arabe VOLONTAIREMENT VIDE : le registre (arabe standard et/ou darija) relève de la décision
// ouverte O-015 (docs/TECHNICAL-DECISIONS.md). Aucune traduction n'est inventée : chaque clé absente
// s'affiche en français (langue de repli), avec la mise en page de droite à gauche.
export const ar: DeepPartial<Catalog> = {};

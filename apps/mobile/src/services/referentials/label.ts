import type { Language } from "../../i18n/languages.ts";
import type { ReferentialItem } from "./types.ts";

/**
 * Libellé d'un élément de référentiel dans la langue de l'interface : arabe en interface arabe, français
 * sinon. Les deux libellés sont obligatoires en base (O-021) : aucun repli n'est nécessaire.
 */
export function referentialLabel(
  item: Pick<ReferentialItem, "labelFr" | "labelAr">,
  language: Language,
): string {
  return language === "ar" ? item.labelAr : item.labelFr;
}

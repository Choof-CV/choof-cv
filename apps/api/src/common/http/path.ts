/** Chemin de la requête sans chaîne de requête : les paramètres peuvent contenir des données personnelles. */
export function pathOnly(url: string | undefined): string {
  return (url ?? "").split("?")[0] ?? "";
}

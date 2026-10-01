import "i18next";
import type { Catalog } from "./resources/fr.ts";

// Clés de traduction typées : `t("settings.api.title")` est vérifié à la compilation.
declare module "i18next" {
  interface CustomTypeOptions {
    defaultNS: "translation";
    resources: {
      translation: Catalog;
    };
  }
}

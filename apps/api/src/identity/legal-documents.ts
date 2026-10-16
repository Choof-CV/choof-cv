import { createHash } from "node:crypto";
import { LEGAL_VERSION } from "./model.js";
export const LOCAL_LEGAL = {
  version: LEGAL_VERSION,
  testOnly: true,
  terms:
    "Conditions de test : utilisation de l'environnement de recette CHOOF CV. Texte définitif à valider avant production.",
  privacy:
    "Vos coordonnées, profil et actions sont conservés pour tester le recrutement. Politique définitive et durée de conservation à valider avant production.",
  termsAr: "شروط الاختبار: استخدام بيئة اختبار CHOOF CV. يجب اعتماد الشروط النهائية قبل الإطلاق.",
  privacyAr:
    "تُحفظ معلومات الاتصال والملف والإجراءات لاختبار التوظيف. يجب اعتماد سياسة الخصوصية ومدة الاحتفاظ قبل الإطلاق.",
};
export function localConsentDocuments(language: "fr" | "ar") {
  const legal = LOCAL_LEGAL;
  const documents = [
    {
      kind: "TERMS",
      title: language === "ar" ? "شروط الاستخدام" : "Conditions d’utilisation",
      body: language === "ar" ? legal.termsAr : legal.terms,
    },
    {
      kind: "PRIVACY",
      title: language === "ar" ? "سياسة الخصوصية" : "Politique de confidentialité",
      body: language === "ar" ? legal.privacyAr : legal.privacy,
    },
    {
      kind: "DATA_PROCESSING",
      title: language === "ar" ? "معالجة البيانات" : "Traitement des données",
      body: language === "ar" ? legal.privacyAr : legal.privacy,
    },
  ];
  return {
    items: documents.map((document) => {
      const body = `CHOOFCV_LOCAL_DEMO_ONLY\n${document.body}`;
      const hash = createHash("sha256")
        .update(`${LEGAL_VERSION}:${language}:${document.kind}:${body}`)
        .digest("hex");
      return {
        ...document,
        body,
        language,
        version: Number(LEGAL_VERSION.replaceAll("-", "")),
        id: `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`,
        bodySha256: createHash("sha256").update(body).digest("hex"),
      };
    }),
  };
}
export type ConsentDocument = ReturnType<typeof localConsentDocuments>["items"][number];

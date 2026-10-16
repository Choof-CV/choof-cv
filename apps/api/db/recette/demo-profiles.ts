/**
 * Profils FICTIFS de démonstration (aucune personne réelle) : référentiels réalistes et vidéos générées. Codes
 * préfixés `DEMO_` ; base de développement `choofcv_dev` uniquement (voir demo-referentials.ts, demo-videos.ts).
 */
export interface DemoProfile {
  file: string;
  firstName: string;
  lastName: string;
  headline: string;
  occupation: string;
  city: string;
  experience: string;
  skills: [string, string, string];
}

export const DEMO_REGIONS = [
  { code: "DEMO_REG_RSK", fr: "Rabat-Salé-Kénitra", ar: "الرباط سلا القنيطرة" },
  { code: "DEMO_REG_MS", fr: "Marrakech-Safi", ar: "مراكش آسفي" },
  { code: "DEMO_REG_TTA", fr: "Tanger-Tétouan-Al Hoceïma", ar: "طنجة تطوان الحسيمة" },
  { code: "DEMO_REG_FM", fr: "Fès-Meknès", ar: "فاس مكناس" },
  { code: "DEMO_REG_SM", fr: "Souss-Massa", ar: "سوس ماسة" },
] as const;

/** Villes : Casablanca existe déjà (référentiel importé) ; les autres sont ajoutées avec leur région. */
export const DEMO_CITIES = [
  {
    code: "DEMO_CITY_RABAT",
    fr: "Rabat",
    ar: "الرباط",
    region: "DEMO_REG_RSK",
    lat: 34.0209,
    lon: -6.8416,
  },
  {
    code: "DEMO_CITY_MARRAKECH",
    fr: "Marrakech",
    ar: "مراكش",
    region: "DEMO_REG_MS",
    lat: 31.6295,
    lon: -7.9811,
  },
  {
    code: "DEMO_CITY_TANGER",
    fr: "Tanger",
    ar: "طنجة",
    region: "DEMO_REG_TTA",
    lat: 35.7595,
    lon: -5.834,
  },
  {
    code: "DEMO_CITY_FES",
    fr: "Fès",
    ar: "فاس",
    region: "DEMO_REG_FM",
    lat: 34.0181,
    lon: -5.0078,
  },
  {
    code: "DEMO_CITY_AGADIR",
    fr: "Agadir",
    ar: "أكادير",
    region: "DEMO_REG_SM",
    lat: 30.4278,
    lon: -9.5981,
  },
] as const;

export const DEMO_FAMILIES = [
  { code: "DEMO_FAM_INFO", fr: "Informatique et numérique", ar: "المعلوميات والرقمي" },
  { code: "DEMO_FAM_FIN", fr: "Finance et comptabilité", ar: "المالية والمحاسبة" },
  { code: "DEMO_FAM_COM", fr: "Commerce et vente", ar: "التجارة والمبيعات" },
  { code: "DEMO_FAM_SANTE", fr: "Santé", ar: "الصحة" },
  { code: "DEMO_FAM_RH", fr: "Ressources humaines", ar: "الموارد البشرية" },
  { code: "DEMO_FAM_HOTEL", fr: "Hôtellerie et restauration", ar: "الفندقة والمطاعم" },
  { code: "DEMO_FAM_BTP", fr: "BTP et industrie", ar: "البناء والصناعة" },
] as const;

export const DEMO_OCCUPATIONS = [
  { code: "DEMO_OCC_DEV", fr: "Développeur web", ar: "مطور مواقع", family: "DEMO_FAM_INFO" },
  { code: "DEMO_OCC_DESIGN", fr: "Designer graphique", ar: "مصمم غرافيك", family: "DEMO_FAM_INFO" },
  { code: "DEMO_OCC_COMPTA", fr: "Comptable", ar: "محاسب", family: "DEMO_FAM_FIN" },
  {
    code: "DEMO_OCC_COMMERCIAL",
    fr: "Commercial terrain",
    ar: "مندوب مبيعات",
    family: "DEMO_FAM_COM",
  },
  { code: "DEMO_OCC_INFIRMIER", fr: "Infirmier", ar: "ممرض", family: "DEMO_FAM_SANTE" },
  {
    code: "DEMO_OCC_RH",
    fr: "Chargé des ressources humaines",
    ar: "مكلف بالموارد البشرية",
    family: "DEMO_FAM_RH",
  },
  { code: "DEMO_OCC_CUISINIER", fr: "Cuisinier", ar: "طباخ", family: "DEMO_FAM_HOTEL" },
  { code: "DEMO_OCC_ELEC", fr: "Électricien", ar: "كهربائي", family: "DEMO_FAM_BTP" },
] as const;

export const DEMO_PROFILES: DemoProfile[] = [
  {
    file: "demo-01-salma.mp4",
    firstName: "Salma",
    lastName: "D.",
    headline: "Développeuse web",
    occupation: "DEMO_OCC_DEV",
    city: "Casablanca",
    experience: "5 ans d'expérience",
    skills: ["React", "JavaScript", "SQL"],
  },
  {
    file: "demo-02-youssef.mp4",
    firstName: "Youssef",
    lastName: "D.",
    headline: "Comptable confirmé",
    occupation: "DEMO_OCC_COMPTA",
    city: "Rabat",
    experience: "7 ans d'expérience",
    skills: ["Comptabilité générale", "Fiscalité", "Excel avancé"],
  },
  {
    file: "demo-03-imane.mp4",
    firstName: "Imane",
    lastName: "D.",
    headline: "Commerciale terrain",
    occupation: "DEMO_OCC_COMMERCIAL",
    city: "Marrakech",
    experience: "4 ans d'expérience",
    skills: ["Négociation", "Relation client", "Prospection"],
  },
  {
    file: "demo-04-karim.mp4",
    firstName: "Karim",
    lastName: "D.",
    headline: "Infirmier polyvalent",
    occupation: "DEMO_OCC_INFIRMIER",
    city: "Fès",
    experience: "6 ans d'expérience",
    skills: ["Soins infirmiers", "Urgences", "Éducation du patient"],
  },
  {
    file: "demo-05-nadia.mp4",
    firstName: "Nadia",
    lastName: "D.",
    headline: "Chargée de recrutement",
    occupation: "DEMO_OCC_RH",
    city: "Tanger",
    experience: "3 ans d'expérience",
    skills: ["Recrutement", "Paie", "Droit du travail"],
  },
  {
    file: "demo-06-mehdi.mp4",
    firstName: "Mehdi",
    lastName: "D.",
    headline: "Cuisinier",
    occupation: "DEMO_OCC_CUISINIER",
    city: "Agadir",
    experience: "8 ans d'expérience",
    skills: ["Cuisine marocaine", "Hygiène HACCP", "Gestion des stocks"],
  },
  {
    file: "demo-07-hamza.mp4",
    firstName: "Hamza",
    lastName: "D.",
    headline: "Électricien bâtiment",
    occupation: "DEMO_OCC_ELEC",
    city: "Casablanca",
    experience: "5 ans d'expérience",
    skills: ["Électricité bâtiment", "Lecture de plans", "Sécurité chantier"],
  },
  {
    file: "demo-08-sara.mp4",
    firstName: "Sara",
    lastName: "D.",
    headline: "Designer graphique",
    occupation: "DEMO_OCC_DESIGN",
    city: "Rabat",
    experience: "2 ans d'expérience",
    skills: ["Figma", "Illustrator", "Identité visuelle"],
  },
];

/** Compétences : celles des profils, en arabe pour l'affichage de droite à gauche. */
export const DEMO_SKILLS_AR: Record<string, string> = {
  React: "React",
  JavaScript: "JavaScript",
  SQL: "SQL",
  "Comptabilité générale": "المحاسبة العامة",
  Fiscalité: "الجبايات",
  "Excel avancé": "إكسل متقدم",
  Négociation: "التفاوض",
  "Relation client": "العلاقة مع الزبناء",
  Prospection: "التنقيب عن الزبناء",
  "Soins infirmiers": "التمريض",
  Urgences: "المستعجلات",
  "Éducation du patient": "تثقيف المريض",
  Recrutement: "التوظيف",
  Paie: "الأجور",
  "Droit du travail": "قانون الشغل",
  "Cuisine marocaine": "المطبخ المغربي",
  "Hygiène HACCP": "النظافة HACCP",
  "Gestion des stocks": "تدبير المخزون",
  "Électricité bâtiment": "كهرباء البناء",
  "Lecture de plans": "قراءة التصاميم",
  "Sécurité chantier": "السلامة في الورش",
  Figma: "Figma",
  Illustrator: "Illustrator",
  "Identité visuelle": "الهوية البصرية",
};

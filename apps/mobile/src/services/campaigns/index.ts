import { apiClient } from "../api/index.ts";
import { appendDeviceFile } from "../api/nativeFilePart.ts";
import { createCampaignsApi } from "./campaigns.ts";

export * from "./campaigns.ts";

/** Annonces professionnelles (client de l'application, envoi des fichiers de l'appareil). */
export const campaignsApi = createCampaignsApi(apiClient, appendDeviceFile);

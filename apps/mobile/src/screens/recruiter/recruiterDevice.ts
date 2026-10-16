import { Platform } from "react-native";
import { downloadPrivateFile } from "../../services/browserDownload.ts";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

/**
 * Fichier privé de l'espace recruteur (export CSV, CV PDF d'une candidature) : téléchargement authentifié dans le
 * cache de l'application, puis ouverture ou partage par une application du téléphone. `false` si aucune
 * application n'est disponible.
 */
export async function openPrivateFile(
  url: string,
  token: string,
  file: { name: string; mimeType: string; uti: string },
): Promise<boolean> {
  if (Platform.OS === "web") return downloadPrivateFile(url, token, file.name);
  if (!(await Sharing.isAvailableAsync())) return false;
  const downloaded = await File.downloadFileAsync(url, new File(Paths.cache, file.name), {
    headers: { Authorization: `Bearer ${token}` },
    idempotent: true,
  });
  await Sharing.shareAsync(downloaded.uri, { mimeType: file.mimeType, UTI: file.uti });
  return true;
}

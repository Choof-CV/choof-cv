import { type MediaStorage, MediaStorageError } from "../../src/media/media-storage.js";

/**
 * Stockage réel observé (tests d'intégration des fichiers, Lots 3.D et 3.E) : journal des écritures et
 * suppressions, pannes simulées à la demande.
 */
export class ObservedStorage implements MediaStorage {
  failPut = false;
  failDelete = false;
  /** Lecture en panne (traitement en arrière-plan : échec transitoire). */
  failGet = false;
  readonly log: string[] = [];
  constructor(readonly inner: MediaStorage) {}
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    this.log.push(`put ${key}`);
    if (this.failPut) throw new MediaStorageError("panne simulée");
    await this.inner.put(key, body, contentType);
  }
  get(key: string): Promise<Buffer | null> {
    if (this.failGet) return Promise.reject(new MediaStorageError("panne simulée"));
    return this.inner.get(key);
  }
  getRange(key: string, start: number, end: number): Promise<Buffer | null> {
    return this.inner.getRange(key, start, end);
  }
  async delete(key: string): Promise<void> {
    this.log.push(`delete ${key}`);
    if (this.failDelete) throw new MediaStorageError("panne simulée");
    await this.inner.delete(key);
  }
}

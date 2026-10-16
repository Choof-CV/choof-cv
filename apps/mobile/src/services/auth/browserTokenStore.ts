import type { TokenStore } from "./session.ts";
const KEY = "choofcv.recruiter-web.session";
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
/** Per-tab session, cleared on logout. Memory fallback when browser storage is disabled. */
export function createBrowserTokenStore(storage: () => Storage | undefined): TokenStore {
  let memory: string | null = null;
  return {
    load: async () => {
      try {
        return storage()?.getItem(KEY) ?? memory;
      } catch {
        return memory;
      }
    },
    save: async (token) => {
      memory = token;
      try {
        storage()?.setItem(KEY, token);
      } catch {
        /* Disabled storage: keep the active session in memory. */
      }
    },
    remove: async () => {
      memory = null;
      try {
        storage()?.removeItem(KEY);
      } catch {
        /* No persisted session available. */
      }
    },
  };
}

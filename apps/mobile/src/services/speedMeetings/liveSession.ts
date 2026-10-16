import { isRecord } from "../api/shape.ts";

export type LiveSession = { room: { id: string; token: string; serverUrl: string } };

/** Tokens stay in memory; a successful HTTP response still needs a usable, safe transport. */
export function isLiveSession(value: unknown): value is LiveSession {
  if (!isRecord(value) || !isRecord(value.room)) return false;
  const { id, token, serverUrl } = value.room;
  if (
    typeof id !== "string" ||
    !id ||
    typeof token !== "string" ||
    !token ||
    typeof serverUrl !== "string"
  )
    return false;
  try {
    const url = new URL(serverUrl);
    return (
      (url.protocol === "wss:" || url.protocol === "ws:") &&
      !!url.hostname &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

export async function loadSupportedLive<T>(
  supported: boolean,
  loader: () => Promise<T>,
): Promise<T | null> {
  return supported ? loader() : null;
}

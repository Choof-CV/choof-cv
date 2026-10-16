export interface CampaignImageResource {
  readonly uri: string | null;
  release(): void;
}
/** Private image URLs become short-lived browser memory resources; credentials never enter the URL. */
export async function loadCampaignImage(
  uri: string,
  token: string,
  signal: AbortSignal,
): Promise<CampaignImageResource> {
  const response = await fetch(uri, {
    headers: { Authorization: "Bearer " + token },
    signal,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Campaign image unavailable");
  const blob = await response.blob();
  if (blob.size === 0 || !["image/jpeg", "image/png"].includes(blob.type))
    throw new Error("Invalid campaign image");
  if (signal.aborted) throw new Error("Campaign image cancelled");
  let objectUri: string | null = URL.createObjectURL(blob);
  return {
    get uri() {
      return objectUri;
    },
    release() {
      if (objectUri !== null) URL.revokeObjectURL(objectUri);
      objectUri = null;
    },
  };
}

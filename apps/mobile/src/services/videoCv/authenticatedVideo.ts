export interface BrowserVideoResource {
  /** Cleared after release so a previous session cannot reuse the media. */
  readonly uri: string | null;
  release(): void;
}

/** Prepare protected preview streaming; other web APIs use an authenticated memory file. */
export async function loadAuthenticatedVideo(
  uri: string,
  token: string,
  signal: AbortSignal,
): Promise<BrowserVideoResource> {
  const address = new URL(uri);
  const previewVideo =
    address.protocol === "https:" &&
    /^\/p\/[a-f0-9]{48}\/api\/v1\/(?:recruiter\/(?:candidates|applications)|candidate\/video-cvs)\/[a-f0-9-]{36}\/video$/.test(
      address.pathname,
    );
  if (previewVideo) {
    const prepared = await fetch(uri, {
      method: "HEAD",
      headers: {
        Authorization: "Bearer " + token,
        Range: "bytes=0-0",
        "X-ChooFCV-Video-Session": "1",
      },
      signal,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
    });
    if (!prepared.ok) throw new Error("Video request failed: " + prepared.status);
    if (prepared.headers.get("X-ChooFCV-Video-Session") === "ready") {
      if (signal.aborted) throw new Error("Video request cancelled");
      let sourceUri: string | null = uri;
      return {
        get uri() {
          return sourceUri;
        },
        release() {
          sourceUri = null;
        },
      };
    }
  }
  const response = await fetch(uri, {
    headers: { Authorization: "Bearer " + token },
    signal,
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
  });
  if (!response.ok) throw new Error("Video request failed: " + response.status);
  const blob = await response.blob();
  if (blob.size === 0 || !blob.type.startsWith("video/")) {
    throw new Error("Invalid video response");
  }
  if (signal.aborted) throw new Error("Video request cancelled");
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

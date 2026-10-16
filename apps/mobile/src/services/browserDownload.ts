export function safeDownloadName(name: string): string {
  return (
    Array.from(name, (char) => (char.charCodeAt(0) < 32 ? "_" : char))
      .join("")
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/^\.+/, "_")
      .slice(0, 180) || "document"
  );
}
/** Bearer token remains in the header; download URLs never contain a session credential. */
export async function fetchPrivateBlob(
  url: string,
  token: string,
  fetcher: typeof fetch = fetch,
): Promise<Blob> {
  const response = await fetcher(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Private download failed (${response.status})`);
  return response.blob();
}
export async function downloadPrivateFile(
  url: string,
  token: string,
  filename: string,
): Promise<boolean> {
  if (typeof document === "undefined") return false;
  const blob = await fetchPrivateBlob(url, token);
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = safeDownloadName(filename);
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    // Leave time for the browser to begin saving before releasing the private buffer.
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
  return true;
}

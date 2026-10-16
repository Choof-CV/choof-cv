import { useEffect, useState, type ReactNode } from "react";
import { Image, Platform, View, type ImageProps } from "react-native";
/** Browser images cannot send Authorization themselves; keep authenticated content in a revocable blob. */
export function PrivateImage({
  source,
  fallback,
  ...props
}: ImageProps & { fallback?: ReactNode }) {
  const uri =
    typeof source === "object" && source && !Array.isArray(source) && "uri" in source
      ? source.uri
      : undefined;
  const authorization =
    typeof source === "object" && source && !Array.isArray(source) && "headers" in source
      ? source.headers?.Authorization
      : undefined;
  const privateBrowser = Platform.OS === "web" && !!uri && !!authorization;
  const [loaded, setLoaded] = useState<{ uri: string; authorization: string; blob: string } | null>(
    null,
  );
  useEffect(() => {
    if (!privateBrowser || !uri || !authorization) return;
    let active = true;
    let blobUrl: string | undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
    void fetch(uri, {
      headers: { Authorization: authorization },
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error("Private image unavailable");
        const blob = await response.blob();
        if (!blob.type.startsWith("image/")) throw new Error("Invalid image");
        if (!active) return;
        blobUrl = URL.createObjectURL(blob);
        setLoaded({ uri, authorization, blob: blobUrl });
      })
      .catch(() => undefined)
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      controller.abort();
      clearTimeout(timer);
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [uri, authorization, privateBrowser]);
  if (!privateBrowser) return <Image source={source} {...props} />;
  if (!loaded || loaded.uri !== uri || loaded.authorization !== authorization)
    return fallback ?? <View style={props.style} />;
  return <Image source={{ uri: loaded.blob }} {...props} />;
}

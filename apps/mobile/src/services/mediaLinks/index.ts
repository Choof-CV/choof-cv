import { apiClient } from "../api/index.ts";
import { expectShape } from "../api/shape.ts";
import { createMediaLinks, type IssuedLink } from "./mediaLinks.ts";

export { createMediaLinks, MEDIA_LINK_BATCH, type MediaLinks } from "./mediaLinks.ts";

function isLinksResponse(value: unknown): value is { links: IssuedLink[] } {
  const links = (value as { links?: unknown } | null)?.links;
  return (
    Array.isArray(links) &&
    links.every(
      (link: unknown) =>
        typeof link === "object" &&
        link !== null &&
        typeof (link as IssuedLink).path === "string" &&
        typeof (link as IssuedLink).url === "string" &&
        (link as IssuedLink).url.startsWith("/v1/") &&
        typeof (link as IssuedLink).expiresAt === "string",
    )
  );
}

/** Liens de fichiers privés de l'application (même adresse d'API que le reste). */
export const mediaLinks = createMediaLinks({
  baseUrl: apiClient.baseUrl,
  request: async (token, paths) =>
    expectShape(await apiClient.post("/v1/media-links", { paths }, { token }), isLinksResponse),
});

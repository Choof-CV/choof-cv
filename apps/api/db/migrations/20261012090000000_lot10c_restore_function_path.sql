-- Up Migration
-- pg_restore intentionally uses an empty session search_path. This SQL check function calls
-- a public helper by its unqualified name; without a function-local path, restoring company
-- rows fails during COPY even though both functions have already been restored.
-- Pin the resolution context instead of disabling constraints or weakening validation.
ALTER FUNCTION public.https_urls_are_valid(text[]) SET search_path = pg_catalog, public;

-- Down Migration
-- Reinstates the previous behavior (including its known pg_restore limitation).
ALTER FUNCTION public.https_urls_are_valid(text[]) RESET search_path;

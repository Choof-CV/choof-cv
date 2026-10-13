-- Local development data for the company city picker; not a production migration.
-- GeoNames, CC BY 4.0; consulted 2026-10-06:
-- https://www.geonames.org/2553604/casablanca.html (city coordinates)
-- https://www.geonames.org/11281879/casablanca-settat.html (parent region)
-- Idempotent: existing reference records and their IDs are preserved.
BEGIN;
INSERT INTO regions (code, label_fr, label_ar)
VALUES ('GEONAMES_11281879', 'Casablanca-Settat', 'الدار البيضاء-سطات')
ON CONFLICT (code) DO NOTHING;

INSERT INTO cities (code, label_fr, label_ar, region_id, latitude, longitude)
SELECT 'GEONAMES_2553604', 'Casablanca', 'الدار البيضاء', r.id, 33.58831, -7.61138
FROM regions r WHERE r.code = 'GEONAMES_11281879'
ON CONFLICT (code) DO NOTHING;
COMMIT;

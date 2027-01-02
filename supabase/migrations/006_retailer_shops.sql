-- How each retailer's own shop looks. Run after 005_order_stock.sql. It adds one table and changes nothing that exists.
-- The app works without it: shops then show the retailer's name and the standard colours. To undo it: DROP TABLE public.retailer_shops;
BEGIN;

CREATE TABLE public.retailer_shops (
  retailer_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  about text NOT NULL DEFAULT '' CHECK (char_length(about) <= 200),
  color text NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  -- Photos only: an SVG could run scripts. The app makes them small before saving.
  logo text CHECK (char_length(logo) <= 400000 AND left(logo, 30) ~ '^data:image/(png|jpeg|webp);base64,'),
  cover text CHECK (char_length(cover) <= 900000 AND left(cover, 30) ~ '^data:image/(png|jpeg|webp);base64,'),
  -- Part of each photo's address, so a new photo shows at once and an old one can be kept by browsers.
  logo_version text GENERATED ALWAYS AS (md5(logo)) STORED,
  cover_version text GENERATED ALWAYS AS (md5(cover)) STORED,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.retailer_shops ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.retailer_shops FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.retailer_shops TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

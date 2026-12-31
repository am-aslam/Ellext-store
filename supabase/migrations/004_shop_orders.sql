-- Shop orders, created by staff from a customer's WhatsApp message. Run after 003_inbox_pings.sql.
-- Only the server's service role can use this table. There are no public policies on purpose:
-- the Next.js server checks the staff login, or the order number and phone number on the public tracking page.
BEGIN;

CREATE TABLE public.shop_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigint GENERATED ALWAYS AS IDENTITY (START WITH 1001) UNIQUE,
  conversation_id uuid REFERENCES public.wa_conversations(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.wa_messages(id) ON DELETE SET NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 100),
  customer_phone text NOT NULL CHECK (customer_phone ~ '^[0-9]{10,15}$'),
  customer_address text NOT NULL CHECK (char_length(customer_address) BETWEEN 1 AND 500),
  -- Copied when the order is created, so later product edits never change it.
  items jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) > 0),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'packed', 'shipped', 'delivered', 'cancelled')),
  history jsonb NOT NULL CHECK (jsonb_typeof(history) = 'array' AND jsonb_array_length(history) > 0),
  courier text CHECK (courier IN ('bluedart', 'dtdc', 'indiapost')),
  tracking_id text CHECK (tracking_id ~ '^[A-Z0-9-]{6,30}$'),
  -- Empty until any staff member opens the order. The menu count uses this.
  opened_at timestamptz,
  -- Who created it and confirmed the payment.
  staff_id text NOT NULL,
  staff_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('shipped', 'delivered') OR (courier IS NOT NULL AND tracking_id IS NOT NULL))
);
-- One order per message, even when two staff press the button together. A cancelled order can be created again.
CREATE UNIQUE INDEX shop_orders_message_idx ON public.shop_orders (message_id) WHERE status <> 'cancelled';
CREATE INDEX shop_orders_conversation_idx ON public.shop_orders (conversation_id);
CREATE INDEX shop_orders_unopened_idx ON public.shop_orders (id) WHERE opened_at IS NULL;

ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_orders FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON SEQUENCE public.shop_orders_number_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.shop_orders TO service_role;

-- The same empty "something changed" ping as the inbox.
CREATE TRIGGER shop_orders_ping AFTER INSERT OR UPDATE ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.wa_ping();

NOTIFY pgrst, 'reload schema';
COMMIT;

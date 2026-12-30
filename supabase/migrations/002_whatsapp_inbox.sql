-- WhatsApp inbox: customers, conversations and text messages.
-- Only the server's service role can use these tables and functions. There are no public policies on purpose:
-- the Next.js server checks the staff login first.
BEGIN;

CREATE TABLE public.wa_customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Meta's ID for this person at this business. The phone is missing when Meta hides it.
  wa_user_id text UNIQUE,
  phone text CHECK (phone ~ '^[0-9]{5,20}$'),
  name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (wa_user_id IS NOT NULL OR phone IS NOT NULL)
);
CREATE UNIQUE INDEX wa_customers_phone_only_idx ON public.wa_customers (phone) WHERE wa_user_id IS NULL;

CREATE TABLE public.wa_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL UNIQUE REFERENCES public.wa_customers(id) ON DELETE CASCADE,
  -- Opens the 24-hour reply window.
  last_customer_message_at timestamptz,
  last_message_at timestamptz NOT NULL,
  -- Shared by all staff.
  staff_read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wa_conversations_recent_idx ON public.wa_conversations (last_message_at DESC);

CREATE TABLE public.wa_messages (
  -- For replies this ID is made in the browser, so sending the same reply twice saves it once.
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.wa_conversations(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('in', 'out')),
  type text NOT NULL,
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 65536),
  sent_at timestamptz NOT NULL,
  -- When we saved it. Unread counts use this, because Meta can deliver a message late.
  created_at timestamptz NOT NULL DEFAULT now(),
  wa_message_id text UNIQUE,
  status text CHECK (status IN ('sending', 'unconfirmed', 'sent', 'delivered', 'read', 'failed')),
  error_code integer,
  staff_id text,
  staff_name text,
  CHECK (CASE direction
    WHEN 'in' THEN wa_message_id IS NOT NULL AND status IS NULL
    ELSE status IS NOT NULL AND staff_id IS NOT NULL END)
);
CREATE INDEX wa_messages_thread_idx ON public.wa_messages (conversation_id, sent_at DESC);
CREATE INDEX wa_messages_unread_idx ON public.wa_messages (conversation_id, created_at) WHERE direction = 'in';

ALTER TABLE public.wa_customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_messages ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wa_customers, public.wa_conversations, public.wa_messages FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE ON public.wa_customers, public.wa_conversations, public.wa_messages TO service_role;

-- Saves everything in one webhook call, or nothing. Returns the WhatsApp IDs of messages that were new.
CREATE FUNCTION public.wa_save_webhook(p_messages jsonb, p_statuses jsonb) RETURNS text[]
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  item record;
  v_customer uuid;
  v_conversation uuid;
  v_latest timestamptz;
  v_sent_at timestamptz;
  v_saved text[] := '{}';
BEGIN
  -- shortcut: one webhook save at a time, so two first messages cannot create the same customer twice. Lock per customer if this gets slow.
  PERFORM pg_catalog.pg_advisory_xact_lock(7241002);

  FOR item IN SELECT * FROM jsonb_to_recordset(p_messages)
    AS m(wa_message_id text, wa_user_id text, phone text, name text, type text, body text, sent_at timestamptz)
  LOOP
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.wa_messages WHERE wa_message_id = item.wa_message_id);
    -- A wrong clock must never hold the reply window open for longer than 24 hours.
    v_sent_at := least(item.sent_at, now());

    v_customer := NULL;
    IF item.wa_user_id IS NOT NULL THEN
      SELECT id INTO v_customer FROM public.wa_customers WHERE wa_user_id = item.wa_user_id;
      IF v_customer IS NULL AND item.phone IS NOT NULL THEN
        UPDATE public.wa_customers SET wa_user_id = item.wa_user_id
          WHERE phone = item.phone AND wa_user_id IS NULL RETURNING id INTO v_customer;
      END IF;
    ELSE
      SELECT c.id INTO v_customer FROM public.wa_customers c LEFT JOIN public.wa_conversations v ON v.customer_id = c.id
        WHERE c.phone = item.phone ORDER BY v.last_customer_message_at DESC NULLS LAST LIMIT 1;
    END IF;
    IF v_customer IS NULL THEN
      INSERT INTO public.wa_customers (wa_user_id, phone, name) VALUES (item.wa_user_id, item.phone, coalesce(item.name, ''))
        RETURNING id INTO v_customer;
    END IF;

    INSERT INTO public.wa_conversations AS v (customer_id, last_message_at) VALUES (v_customer, v_sent_at)
      ON CONFLICT (customer_id) DO UPDATE SET last_message_at = greatest(v.last_message_at, excluded.last_message_at)
      RETURNING v.id, v.last_customer_message_at INTO v_conversation, v_latest;

    -- A message delivered late must not bring back an old name or phone, or shorten the window.
    IF v_latest IS NULL OR v_sent_at >= v_latest THEN
      UPDATE public.wa_customers SET name = coalesce(nullif(item.name, ''), name),
        phone = CASE WHEN wa_user_id IS NULL THEN phone ELSE item.phone END WHERE id = v_customer;
      UPDATE public.wa_conversations SET last_customer_message_at = v_sent_at WHERE id = v_conversation;
    END IF;

    INSERT INTO public.wa_messages (conversation_id, direction, type, body, sent_at, created_at, wa_message_id)
      VALUES (v_conversation, 'in', item.type, coalesce(item.body, ''), v_sent_at, clock_timestamp(), item.wa_message_id);
    v_saved := v_saved || item.wa_message_id;
  END LOOP;

  FOR item IN SELECT * FROM jsonb_to_recordset(p_statuses)
    AS s(wa_message_id text, message_id uuid, status text, error_code integer)
  LOOP
    -- message_id is our own ID, sent back by Meta. It matches a reply even when the send call never answered.
    UPDATE public.wa_messages m SET status = item.status, error_code = item.error_code,
        wa_message_id = coalesce(m.wa_message_id, item.wa_message_id)
      WHERE m.direction = 'out' AND (m.wa_message_id = item.wa_message_id OR (m.wa_message_id IS NULL AND m.id = item.message_id))
        AND CASE item.status
          WHEN 'sent' THEN m.status IN ('sending', 'unconfirmed')
          WHEN 'delivered' THEN m.status IN ('sending', 'unconfirmed', 'sent')
          WHEN 'read' THEN m.status IN ('sending', 'unconfirmed', 'sent', 'delivered')
          WHEN 'failed' THEN m.status IN ('sending', 'unconfirmed', 'sent')
          ELSE false END;
  END LOOP;
  RETURN v_saved;
END $$;

-- Checks the 24-hour rule and saves the reply in one step, before anything is sent.
CREATE FUNCTION public.wa_start_reply(p_conversation_id uuid, p_message_id uuid, p_body text, p_staff_id text, p_staff_name text)
RETURNS TABLE (outcome text, phone text, wa_user_id text, status text)
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  v_last timestamptz;
  v_customer uuid;
  v_status text;
  v_now timestamptz;
BEGIN
  SELECT v.last_customer_message_at, v.customer_id INTO v_last, v_customer
    FROM public.wa_conversations v WHERE v.id = p_conversation_id FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found'::text, NULL::text, NULL::text, NULL::text; RETURN; END IF;

  SELECT m.status INTO v_status FROM public.wa_messages m WHERE m.id = p_message_id;
  IF FOUND THEN RETURN QUERY SELECT 'duplicate'::text, NULL::text, NULL::text, v_status; RETURN; END IF;

  -- Read the clock after the row lock, because waiting for it takes time.
  v_now := clock_timestamp();
  IF v_last IS NULL OR v_now >= v_last + interval '24 hours' THEN
    RETURN QUERY SELECT 'window_closed'::text, NULL::text, NULL::text, NULL::text; RETURN;
  END IF;

  INSERT INTO public.wa_messages (id, conversation_id, direction, type, body, sent_at, status, staff_id, staff_name)
    VALUES (p_message_id, p_conversation_id, 'out', 'text', p_body, v_now, 'sending', p_staff_id, p_staff_name);
  UPDATE public.wa_conversations SET last_message_at = greatest(last_message_at, v_now) WHERE id = p_conversation_id;
  RETURN QUERY SELECT 'ready'::text, c.phone, c.wa_user_id, 'sending'::text FROM public.wa_customers c WHERE c.id = v_customer;
END $$;

-- Records what the Cloud API answered. A delivery update may already have arrived, so it never moves the status back.
CREATE FUNCTION public.wa_finish_reply(p_message_id uuid, p_status text, p_wa_message_id text, p_error_code integer) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.wa_messages SET wa_message_id = coalesce(wa_message_id, p_wa_message_id),
    error_code = CASE WHEN status = 'sending' THEN p_error_code ELSE error_code END,
    status = CASE WHEN status = 'sending' THEN p_status ELSE status END
  WHERE id = p_message_id AND direction = 'out';
$$;

-- Marks a chat read up to the message on screen, so one that arrives meanwhile stays unread.
CREATE FUNCTION public.wa_mark_read(p_conversation_id uuid, p_message_id uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = '' AS $$
  UPDATE public.wa_conversations v SET staff_read_at = greatest(v.staff_read_at, m.created_at)
    FROM public.wa_messages m WHERE v.id = p_conversation_id AND m.id = p_message_id AND m.conversation_id = v.id;
$$;

-- shortcut: the 200 most recent chats. Add paging when there are more.
CREATE FUNCTION public.wa_list_conversations() RETURNS TABLE (
  id uuid, customer_id uuid, name text, phone text, last_customer_message_at timestamptz, unread integer,
  last_direction text, last_type text, last_body text, last_sent_at timestamptz)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT v.id, c.id, c.name, c.phone, v.last_customer_message_at,
    (SELECT count(*)::integer FROM public.wa_messages u
      WHERE u.conversation_id = v.id AND u.direction = 'in' AND u.created_at > coalesce(v.staff_read_at, '-infinity')),
    m.direction, m.type, left(m.body, 200), m.sent_at
  FROM public.wa_conversations v
  JOIN public.wa_customers c ON c.id = v.customer_id
  CROSS JOIN LATERAL (SELECT * FROM public.wa_messages x WHERE x.conversation_id = v.id ORDER BY x.sent_at DESC, x.created_at DESC, x.id DESC LIMIT 1) m
  ORDER BY v.last_message_at DESC LIMIT 200;
$$;

REVOKE ALL ON FUNCTION public.wa_save_webhook(jsonb, jsonb), public.wa_start_reply(uuid, uuid, text, text, text),
  public.wa_finish_reply(uuid, text, text, integer), public.wa_mark_read(uuid, uuid), public.wa_list_conversations()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wa_save_webhook(jsonb, jsonb), public.wa_start_reply(uuid, uuid, text, text, text),
  public.wa_finish_reply(uuid, text, text, integer), public.wa_mark_read(uuid, uuid), public.wa_list_conversations()
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

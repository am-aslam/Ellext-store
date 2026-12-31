-- Instant inbox updates: an empty "something changed" ping on a private Realtime channel. Run after 002_whatsapp_inbox.sql.
-- The ping holds no customer data. The browser reads the change through the server, which checks the staff login.
BEGIN;

-- Runs as the owner, because the server's role may not write to Realtime itself.
CREATE FUNCTION public.wa_ping() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM realtime.send('{}'::jsonb, 'changed', 'staff-inbox', true);
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A Realtime problem must never stop a message from being saved. The inbox also checks by itself.
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.wa_ping() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER wa_messages_ping_new AFTER INSERT ON public.wa_messages
  FOR EACH ROW EXECUTE FUNCTION public.wa_ping();
CREATE TRIGGER wa_messages_ping_status AFTER UPDATE ON public.wa_messages
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status) EXECUTE FUNCTION public.wa_ping();
CREATE TRIGGER wa_conversations_ping_read AFTER UPDATE ON public.wa_conversations
  FOR EACH ROW WHEN (OLD.staff_read_at IS DISTINCT FROM NEW.staff_read_at) EXECUTE FUNCTION public.wa_ping();

-- Staff may listen to this one channel. There is no INSERT policy, so no browser can send pings.
CREATE POLICY "Staff can listen to inbox pings" ON realtime.messages FOR SELECT TO authenticated
  USING (
    extension = 'broadcast'
    AND (SELECT realtime.topic()) = 'staff-inbox'
    AND ((SELECT auth.jwt()) -> 'app_metadata' ->> 'role') IN ('admin', 'super_admin')
  );

COMMIT;

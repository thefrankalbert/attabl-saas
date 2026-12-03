-- Rappels de fin d'essai: liberer un creneau reserve quand l'envoi a ete
-- REFUSE net par le prestataire (rien n'est parti), pour que le passage
-- suivant le retente. Contraire exact de claim_activation_event: la cle est
-- retiree de la ligne VIVANTE (operateur jsonb `-`), les autres sont gardees.
-- Additive: aucune ligne existante n'est touchee.
-- Renvoie TRUE si une cle a ete retiree.

CREATE OR REPLACE FUNCTION public.release_activation_event(p_tenant_id UUID, p_event_key TEXT)
RETURNS BOOLEAN AS $$
DECLARE
  v_rows INT;
BEGIN
  UPDATE tenants
  SET activation_events = coalesce(activation_events, '{}'::JSONB) - p_event_key
  WHERE id = p_tenant_id
    AND (activation_events->>p_event_key) IS NOT NULL;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows > 0;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

-- Meme regle que claim_activation_event: service_role seul (SECURITY DEFINER
-- contourne la RLS, ni anon ni authenticated ne doivent pouvoir l'appeler).
REVOKE EXECUTE ON FUNCTION public.release_activation_event(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_activation_event(uuid, text) TO service_role;

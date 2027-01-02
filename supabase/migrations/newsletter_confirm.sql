-- Newsletter : inscription confirmée par e-mail.
-- À exécuter dans l'éditeur SQL de Supabase, après products.sql. Peut être relancé sans risque.
-- La table ne contient plus que les demandes en attente : après le clic de confirmation,
-- l'adresse passe dans la liste Brevo et quitte la base.

-- Les demandes non confirmées sont effacées après 7 jours. Les adresses déjà présentes n'ont
-- pas de date ici : elles restent dans la table tant qu'un admin ne les supprime pas.
ALTER TABLE public.newsletter_subscribers ADD COLUMN IF NOT EXISTS requested_at timestamptz;
ALTER TABLE public.newsletter_subscribers ALTER COLUMN requested_at SET DEFAULT now();

-- L'inscription passe par la fonction serveur, qui envoie l'e-mail de confirmation.
DROP POLICY IF EXISTS "allow_public_insert" ON public.newsletter_subscribers;
REVOKE INSERT ON public.newsletter_subscribers FROM anon, authenticated;
REVOKE INSERT (email, locale) ON public.newsletter_subscribers FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.newsletter_subscribers TO service_role;

-- Chaque demande envoie un e-mail. Au plus 20 par heure et 60 par jour, pour qu'un robot
-- n'épuise pas les envois du jour, dont dépendent les e-mails de commande.
CREATE OR REPLACE FUNCTION public.limit_newsletter_signups() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('newsletter_signups'));
  IF (SELECT count(*) FILTER (WHERE subscribed_at > now() - interval '1 hour') >= 20 OR count(*) >= 60
      FROM public.newsletter_subscribers WHERE subscribed_at > now() - interval '1 day') THEN
    RAISE EXCEPTION 'newsletter_rate_limit';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.limit_newsletter_signups() FROM PUBLIC, anon, authenticated;

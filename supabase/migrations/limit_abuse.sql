-- Limite les abus : inscriptions et commandes en masse.
-- À exécuter dans l'éditeur SQL de Supabase. Peut être relancé sans risque.
-- Ces limites sont dans la base, car un robot peut lui parler sans passer par le site.

-- 1. Newsletter --------------------------------------------------------------

-- Un visiteur ne peut écrire que son adresse et sa langue.
REVOKE ALL ON public.newsletter_subscribers FROM anon, authenticated;
GRANT INSERT (email, locale) ON public.newsletter_subscribers TO anon, authenticated;
GRANT SELECT, DELETE ON public.newsletter_subscribers TO authenticated; -- filtré par les policies admin

-- NOT VALID : les anciennes lignes ne sont pas revérifiées.
ALTER TABLE public.newsletter_subscribers DROP CONSTRAINT IF EXISTS newsletter_email_format;
ALTER TABLE public.newsletter_subscribers ADD CONSTRAINT newsletter_email_format
  CHECK (length(email) <= 254 AND email ~ '^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$') NOT VALID;

-- Au plus 60 inscriptions par heure, tous visiteurs confondus.
CREATE OR REPLACE FUNCTION public.limit_newsletter_signups() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('newsletter_signups'));
  IF (SELECT count(*) FROM public.newsletter_subscribers
      WHERE subscribed_at > now() - interval '1 hour') >= 60 THEN
    RAISE EXCEPTION 'newsletter_rate_limit';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.limit_newsletter_signups() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS limit_newsletter_signups ON public.newsletter_subscribers;
CREATE TRIGGER limit_newsletter_signups BEFORE INSERT ON public.newsletter_subscribers
  FOR EACH ROW EXECUTE FUNCTION public.limit_newsletter_signups();

-- 2. Commandes ---------------------------------------------------------------

-- Au plus 5 nouvelles commandes par compte en 24 heures. Sans cette limite, un seul
-- compte pourrait réserver tout le stock sans payer.
CREATE OR REPLACE FUNCTION public.limit_orders_per_account() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  -- La fonction serveur modifie aussi une commande existante par « upsert »
  IF EXISTS (SELECT 1 FROM public.kv_store_eb0bde5e WHERE key = NEW.key) THEN
    RETURN NEW;
  END IF;

  -- Une demande à la fois par compte, pour que des envois simultanés soient bien comptés
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('orders:' || (NEW.value ->> 'userId')));
  IF (SELECT count(*) FROM public.kv_store_eb0bde5e
      WHERE key LIKE 'order:%'
        AND value ->> 'userId' = NEW.value ->> 'userId'
        AND value ->> 'createdAt' > to_char(now() AT TIME ZONE 'UTC' - interval '24 hours', 'YYYY-MM-DD"T"HH24:MI:SS')
     ) >= 5 THEN
    RAISE EXCEPTION 'order_rate_limit';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS limit_orders_per_account ON public.kv_store_eb0bde5e;
CREATE TRIGGER limit_orders_per_account BEFORE INSERT ON public.kv_store_eb0bde5e
  FOR EACH ROW WHEN (NEW.key LIKE 'order:%') EXECUTE FUNCTION public.limit_orders_per_account();

-- 3. Avis --------------------------------------------------------------------

-- Au plus 10 avis par heure, tous visiteurs confondus, et des textes courts.
-- La table des avis a été créée à la main : elle peut manquer sur une copie du projet.
CREATE OR REPLACE FUNCTION public.limit_reviews() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF length(NEW.name) > 100 OR length(NEW.comment) > 1000 THEN
    RAISE EXCEPTION 'review_too_long';
  END IF;
  NEW.created_at := now();
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('reviews'));
  IF (SELECT count(*) FROM public.reviews WHERE created_at > now() - interval '1 hour') >= 10 THEN
    RAISE EXCEPTION 'review_rate_limit';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.limit_reviews() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.reviews') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS limit_reviews ON public.reviews;
    CREATE TRIGGER limit_reviews BEFORE INSERT ON public.reviews
      FOR EACH ROW EXECUTE FUNCTION public.limit_reviews();
  END IF;
END;
$$;

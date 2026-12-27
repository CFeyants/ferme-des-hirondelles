-- Stock réservé et liaison avec la caisse Loyverse.
-- À exécuter dans l'éditeur SQL de Supabase, après products.sql.
-- Peut être relancé sans risque.
--
-- products.stock_quantity reste le stock proposé aux clients.
--  * Produit sans lien avec la caisse : il se saisit à la main et baisse à la commande.
--  * Produit relié : il est calculé, jamais saisi.
--      stock du site = dernier stock lu dans la caisse - marge - commandes que la caisse ignore encore

-- 1. Tables ------------------------------------------------------------------

-- Une seule ligne de réglages. Le site ne modifie la caisse qu'en mode « site ».
CREATE TABLE IF NOT EXISTS public.till_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- caisse : le site lit seulement, le ticket de caisse fait baisser le stock au retrait
  -- essai  : pareil, et le site note ce qu'il aurait modifié
  -- site   : le site baisse le stock de la caisse quand la commande est préparée
  mode text NOT NULL DEFAULT 'caisse' CHECK (mode IN ('caisse', 'essai', 'site')),
  max_change numeric(9, 3) NOT NULL DEFAULT 50 CHECK (max_change > 0), -- au-delà, un humain vérifie
  last_sync_at timestamptz,
  last_error text
);
INSERT INTO public.till_settings DEFAULT VALUES ON CONFLICT DO NOTHING;

-- Le miroir : ce que la caisse a répondu à la dernière lecture.
CREATE TABLE IF NOT EXISTS public.till_links (
  product_id text PRIMARY KEY REFERENCES public.products (id) ON DELETE CASCADE,
  variant_id text NOT NULL,
  store_id text NOT NULL,
  margin numeric(9, 3) NOT NULL DEFAULT 0 CHECK (margin >= 0), -- quantité gardée pour le magasin
  till_stock numeric(10, 3) NOT NULL DEFAULT 0, -- négatif possible dans Loyverse
  till_updated_at timestamptz,
  seen_at timestamptz,
  UNIQUE (variant_id, store_id)
);

-- Ce que chaque commande retient du stock.
CREATE TABLE IF NOT EXISTS public.order_stock (
  order_id text NOT NULL,
  product_id text NOT NULL,
  quantity numeric(9, 3) NOT NULL CHECK (quantity > 0),
  state text NOT NULL DEFAULT 'reserved' CHECK (state IN ('reserved', 'prepared', 'collected', 'released')),
  by_site boolean NOT NULL DEFAULT false, -- la sortie passe par le site, pas par un ticket de caisse
  PRIMARY KEY (order_id, product_id)
);
CREATE INDEX IF NOT EXISTS order_stock_product ON public.order_stock (product_id);

-- Historique de toutes les modifications demandées à la caisse.
CREATE TABLE IF NOT EXISTS public.till_movements (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text NOT NULL,
  product_id text NOT NULL,
  change numeric(9, 3) NOT NULL CHECK (change <> 0), -- négatif : sortie, positif : retour
  -- review : résultat incertain, plus rien n'est envoyé pour ce produit avant une décision humaine
  status text NOT NULL CHECK (status IN ('pending', 'sending', 'sent', 'void', 'simulated', 'review')),
  stock_before numeric(10, 3),
  stock_after numeric(10, 3),
  alert text, -- rempli quand quelqu'un doit vérifier le stock réel
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS till_movements_product ON public.till_movements (product_id, status);
CREATE INDEX IF NOT EXISTS till_movements_order ON public.till_movements (order_id, product_id);

-- Les admins consultent, seule la fonction serveur écrit.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['till_settings', 'till_links', 'order_stock', 'till_movements'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('DROP POLICY IF EXISTS "%s_admin_select" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "%s_admin_select" ON public.%I FOR SELECT TO authenticated USING ((SELECT public.is_site_admin()))', t, t);
  END LOOP;
END;
$$;

-- 2. Calcul du stock proposé -------------------------------------------------

-- Recalcule le stock d'un produit relié. Sans effet sur les autres.
CREATE OR REPLACE FUNCTION public.refresh_till_product(p_product_id text) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  -- Le verrou d'abord : le calcul qui suit voit alors toutes les commandes déjà enregistrées
  PERFORM 1 FROM public.products WHERE id = p_product_id FOR UPDATE;
  UPDATE public.products p
  SET stock_quantity = greatest(0, l.till_stock - l.margin
    - coalesce((SELECT sum(o.quantity) FROM public.order_stock o
        WHERE o.product_id = p.id
          AND (o.state IN ('reserved', 'prepared') OR (o.state = 'collected' AND o.by_site))), 0)
    -- Ce qui est déjà sorti de la caisse ne doit pas être compté deux fois
    - coalesce((SELECT sum(m.change) FROM public.till_movements m
        WHERE m.product_id = p.id AND m.status = 'sent'), 0))
  FROM public.till_links l
  WHERE p.id = p_product_id AND l.product_id = p.id;
END;
$$;

-- Le stock d'un produit relié ne se saisit pas : la prochaine lecture effacerait la saisie.
CREATE OR REPLACE FUNCTION public.protect_till_stock() RETURNS trigger
  LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF current_user = 'authenticated' AND NEW.stock_quantity <> OLD.stock_quantity
    AND EXISTS (SELECT 1 FROM public.till_links WHERE product_id = OLD.id) THEN
    RAISE EXCEPTION 'stock_managed_by_till';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS protect_till_stock ON public.products;
CREATE TRIGGER protect_till_stock BEFORE UPDATE OF stock_quantity ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.protect_till_stock();

-- Relie un produit à un article de la caisse. Son stock vaut 0 jusqu'à la première lecture.
CREATE OR REPLACE FUNCTION public.link_till_product(
  p_product_id text, p_variant_id text, p_store_id text, p_margin numeric DEFAULT 0
) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.till_movements
    WHERE product_id = p_product_id AND status IN ('pending', 'sending', 'review')) THEN
    RAISE EXCEPTION 'unfinished_movements:%', p_product_id;
  END IF;
  DELETE FROM public.till_links WHERE product_id = p_product_id;
  INSERT INTO public.till_links (product_id, variant_id, store_id, margin)
    VALUES (p_product_id, p_variant_id, p_store_id, p_margin);
  PERFORM public.refresh_till_product(p_product_id);
END;
$$;

-- 3. Commandes ---------------------------------------------------------------

-- Enregistre une commande et réserve ses produits, tout ou rien.
CREATE OR REPLACE FUNCTION public.create_order(p_order jsonb) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  item record;
BEGIN
  -- Toujours dans le même ordre, pour que deux commandes simultanées ne se bloquent pas
  FOR item IN
    SELECT i.id, i.quantity FROM jsonb_to_recordset(p_order -> 'items') AS i(id text, quantity numeric) ORDER BY i.id
  LOOP
    UPDATE public.products p
      SET stock_quantity = p.stock_quantity - item.quantity
      WHERE p.id = item.id AND p.on_sale AND item.quantity > 0 AND p.stock_quantity >= item.quantity
        AND (p.unit = 'kg' OR item.quantity = trunc(item.quantity));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'insufficient_stock:%', item.id;
    END IF;
    INSERT INTO public.order_stock (order_id, product_id, quantity)
      VALUES (p_order ->> 'id', item.id, item.quantity);
  END LOOP;
  INSERT INTO public.kv_store_eb0bde5e (key, value) VALUES ('order:' || (p_order ->> 'id'), p_order);
END;
$$;

-- Fait suivre au stock l'état d'une commande. Répéter le même état ne change rien.
CREATE OR REPLACE FUNCTION public.set_order_stock_state(p_order_id text, p_state text) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  line record;
  linked boolean;
  current_mode text;
  wants_out boolean := p_state IN ('prepared', 'collected');
  net numeric;
BEGIN
  SELECT mode INTO current_mode FROM public.till_settings;
  FOR line IN
    SELECT * FROM public.order_stock WHERE order_id = p_order_id AND state <> p_state ORDER BY product_id
  LOOP
    PERFORM 1 FROM public.products WHERE id = line.product_id FOR UPDATE;
    linked := EXISTS (SELECT 1 FROM public.till_links WHERE product_id = line.product_id);

    IF NOT linked THEN
      -- Le stock a été retiré à la commande : seule une annulation le rend
      IF p_state = 'released' THEN
        UPDATE public.products SET stock_quantity = stock_quantity + line.quantity WHERE id = line.product_id;
      END IF;
    ELSE
      -- Vraies modifications demandées à la caisse pour cette ligne
      SELECT coalesce(sum(change), 0) INTO net FROM public.till_movements
        WHERE order_id = p_order_id AND product_id = line.product_id
          AND status IN ('pending', 'sending', 'sent', 'review');
      IF wants_out AND net = 0 AND current_mode = 'site' THEN
        INSERT INTO public.till_movements (order_id, product_id, change, status)
          VALUES (p_order_id, line.product_id, -line.quantity, 'pending');
        line.by_site := true;
      ELSIF NOT wants_out AND net < 0 THEN
        -- Pas encore envoyée : la sortie est simplement retirée de la file
        UPDATE public.till_movements SET status = 'void', updated_at = now()
          WHERE order_id = p_order_id AND product_id = line.product_id AND status = 'pending' AND change < 0;
        IF NOT FOUND THEN
          INSERT INTO public.till_movements (order_id, product_id, change, status)
            VALUES (p_order_id, line.product_id, -net, 'pending');
        END IF;
        line.by_site := false;
      END IF;

      -- Mode essai : le même historique, sans jamais rien envoyer
      IF current_mode = 'essai' AND net = 0 THEN
        SELECT coalesce(sum(change), 0) INTO net FROM public.till_movements
          WHERE order_id = p_order_id AND product_id = line.product_id AND status = 'simulated';
        IF wants_out <> (net < 0) THEN
          INSERT INTO public.till_movements (order_id, product_id, change, status)
            VALUES (p_order_id, line.product_id, CASE WHEN wants_out THEN -line.quantity ELSE -net END, 'simulated');
        END IF;
      END IF;
    END IF;

    UPDATE public.order_stock SET state = p_state, by_site = line.by_site
      WHERE order_id = p_order_id AND product_id = line.product_id;
    PERFORM public.refresh_till_product(line.product_id);
  END LOOP;
END;
$$;

-- Modifie une commande et son stock ensemble. Renvoie null si elle n'existe pas.
CREATE OR REPLACE FUNCTION public.update_order(p_order_id text, p_update jsonb) RETURNS jsonb
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  o jsonb;
BEGIN
  SELECT value INTO o FROM public.kv_store_eb0bde5e WHERE key = 'order:' || p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF o ->> 'status' = 'cancelled' THEN
    RAISE EXCEPTION 'order_cancelled';
  END IF;
  o := o || p_update;
  UPDATE public.kv_store_eb0bde5e SET value = o WHERE key = 'order:' || p_order_id;
  PERFORM public.set_order_stock_state(p_order_id, CASE
    WHEN o ->> 'status' = 'cancelled' THEN 'released'
    WHEN o ->> 'status' = 'picked_up' THEN 'collected'
    WHEN (o ->> 'isPrepared')::boolean THEN 'prepared'
    ELSE 'reserved' END);
  RETURN o;
END;
$$;

-- Commandes passées avec products.sql seul : leur stock est déjà retiré, il manque le suivi.
INSERT INTO public.order_stock (order_id, product_id, quantity, state)
SELECT k.value ->> 'id', i.id, i.quantity, CASE
    WHEN k.value ->> 'status' = 'picked_up' THEN 'collected'
    WHEN (k.value ->> 'isPrepared')::boolean THEN 'prepared'
    ELSE 'reserved' END
FROM public.kv_store_eb0bde5e k,
  jsonb_to_recordset(k.value -> 'items') AS i(id text, quantity numeric)
WHERE k.key LIKE 'order:%' AND (k.value ->> 'stockReserved')::boolean AND k.value ->> 'status' <> 'cancelled'
ON CONFLICT DO NOTHING;

-- 4. Lecture de la caisse ----------------------------------------------------

-- p_levels : [{"variant_id", "store_id", "in_stock", "updated_at"}, ...]
CREATE OR REPLACE FUNCTION public.record_till_levels(p_levels jsonb) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  level record;
BEGIN
  FOR level IN
    SELECT l.product_id, i.in_stock, i.updated_at
    FROM jsonb_to_recordset(p_levels) AS i(variant_id text, store_id text, in_stock numeric, updated_at timestamptz)
    JOIN public.till_links l USING (variant_id, store_id)
    ORDER BY l.product_id
  LOOP
    PERFORM 1 FROM public.products WHERE id = level.product_id FOR UPDATE;
    UPDATE public.till_links SET seen_at = now() WHERE product_id = level.product_id;
    -- Deux lectures peuvent arriver dans le désordre : la plus ancienne est ignorée
    UPDATE public.till_links SET till_stock = level.in_stock, till_updated_at = level.updated_at
      WHERE product_id = level.product_id AND (till_updated_at IS NULL OR till_updated_at <= level.updated_at);
    PERFORM public.refresh_till_product(level.product_id);
  END LOOP;
END;
$$;

-- Résultat du dernier passage. last_sync_at garde la date du dernier passage réussi.
CREATE OR REPLACE FUNCTION public.note_till_sync(p_error text) RETURNS void
  LANGUAGE sql SET search_path = ''
AS $$
  UPDATE public.till_settings
  SET last_error = p_error, last_sync_at = CASE WHEN p_error IS NULL THEN now() ELSE last_sync_at END
  WHERE id;
$$;

-- 5. Écriture dans la caisse -------------------------------------------------

-- Donne la prochaine modification à envoyer, une à la fois par produit. Reprend aussi
-- celles restées « sending » après une coupure, avec les chiffres notés avant l'envoi.
CREATE OR REPLACE FUNCTION public.claim_till_movement()
  RETURNS TABLE (id bigint, change numeric, stock_before numeric, stock_after numeric,
    variant_id text, store_id text, max_change numeric)
  LANGUAGE plpgsql SET search_path = ''
AS $$
#variable_conflict use_column
DECLARE
  claimed bigint;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(730045);
  IF (SELECT s.mode FROM public.till_settings s) <> 'site' THEN
    RETURN;
  END IF;
  SELECT m.id INTO claimed FROM public.till_movements m
    JOIN public.till_links l ON l.product_id = m.product_id
    WHERE (m.status = 'sending' AND m.updated_at < now() - interval '5 minutes')
      OR (m.status = 'pending' AND NOT EXISTS (SELECT 1 FROM public.till_movements b
            WHERE b.product_id = m.product_id
              AND (b.status IN ('sending', 'review') OR (b.status = 'pending' AND b.id < m.id))))
    ORDER BY m.id LIMIT 1 FOR UPDATE OF m;
  RETURN QUERY
    UPDATE public.till_movements m SET status = 'sending', updated_at = now()
    FROM public.till_links l, public.till_settings s
    WHERE m.id = claimed AND l.product_id = m.product_id
    RETURNING m.id, m.change, m.stock_before, m.stock_after, l.variant_id, l.store_id, s.max_change;
END;
$$;

-- Note les chiffres juste avant l'envoi. Faux si l'arrêt a été demandé entre-temps.
CREATE OR REPLACE FUNCTION public.plan_till_movement(p_id bigint, p_before numeric, p_after numeric) RETURNS boolean
  LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  UPDATE public.till_movements SET stock_before = p_before, stock_after = p_after, updated_at = now()
    WHERE id = p_id AND status = 'sending' AND (SELECT mode FROM public.till_settings) = 'site';
  RETURN FOUND;
END;
$$;

-- Clôt une modification : pending (rien n'est parti, à refaire), sent ou review.
CREATE OR REPLACE FUNCTION public.finish_till_movement(
  p_id bigint, p_status text, p_alert text DEFAULT NULL, p_updated_at timestamptz DEFAULT NULL
) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  m public.till_movements;
BEGIN
  SELECT * INTO m FROM public.till_movements WHERE id = p_id;
  PERFORM 1 FROM public.products WHERE id = m.product_id FOR UPDATE;
  UPDATE public.till_movements SET status = p_status, alert = p_alert, updated_at = now(),
      stock_before = CASE WHEN p_status <> 'pending' THEN stock_before END,
      stock_after = CASE WHEN p_status <> 'pending' THEN stock_after END
    WHERE id = p_id AND status = 'sending';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF p_status = 'sent' THEN
    UPDATE public.till_links SET till_stock = m.stock_after, till_updated_at = coalesce(p_updated_at, till_updated_at)
      WHERE product_id = m.product_id AND (till_updated_at IS NULL OR p_updated_at IS NULL OR till_updated_at <= p_updated_at);
  END IF;
  PERFORM public.refresh_till_product(m.product_id);
END;
$$;

-- Décision humaine après vérification du stock réel dans la caisse.
-- p_done : vrai si la caisse a bien été modifiée, faux s'il faut renvoyer la modification.
CREATE OR REPLACE FUNCTION public.resolve_till_movement(p_id bigint, p_done boolean) RETURNS void
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  product text;
BEGIN
  UPDATE public.till_movements SET alert = NULL, updated_at = now(),
      status = CASE WHEN status <> 'review' THEN status WHEN p_done THEN 'sent' ELSE 'pending' END
    WHERE id = p_id AND (status = 'review' OR alert IS NOT NULL)
    RETURNING product_id INTO product;
  PERFORM public.refresh_till_product(product);
END;
$$;

-- 6. Droits ------------------------------------------------------------------

DO $$
DECLARE
  f regprocedure;
BEGIN
  FOR f IN SELECT p.oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
    'refresh_till_product', 'link_till_product', 'create_order', 'set_order_stock_state', 'update_order',
    'record_till_levels', 'note_till_sync', 'claim_till_movement', 'plan_till_movement', 'finish_till_movement', 'resolve_till_movement')
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END;
$$;

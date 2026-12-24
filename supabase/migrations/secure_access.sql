-- Restreint l'accès à la newsletter et aux commandes.
-- À exécuter dans l'éditeur SQL de Supabase. Peut être relancé sans risque.

-- Newsletter : l'inscription reste publique, la lecture et la suppression
-- sont réservées aux admins (garder la liste identique à utils/admin.ts).
DROP POLICY IF EXISTS "allow_authenticated_select" ON newsletter_subscribers;
DROP POLICY IF EXISTS "allow_authenticated_delete" ON newsletter_subscribers;
DROP POLICY IF EXISTS "allow_admin_select" ON newsletter_subscribers;
DROP POLICY IF EXISTS "allow_admin_delete" ON newsletter_subscribers;

CREATE POLICY "allow_admin_select" ON newsletter_subscribers
  FOR SELECT TO authenticated
  USING (lower(auth.jwt() ->> 'email') IN ('cedricfeyants@gmail.com', 'francoisderidder1995@gmail.com'));

CREATE POLICY "allow_admin_delete" ON newsletter_subscribers
  FOR DELETE TO authenticated
  USING (lower(auth.jwt() ->> 'email') IN ('cedricfeyants@gmail.com', 'francoisderidder1995@gmail.com'));

-- Commandes : la table n'est lue et écrite que par la fonction serveur, qui
-- utilise la clé de service. Sans policy, tout accès direct est refusé.
ALTER TABLE kv_store_eb0bde5e ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kv_store_eb0bde5e FROM anon, authenticated;

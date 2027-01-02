-- Acomptes payés en ligne avec Mollie, et leurs remboursements.
-- À exécuter dans l'éditeur SQL de Supabase. Peut être relancé sans risque.
-- Une table à part, pour qu'une modification de la commande n'efface jamais l'état du paiement.

CREATE TABLE IF NOT EXISTS public.order_payments (
  order_id text PRIMARY KEY,
  payment_id text NOT NULL UNIQUE, -- numéro du paiement chez Mollie (tr_...)
  test_mode boolean NOT NULL,      -- true : aucun argent réel
  amount numeric(9, 2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'failed')),
  -- waiting : solde Mollie insuffisant, requested : en route, done : remboursé, failed : à refaire
  refund_status text CHECK (refund_status IN ('waiting', 'requested', 'done', 'failed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Lue et écrite par la fonction serveur seulement. Sans policy, tout accès direct est refusé.
ALTER TABLE public.order_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_payments FROM anon, authenticated;
GRANT ALL ON public.order_payments TO service_role;

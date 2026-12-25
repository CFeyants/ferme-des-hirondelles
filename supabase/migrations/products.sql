-- Produits en base, photos et droits du site administrateur.
-- À exécuter dans l'éditeur SQL de Supabase, après secure_access.sql.
-- Peut être relancé sans risque.

-- 1. Qui est admin ? ---------------------------------------------------------

-- Le compte connecté figure-t-il dans la liste des admins ?
-- Garder la liste identique à supabase/functions/server/index.tsx.
CREATE OR REPLACE FUNCTION public.is_admin_account() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users
    WHERE id = auth.uid()
      AND email_confirmed_at IS NOT NULL
      AND lower(email) IN ('cedricfeyants@gmail.com', 'francoisderidder1995@gmail.com')
  );
$$;

-- Un admin n'a ses droits qu'après la double vérification (aal2).
CREATE OR REPLACE FUNCTION public.is_site_admin() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT coalesce(auth.jwt() ->> 'aal', '') = 'aal2' AND public.is_admin_account();
$$;

REVOKE EXECUTE ON FUNCTION public.is_admin_account(), public.is_site_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin_account(), public.is_site_admin() TO authenticated;

-- 2. Produits ----------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.products (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 200),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
  price numeric(8, 2) NOT NULL CHECK (price > 0),
  unit text NOT NULL CHECK (length(trim(unit)) BETWEEN 1 AND 50),
  category text NOT NULL CHECK (category IN ('viande', 'legumes')),
  stock_quantity numeric(9, 3) NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
  on_sale boolean NOT NULL DEFAULT true,
  image text NOT NULL DEFAULT '' CHECK (length(image) <= 1000),
  -- Traductions facultatives : le site affiche le français si elles sont vides
  name_nl text NOT NULL DEFAULT '',
  description_nl text NOT NULL DEFAULT '',
  name_en text NOT NULL DEFAULT '',
  description_en text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.products FROM anon, authenticated;
GRANT SELECT ON public.products TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.products TO authenticated;
GRANT ALL ON public.products TO service_role;

DROP POLICY IF EXISTS "products_public_select" ON public.products;
DROP POLICY IF EXISTS "products_admin_all" ON public.products;

CREATE POLICY "products_public_select" ON public.products
  FOR SELECT TO anon, authenticated USING (on_sale);

CREATE POLICY "products_admin_all" ON public.products
  FOR ALL TO authenticated
  USING ((SELECT public.is_site_admin()))
  WITH CHECK ((SELECT public.is_site_admin()));

-- 3. Stock des commandes -----------------------------------------------------
-- p_items : [{"id": "120", "quantity": 0.5}, ...], une seule ligne par produit.

-- Retire les quantités du stock, toutes ou aucune, et renvoie les produits pour
-- que le serveur calcule les prix à partir de la base.
CREATE OR REPLACE FUNCTION public.reserve_stock(p_items jsonb) RETURNS SETOF public.products
  LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  item record;
  product public.products;
BEGIN
  -- Toujours dans le même ordre, pour que deux commandes simultanées ne se bloquent pas
  FOR item IN
    SELECT i.id, i.quantity FROM jsonb_to_recordset(p_items) AS i(id text, quantity numeric) ORDER BY i.id
  LOOP
    UPDATE public.products p
      SET stock_quantity = p.stock_quantity - item.quantity
      WHERE p.id = item.id AND p.on_sale AND item.quantity > 0 AND p.stock_quantity >= item.quantity
        AND (p.unit = 'kg' OR item.quantity = trunc(item.quantity))
      RETURNING p.* INTO product;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'insufficient_stock:%', item.id;
    END IF;
    RETURN NEXT product;
  END LOOP;
END;
$$;

-- Remet en stock les produits d'une commande annulée.
CREATE OR REPLACE FUNCTION public.release_stock(p_items jsonb) RETURNS void
  LANGUAGE sql SET search_path = ''
AS $$
  UPDATE public.products p
  SET stock_quantity = p.stock_quantity + i.quantity
  FROM jsonb_to_recordset(p_items) AS i(id text, quantity numeric)
  WHERE p.id = i.id;
$$;

REVOKE EXECUTE ON FUNCTION public.reserve_stock(jsonb), public.release_stock(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_stock(jsonb), public.release_stock(jsonb) TO service_role;

-- 4. Photos des produits -----------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('product-photos', 'product-photos', true, 5242880, ARRAY['image/jpeg'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "product_photos_admin_select" ON storage.objects;
DROP POLICY IF EXISTS "product_photos_admin_insert" ON storage.objects;

CREATE POLICY "product_photos_admin_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'product-photos' AND (SELECT public.is_site_admin()));

CREATE POLICY "product_photos_admin_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'product-photos' AND (SELECT public.is_site_admin()));

-- 5. Newsletter : la double vérification est désormais exigée ----------------

DROP POLICY IF EXISTS "allow_admin_select" ON public.newsletter_subscribers;
DROP POLICY IF EXISTS "allow_admin_delete" ON public.newsletter_subscribers;

CREATE POLICY "allow_admin_select" ON public.newsletter_subscribers
  FOR SELECT TO authenticated USING ((SELECT public.is_site_admin()));

CREATE POLICY "allow_admin_delete" ON public.newsletter_subscribers
  FOR DELETE TO authenticated USING ((SELECT public.is_site_admin()));

-- 6. Produits fictifs de départ, seulement si la table est vide --------------

INSERT INTO public.products
  (id, name, description, price, unit, category, stock_quantity, image, name_nl, description_nl, name_en, description_en)
SELECT * FROM (VALUES
  ('120', 'Saucisses', 'Saucisses préparées selon une recette maison aux herbes fraîches. Porc fermier, sans colorant ni conservateur.', 12.30, 'kg', 'viande', 40, 'https://images.unsplash.com/photo-1533060328534-2db4d2602877?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Worsten', 'Worsten bereid volgens een huisrecept met verse kruiden. Boerderijvarken, zonder kleurstoffen of conserveermiddelen.', 'Sausages', 'Sausages made from a homemade recipe with fresh herbs. Farm pork, no artificial colors or preservatives.'),
  ('121', 'Côtes de porc', 'Côtelettes de porc fermier élevé sur paille. Chair ferme et goûteuse, parfaites au grill ou à la poêle.', 12.90, 'kg', 'viande', 25, 'https://images.unsplash.com/photo-1579636858754-c1048da9c361?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Varkenskoteletten', 'Koteletten van boerderijvarken, gehouden op stro. Stevig en smaakvol vlees, perfect op de grill of in de pan.', 'Pork chops', 'Pork chops from straw-raised farm pigs. Firm and flavorful meat, perfect on the grill or in a pan.'),
  ('122', 'Haché de porc', 'Haché pur porc fermier, frais à la demande. Sans ajout, sans conservateur. Pour boulettes, farces ou sauce bolognaise.', 11.70, 'kg', 'viande', 30, 'https://images.unsplash.com/photo-1600180786608-28d06391d25c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Varkensgehakt', 'Puur varkensgehakt, vers op bestelling. Zonder toevoegingen of conserveermiddelen. Voor balletjes, vulling of bolognesesaus.', 'Ground pork', 'Pure farm pork mince, freshly ground to order. No additives, no preservatives. For meatballs, stuffings or bolognese sauce.'),
  ('123', 'Lard', 'Lard de porc fumé maison, tranché à l''ancienne. Pour vos carbonaras, quiches ou simplement poêlé.', 13.45, 'kg', 'viande', 20, 'https://images.unsplash.com/photo-1723466982423-9425425492a1?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxiYWNvbiUyMHJhd3xlbnwxfHx8fDE3NjcyNjQ1MzZ8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Spek', 'Huisgerookt varkensspek, op traditionele manier gesneden. Voor uw carbonara, quiches of simpelweg gebakken.', 'Bacon', 'Home-smoked pork bacon, sliced the old-fashioned way. Perfect for carbonara, quiches or simply pan-fried.'),
  ('124', 'Saucisses spirales', 'Saucisses de porc en spirale, façonnées à la main. Parfaites au grill ou à la plancha.', 12.90, 'kg', 'viande', 30, 'https://images.unsplash.com/photo-1529241160658-a8a2a0d86620?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Spiraalworstjes', 'Spiraalvormige varkensworstjes, met de hand gevormd. Perfect op de grill of op de plancha.', 'Spiral sausages', 'Spiral-shaped pork sausages, handcrafted. Perfect on the grill or on a flat griddle.'),
  ('125', 'Rôti de porc', 'Beau rôti de porc fermier à rôtir au four avec les légumes de saison. Chair tendre et savoureuse, élevage soigné.', 13.45, 'kg', 'viande', 10, 'https://images.unsplash.com/photo-1733700469173-15d46efc2c09?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxyb2FzdCUyMGJlZWYlMjByYXd8ZW58MXx8fHwxNzY3MjY0NTIzfDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Varkensgebraad', 'Mooi varkensgebraad voor in de oven met seizoensgroenten. Mals en smaakvol vlees, met aandacht gekweekt.', 'Pork roast', 'Beautiful pork roast to roast in the oven with seasonal vegetables. Tender and flavorful meat from carefully raised pigs.'),
  ('126', 'Pâtés en bocaux', 'Pâté artisanal de porc fermier en bocaux de 200g. Recette maison, sans conservateurs.', 6.45, 'bocal 200g', 'viande', 30, 'https://images.unsplash.com/photo-1637906324665-b3e50a0a1457?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Huisgemaakte paté (pot)', 'Ambachtelijke boerderijpaté in potjes van 200g. Huisrecept, zonder conserveermiddelen.', 'Homemade pork pâté (jar)', 'Artisan farm pork pâté in 200g jars. Homemade recipe, no preservatives.'),
  ('127', 'Colis porc fermier', 'L''essentiel de notre gamme porc : 1kg de rôti, 1kg de côtes, 1kg de saucisses, 1,5kg de haché, 500g de lard. Idéal pour remplir votre congélateur !', 60.00, 'colis', 'viande', 10, 'https://images.unsplash.com/photo-1520252729650-ddced2015543?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Varkenspakket', 'Het beste van ons varkensaanbod: 1 kg gebraad, 1 kg koteletten, 1 kg worsten, 1,5 kg gehakt, 500 g spek. Ideaal voor uw vriezer!', 'Farm pork box', 'The best of our pork range: 1 kg roast, 1 kg chops, 1 kg sausages, 1.5 kg mince, 500 g bacon. Perfect for filling your freezer!'),
  ('128', 'Colis viande de la semaine', 'Assortiment de viandes fermières pour la semaine : haché de porc, côtes, saucisses et lard. Sélection selon disponibilités, ~2,5 kg. Parfait pour une famille.', 45.00, 'colis', 'viande', 8, 'https://images.unsplash.com/photo-1529692236671-f1f6cf9683ba?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Vleespakket van de week', 'Assortiment boerderijvlees voor de week: varkensgehakt, koteletten, worsten en spek. Selectie op beschikbaarheid, ~2,5 kg. Perfect voor een gezin.', 'Weekly meat box', 'An assortment of farm meats for the week: pork mince, chops, sausages and bacon. Selection based on availability, ~2.5 kg. Perfect for a family.'),
  ('130', 'Poulet entier', 'Envie d''un bon poulet comme autrefois ? 🐔✨ Goût authentique, chair tendre, élevage soigné… la différence se sent dès la première bouchée !
👉 Élevés avec passion
👉 Nourris sainement
👉 Parfaits pour un repas en famille ou entre amis.

Poulet fermier élevé en plein air (env. 1.5kg).', 15.00, 'pièce', 'viande', 15, 'https://images.unsplash.com/photo-1672787153655-0c19308dcc60?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHx3aG9sZSUyMGNoaWNrZW4lMjByYXd8ZW58MXx8fHwxNzY3MTk1MzQyfDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Hele kip', 'Boerderijkip uit de vrije uitloop (ca. 1,5 kg). Authentieke smaak, mals vlees, met zorg gekweekt.', 'Whole chicken', 'Free-range farm chicken (approx. 1.5 kg). Authentic flavour, tender meat, carefully raised.'),
  ('132', 'Œufs de ferme', 'Œufs frais de poules élevées en plein air à la ferme. Jaune bien coloré, goût incomparable. Vendus par boîte de 6.', 2.50, 'boîte de 6', 'viande', 50, 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Boerderijeitjes', 'Verse eieren van kippen in vrije uitloop. Rijke eierdooier, onvergelijkbare smaak. Per doosje van 6.', 'Farm eggs', 'Fresh eggs from free-range hens raised on the farm. Rich yolk, incomparable taste. Sold in boxes of 6.'),
  ('201', 'Pommes de terre', 'Chair ferme, idéale vapeur ou rissolée.', 2.00, 'kg', 'legumes', 100, 'https://images.unsplash.com/photo-1518977676601-b53f82aba655?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxwb3RhdG9lc3xlbnwxfHx8fDE3NjcyNjQ1MjR8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Aardappelen', 'Stevig vruchtvlees, ideaal gestoomd of gebakken.', 'Potatoes', 'Firm flesh, ideal steamed or sautéed.'),
  ('202', 'Carottes', 'Carottes des sables, sucrées et croquantes.', 2.50, 'botte', 'legumes', 40, 'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxjYXJyb3RzJTIwYnVuY2h8ZW58MXx8fHwxNzY3MjY0NTI0fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Wortelen', 'Zandwortelen, zoet en knapperig.', 'Carrots', 'Sandy-soil carrots, sweet and crunchy.'),
  ('203', 'Poireaux', 'Pour vos soupes et fondues.', 3.00, 'botte', 'legumes', 30, 'https://images.unsplash.com/photo-1549913468-0ddc24a4a1bf?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxsZWVrc3xlbnwxfHx8fDE3NjcyNjQ1MjR8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Prei', 'Voor uw soepen en fondues.', 'Leeks', 'Perfect for your soups and fondues.'),
  ('204', 'Oignons', 'Oignons jaunes de conservation.', 2.00, 'kg', 'legumes', 60, 'https://images.unsplash.com/photo-1618512496248-a07fe83aa8cb?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxvbmlvbnN8ZW58MXx8fHwxNzY3MjY0NTI0fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Uien', 'Gele bewaruien.', 'Onions', 'Yellow storage onions.'),
  ('205', 'Courges Butternut', 'Douce et noisettée.', 4.00, 'pièce', 'legumes', 20, 'https://images.unsplash.com/photo-1583260142340-1569bcfeb39c?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxidXR0ZXJudXQlMjBzcXVhc2h8ZW58MXx8fHwxNzY3MjY0NTI0fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Butternutpompoen', 'Zacht en nootachtig.', 'Butternut squash', 'Sweet and nutty.'),
  ('206', 'Salade', 'Laitue fraîche du matin.', 1.50, 'pièce', 'legumes', 30, 'https://images.unsplash.com/photo-1640958904159-51ae08bd3412?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxsZXR0dWNlfGVufDF8fHx8MTc2NzI2NDUyNHww&ixlib=rb-4.1.0&q=80&w=1080',
   'Sla', 'Verse ochtendsla.', 'Lettuce', 'Fresh morning-picked lettuce.'),
  ('207', 'Tomates', 'Mélange de variétés anciennes (saison).', 4.50, 'kg', 'legumes', 25, 'https://images.unsplash.com/photo-1582284540020-8acbe03f4924?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHx0b21hdG9lc3xlbnwxfHx8fDE3NjcyNjQ1MjR8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Tomaten', 'Mix van oude variëteiten (seizoen).', 'Tomatoes', 'Mix of heritage varieties (seasonal).'),
  ('208', 'Courgettes', 'Vertes et croquantes.', 3.00, 'kg', 'legumes', 30, 'https://images.unsplash.com/photo-1691480291894-75229c2bfd44?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHx6dWNjaGluaXxlbnwxfHx8fDE3NjcyNjQ1MzZ8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Courgettes', 'Groen en knapperig.', 'Courgettes', 'Green and crunchy.'),
  ('209', 'Pommes', 'Jonagold, locales.', 3.50, 'kg', 'legumes', 50, 'https://images.unsplash.com/photo-1560806887-1e4cd0b6cbd6?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxhcHBsZXN8ZW58MXx8fHwxNzY3MjY0NTI1fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Appelen', 'Jonagold, lokaal geteeld.', 'Apples', 'Jonagold, locally grown.'),
  ('210', 'Poires', 'Conférence, juteuses.', 4.00, 'kg', 'legumes', 40, 'https://images.unsplash.com/photo-1631160299919-6a175aa6d189?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxwZWFyc3xlbnwxfHx8fDE3NjcyNjQ1MzZ8MA&ixlib=rb-4.1.0&q=80&w=1080',
   'Peren', 'Conférence, sappig.', 'Pears', 'Conférence, juicy.'),
  ('211', 'Fraises', 'La touche sucrée de saison.', 6.00, 'ravier', 'legumes', 20, 'https://images.unsplash.com/photo-1464965911861-746a04b4bca6?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHxzdHJhd2JlcnJpZXN8ZW58MXx8fHwxNzY3MjY0NTI1fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Aardbeien', 'Het zoete seizoenssnoepertje.', 'Strawberries', 'The sweet seasonal treat.'),
  ('301', 'Panier légumes – petit', 'Assortiment pour 1-2 personnes. Sélection de produits en large stock pour éviter le gaspillage (-20%).', 12.00, 'panier', 'legumes', 10, 'https://images.unsplash.com/photo-1690934167884-08c184b6c606?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&ixid=M3w3Nzg4Nzd8MHwxfHNlYXJjaHwxfHx2ZWdldGFibGUlMjBiYXNrZXR8ZW58MXx8fHwxNzY3MjY0NTI1fDA&ixlib=rb-4.1.0&q=80&w=1080',
   'Groentemand – klein', 'Assortiment voor 1-2 personen. Selectie in ruime voorraad om verspilling te vermijden (-20%).', 'Small vegetable basket', 'Assortment for 1-2 people. Selection of well-stocked products to avoid waste (-20%).'),
  ('302', 'Panier légumes – grand', 'Assortiment familial pour 4 personnes. Sélection de produits en large stock pour éviter le gaspillage (-20%).', 20.00, 'panier', 'legumes', 10, 'https://images.unsplash.com/photo-1540420773420-3366772f4999?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Groentemand – groot', 'Familiaal assortiment voor 4 personen. Selectie in ruime voorraad om verspilling te vermijden (-20%).', 'Large vegetable basket', 'Family assortment for 4 people. Selection of well-stocked products to avoid waste (-20%).'),
  ('303', 'Panier mixte légumes & fruits', 'Le meilleur des deux mondes.', 30.00, 'panier', 'legumes', 5, 'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=80&w=1080',
   'Gemengde mand groenten & fruit', 'Het beste van twee werelden.', 'Mixed vegetable & fruit basket', 'The best of both worlds.')
) AS seed (id, name, description, price, unit, category, stock_quantity, image, name_nl, description_nl, name_en, description_en)
WHERE NOT EXISTS (SELECT 1 FROM public.products);

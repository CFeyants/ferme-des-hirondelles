
  # E-commerce Site for Farm

  This is a code bundle for E-commerce Site for Farm. The original project is available at https://www.figma.com/design/zI8M2UY5tkTzXUuG8EIxet/E-commerce-Site-for-Farm.

  ## Running the code

  Run `npm i` to install the dependencies.

  Run `npm run dev` to start the development server.

## Deux sites, une base

| Site | Dossier | Pour qui |
| --- | --- | --- |
| Boutique | racine du dépôt | les clients |
| Gestion | `admin/` | le fermier et Cedric : commandes, ventes, produits, newsletter |

Ce sont deux projets Vercel reliés à ce même dépôt. Celui de la gestion a `admin` comme « Root Directory ».
Les deux utilisent la même base Supabase.

- **Droits :** ils sont vérifiés par la base (`supabase/migrations/products.sql`) et par la fonction serveur
  (`supabase/functions/server`), jamais par les pages. Un admin doit avoir passé la double vérification.
- **Ajouter un admin :** modifier la liste dans `is_admin_account()` et dans `supabase/functions/server/index.tsx`,
  puis remettre les deux en service dans Supabase.
- **Produits et stock :** ils sont dans la table `products`. À chaque commande, la fonction serveur prend les prix
  dans la base et réserve les quantités.

Pour lancer la gestion en local : `cd admin`, `npm install`, `npm run dev`, puis ouvrir http://localhost:3001.
Tests : `npm test` dans `admin/`.

## Stock relié à la caisse Loyverse

Le site ne lit jamais la caisse pendant une visite : il lit une copie dans la base, mise à jour toutes les deux minutes
et à chaque notification de la caisse. Pour un produit relié :

    stock du site = stock de la caisse - marge du magasin - commandes que la caisse ignore encore

Trois modes, dans `till_settings.mode` :

| Mode | Effet sur la caisse |
| --- | --- |
| `caisse` (départ) | Aucun. Le ticket fait à la caisse au retrait baisse le stock. |
| `essai` | Aucun. Le site note dans `till_movements` ce qu'il aurait modifié. |
| `site` | Le stock baisse quand la commande est marquée « prête », et revient si elle est annulée. |

**Ne pas utiliser le mode `site` si la commande est aussi encaissée avec ses articles dans Loyverse :** le stock
baisserait deux fois. Repasser en `caisse` suspend aussitôt les envois ; ceux déjà en attente repartiraient en `site`.

### Mise en service

1. Éditeur SQL : exécuter `supabase/migrations/till_stock.sql`, puis remettre en service la fonction serveur.
2. Secrets de la fonction : `LOYVERSE_TOKEN` (jeton créé dans Loyverse) et `TILL_SYNC_KEY` (longue valeur au hasard).
3. Relier chaque produit : `SELECT link_till_product('<produit>', '<variant_id>', '<store_id>', <marge>);`
4. Activer les extensions `pg_cron` et `pg_net`, puis planifier la lecture :

       SELECT cron.schedule('till-sync', '*/2 * * * *', $$
         SELECT net.http_post('https://<projet>.supabase.co/functions/v1/make-server-eb0bde5e/till-sync?key=<TILL_SYNC_KEY>',
           headers := '{"Authorization": "Bearer <clé publique>"}') $$);

5. Facultatif, pour une mise à jour immédiate : notification Loyverse `inventory_levels.update` vers la même adresse.
   Loyverse n'envoie pas de clé Supabase : la vérification JWT de la fonction doit alors être désactivée.

### Surveiller

    SELECT mode, last_sync_at, last_error FROM till_settings;
    SELECT * FROM till_movements WHERE alert IS NOT NULL;   -- compter le stock réel, corriger dans Loyverse
    SELECT resolve_till_movement(<id>, true);               -- puis clore : true si la caisse est à jour, false pour renvoyer

Tests, avec une fausse caisse : voir l'en-tête de `supabase/tests/till.test.ts`.

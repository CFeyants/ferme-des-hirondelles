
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
  dans la base et retire les quantités du stock.

Pour lancer la gestion en local : `cd admin`, `npm install`, `npm run dev`, puis ouvrir http://localhost:3001.
Tests : `npm test` dans `admin/`.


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

## E-mails et newsletter

La fonction serveur envoie les e-mails par Brevo : commande reçue, prête ou annulée, et confirmation d'inscription
à la newsletter. Les textes sont dans `supabase/functions/server/emails.ts`. Une commande est enregistrée même si
l'e-mail ne part pas.

Secrets à placer dans Supabase (Edge Functions, Secrets) :

| Nom | Contenu |
| --- | --- |
| `BREVO_API_KEY` | clé API Brevo |
| `EMAIL_FROM` | adresse d'expédition, validée dans Brevo |
| `EMAIL_REPLY_TO` | adresse qui reçoit les réponses des clients |
| `BREVO_LIST_FR`, `BREVO_LIST_NL`, `BREVO_LIST_EN` | numéros des trois listes Brevo ; sans eux, l'inscription reste fermée |

- **Newsletter :** la demande attend dans `newsletter_subscribers`, puis l'adresse passe dans la liste Brevo après le
  clic de confirmation. L'écriture, l'envoi et les désinscriptions se font dans Brevo.
- **Newsletter du mois :** la page Newsletter du site administrateur propose les produits récents en stock et dépose un
  brouillon par langue dans Brevo. Rien ne part sans un envoi fait à la main dans Brevo.
- **Inscrits pendant la construction :** leurs adresses n'ont pas de `requested_at`, ne vont jamais dans Brevo et ne
  doivent pas servir. Les commandes de cette période (sans `locale`) n'envoient aucun e-mail.
- **Ordre de mise en service :** `supabase/migrations/newsletter_confirm.sql`, puis la fonction serveur, puis
  `SIGNUPS_OPEN` dans `lib/launch.ts` quand les pages légales sont complètes.
- **Tests :** `node --test --experimental-strip-types supabase/tests/emails.test.ts`

## Acomptes et remboursements

L'acompte se paie en ligne par Mollie (Bancontact, carte, Wero). Annuler une commande payée dans la gestion rembourse
tout l'acompte sur le moyen de paiement du client. Le virement reste hors du site : ni paiement ni remboursement en ligne.

- **Mollie fait foi :** la table `order_payments` est une copie, mise à jour à chaque notification. Avant un remboursement,
  le serveur relit ceux qui existent déjà chez Mollie, pour ne jamais rembourser deux fois.
- **Paiement abandonné :** la commande est annulée et le stock remis quand Mollie déclare le paiement expiré ou annulé.
- **Remboursement non effectué :** la commande l'affiche en rouge, avec un bouton pour réessayer.
- **Mode test :** seule une clé `test_` est acceptée tant que `LIVE_PAYMENTS` vaut `false` dans
  `supabase/functions/server/index.tsx`. Sans clé, les commandes passent sans paiement en ligne.

Mise en service : exécuter `supabase/migrations/payments.sql`, ajouter le secret `MOLLIE_API_KEY` dans Supabase (Edge
Functions, Secrets), puis remettre la fonction serveur en service. « Verify JWT » doit être désactivé pour cette fonction,
sinon les notifications de Mollie sont refusées.

Tests : `node --test --experimental-strip-types supabase/tests/payments.test.ts`

'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { LoadError, Skeleton } from '@/components/ui'
import { formatPrice } from '@/lib/format'
import { fetchProducts, Product } from '@/lib/products'
import { callServer, ServerError } from '@/lib/server'
import { useLoader } from '@/lib/useLoader'

// À garder identiques à supabase/functions/server/campaigns.ts
const MAX_PRODUCTS = 12
const NEW_FOR_DAYS = 31

const LOCALES = { fr: 'Français', nl: 'Néerlandais', en: 'Anglais' }
type Locale = keyof typeof LOCALES

interface Campaign {
  locale: Locale
  subject: string
  html: string
}

const isNew = (product: Product) => Date.now() - Date.parse(product.created_at) < NEW_FOR_DAYS * 86_400_000

// Seuls les produits que l'on peut commander aujourd'hui, les nouveaux d'abord
async function fetchCandidates(): Promise<Product[]> {
  const products = (await fetchProducts()).filter((product) => product.on_sale && product.stock_quantity > 0)
  return [...products.filter(isNew), ...products.filter((product) => !isNew(product))]
}

export function MonthlyNewsletter() {
  const { data: products, failed, reload } = useLoader(fetchCandidates)
  const [chosen, setChosen] = useState<string[]>() // absent tant que le choix proposé n'a pas été modifié
  const [campaigns, setCampaigns] = useState<Campaign[]>()
  const [locale, setLocale] = useState<Locale>('fr')
  const [busy, setBusy] = useState(false)

  if (failed) return <LoadError onRetry={reload} />
  if (!products) return <Skeleton />

  const ids = products
    .filter((product) => (chosen ? chosen.includes(product.id) : isNew(product)))
    .slice(0, MAX_PRODUCTS)
    .map((product) => product.id)
  const shown = campaigns?.find((campaign) => campaign.locale === locale)

  const toggle = (id: string) => {
    setChosen(ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id])
    setCampaigns(undefined) // l'aperçu ne correspond plus au choix
  }

  const send = async (preview: boolean) => {
    setBusy(true)
    try {
      const result = await callServer('/newsletter/monthly', { method: 'POST', body: { productIds: ids, preview } })
      if (preview) setCampaigns(result.campaigns)
      else toast.success('Trois brouillons sont prêts dans Brevo. Rien n’est encore envoyé.', { duration: 10000 })
    } catch (error) {
      console.error(error)
      toast.error(error instanceof ServerError && error.status === 503
        ? 'Brevo n’est pas encore relié au site.'
        : 'La newsletter n’a pas été préparée. Réessayez.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel mb-8 p-4 sm:p-6">
      <h2 className="text-lg font-semibold">Newsletter du mois</h2>
      <p className="mb-4 max-w-prose text-muted-foreground">
        Les produits ajoutés depuis {NEW_FOR_DAYS} jours sont déjà cochés. Seuls les produits en vente et en stock apparaissent.
      </p>

      {products.length === 0 ? <p>Aucun produit en vente et en stock.</p> : (
        <fieldset>
          <legend className="label">Produits à présenter ({ids.length} sur {MAX_PRODUCTS} au maximum)</legend>
          <ul className="mb-4 max-h-80 divide-y overflow-y-auto border-y">
            {products.map((product) => (
              <li key={product.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 py-2 pr-2">
                  <input
                    type="checkbox" className="size-5 shrink-0 accent-primary" checked={ids.includes(product.id)}
                    disabled={!ids.includes(product.id) && ids.length >= MAX_PRODUCTS} onChange={() => toggle(product.id)}
                  />
                  <span className="min-w-0 flex-1 break-words">{product.name}</span>
                  {isNew(product) && <span className="rounded-full bg-accent px-2 py-0.5 text-sm text-accent-foreground">Nouveau</span>}
                  <span className="shrink-0 tabular-nums text-muted-foreground">{formatPrice(product.price)}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}

      <div className="flex flex-wrap gap-2">
        <button type="button" className={`btn ${campaigns ? 'btn-outline' : 'btn-primary'}`} disabled={busy || ids.length === 0} onClick={() => send(true)}>
          Voir l’aperçu
        </button>
        {campaigns && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => send(false)}>
            Créer les brouillons dans Brevo
          </button>
        )}
        <a className="btn btn-ghost" href="https://app.brevo.com/" target="_blank" rel="noreferrer">
          <ExternalLink className="size-4" aria-hidden /> Ouvrir Brevo
        </a>
      </div>

      {shown && (
        <div className="mt-6">
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Langue de l’aperçu">
            {(Object.keys(LOCALES) as Locale[]).map((l) => (
              <button key={l} type="button" aria-pressed={l === locale} className={`btn ${l === locale ? 'btn-primary' : 'btn-outline'}`} onClick={() => setLocale(l)}>
                {LOCALES[l]}
              </button>
            ))}
          </div>
          <p className="mb-2">Objet : <strong>{shown.subject}</strong></p>
          <iframe title="Aperçu de la newsletter" sandbox="" srcDoc={shown.html} className="h-[36rem] w-full rounded-lg border" />
        </div>
      )}
    </section>
  )
}

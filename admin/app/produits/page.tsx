'use client'

import { FormEvent, useState } from 'react'
import { ImageOff, Plus, Search } from 'lucide-react'
import { toast } from 'sonner'
import { ProductForm } from '@/components/ProductForm'
import { LoadError, Notice, PageHeader, Skeleton } from '@/components/ui'
import { formatPrice } from '@/lib/format'
import { CATEGORY_LABELS, Category, fetchProducts, Product, ProductDraft, StockChangedError, updateProduct } from '@/lib/products'
import { useLoader } from '@/lib/useLoader'

export default function ProductsPage() {
  const { data: products, setData, failed, loading, reload } = useLoader(fetchProducts)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [editing, setEditing] = useState<Product | 'new'>()

  const visible = (products ?? []).filter((p) =>
    (category === 'all' || p.category === category) && p.name.toLowerCase().includes(search.trim().toLowerCase()))

  const store = (saved: Product) => setData((current = []) =>
    [...current.filter((p) => p.id !== saved.id), saved].sort((a, b) => a.name.localeCompare(b.name, 'fr')))

  const quickChange = async (product: Product, draft: Partial<ProductDraft>, message: string) => {
    try {
      store(await updateProduct(product, draft))
      toast.success(message)
    } catch (error) {
      console.error(error)
      toast.error(error instanceof StockChangedError
        ? 'Le stock a changé entre-temps. Vérifiez le nouveau chiffre.'
        : 'Le changement n’a pas été enregistré. Réessayez.')
      reload()
    }
  }

  return (
    <>
      <PageHeader title="Produits" subtitle="Tout changement est visible aussitôt dans la boutique." loading={loading} onReload={reload}>
        <button type="button" className="btn btn-primary" onClick={() => setEditing('new')}>
          <Plus className="size-4" aria-hidden /> Nouveau produit
        </button>
      </PageHeader>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input type="search" className="field pl-10" placeholder="Chercher un produit" aria-label="Chercher un produit"
            value={search} onChange={(event) => setSearch(event.target.value)} />
        </div>
        <select className="field sm:w-56" aria-label="Catégorie" value={category}
          onChange={(event) => setCategory(event.target.value as Category | 'all')}>
          <option value="all">Toutes les catégories</option>
          {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>

      {failed ? <LoadError onRetry={reload} /> : !products ? <Skeleton /> : visible.length === 0 ? (
        <Notice><p>{products.length === 0 ? 'Aucun produit pour l’instant.' : 'Aucun produit ne correspond.'}</p></Notice>
      ) : (
        <ul className="panel divide-y">
          {visible.map((product) => (
            <li key={product.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <button type="button" onClick={() => setEditing(product)} aria-label={`Modifier ${product.name}`}
                className="group flex min-w-0 flex-1 items-center gap-3 text-left">
                {product.image
                  ? <img src={product.image} alt="" loading="lazy" className="size-14 shrink-0 rounded-lg bg-muted object-cover" />
                  : <span className="flex size-14 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground"><ImageOff className="size-5" aria-hidden /></span>}
                <span className="min-w-0">
                  <span className="block font-semibold break-words group-hover:underline">{product.name}</span>
                  <span className="text-muted-foreground">{formatPrice(product.price)} / {product.unit}</span>
                </span>
              </button>
              <div className="flex items-center justify-between gap-4">
                <StockField key={product.stock_quantity} product={product}
                  onSave={(stock_quantity) => quickChange(product, { stock_quantity }, `Stock de ${product.name} enregistré`)} />
                <label className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input type="checkbox" className="size-5 accent-primary" checked={product.on_sale}
                    onChange={() => quickChange(product, { on_sale: !product.on_sale },
                      product.on_sale ? `${product.name} est retiré de la boutique` : `${product.name} est en vente`)} />
                  En vente
                </label>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <ProductForm
          product={editing === 'new' ? undefined : editing}
          units={[...new Set((products ?? []).map((p) => p.unit))].sort()}
          onSaved={(saved) => { store(saved); setEditing(undefined) }}
          onDeleted={(id) => { setData((current) => current?.filter((p) => p.id !== id)); setEditing(undefined) }}
          onStockChanged={() => { setEditing(undefined); reload() }}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}

function StockField({ product, onSave }: { product: Product; onSave: (quantity: number) => void }) {
  const [value, setValue] = useState(String(product.stock_quantity))
  const changed = value !== '' && Number(value) !== product.stock_quantity

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (changed) onSave(Number(value))
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <label className="flex items-center gap-2">
        <span className={product.stock_quantity > 0 ? '' : 'font-semibold text-destructive'}>Stock</span>
        <input className="field w-20 text-right" type="number" inputMode="decimal" min="0" max="99999"
          step={product.unit === 'kg' ? '0.001' : '1'} required value={value} onChange={(event) => setValue(event.target.value)} />
      </label>
      {changed && <button className="btn btn-primary px-3">OK</button>}
    </form>
  )
}

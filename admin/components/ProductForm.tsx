'use client'

import { ChangeEvent, FormEvent, useState } from 'react'
import { Camera } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmModal, Modal } from '@/components/ui'
import {
  CATEGORY_LABELS, Category, createProduct, deleteProduct, Product, ProductDraft, StockChangedError, updateProduct, uploadPhoto,
} from '@/lib/products'

export function ProductForm({ product, units, onSaved, onDeleted, onStockChanged, onClose }: {
  product?: Product
  units: string[]
  onSaved: (product: Product) => void
  onDeleted: (id: string) => void
  onStockChanged: () => void
  onClose: () => void
}) {
  const [image, setImage] = useState(product?.image ?? '')
  const [unit, setUnit] = useState(product?.unit ?? 'kg')
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const choosePhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      setImage(await uploadPhoto(file))
    } catch (error) {
      console.error(error)
      toast.error('La photo n’a pas pu être envoyée. Essayez une autre photo.')
    } finally {
      setUploading(false)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name)).trim()
    const draft: ProductDraft = {
      name: text('name'),
      description: text('description'),
      price: Number(text('price')),
      unit: text('unit'),
      category: text('category') as Category,
      stock_quantity: Number(text('stock')),
      on_sale: form.has('on_sale'),
      image,
      name_nl: text('name_nl'),
      description_nl: text('description_nl'),
      name_en: text('name_en'),
      description_en: text('description_en'),
    }
    setBusy(true)
    try {
      const saved = product ? await updateProduct(product, draft) : await createProduct(draft)
      toast.success('Produit enregistré')
      onSaved(saved)
    } catch (error) {
      console.error(error)
      if (error instanceof StockChangedError) {
        toast.error('Une commande a modifié le stock entre-temps. Rouvrez le produit et recommencez.')
        onStockChanged()
        return
      }
      toast.error('Le produit n’a pas été enregistré. Réessayez.')
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    try {
      await deleteProduct(product!.id)
      toast.success('Produit supprimé')
      onDeleted(product!.id)
    } catch (error) {
      console.error(error)
      toast.error('Le produit n’a pas été supprimé. Réessayez.')
      setBusy(false)
    }
  }

  if (confirmDelete && product) {
    return (
      <ConfirmModal
        title={`Supprimer « ${product.name} » ?`}
        text="Le produit disparaîtra pour toujours. Pour le retirer seulement quelque temps, décochez plutôt « En vente ». Les commandes déjà passées ne changent pas."
        confirmLabel="Supprimer" busy={busy} onConfirm={remove} onClose={() => setConfirmDelete(false)}
      />
    )
  }

  return (
    <Modal title={product ? 'Modifier le produit' : 'Nouveau produit'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="flex items-center gap-4">
          {image
            ? <img src={image} alt="Photo du produit" className="size-24 shrink-0 rounded-lg bg-muted object-cover" />
            : <div className="flex size-24 shrink-0 items-center justify-center rounded-lg bg-muted text-sm text-muted-foreground">Sans photo</div>}
          <label className="btn btn-outline cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-primary">
            <Camera className="size-4" aria-hidden /> {uploading ? 'Envoi…' : image ? 'Changer la photo' : 'Ajouter une photo'}
            <input type="file" accept="image/*" className="sr-only" onChange={choosePhoto} disabled={uploading} />
          </label>
        </div>

        <div>
          <label className="label" htmlFor="name">Nom</label>
          <input className="field" id="name" name="name" defaultValue={product?.name} maxLength={200} required />
        </div>
        <div>
          <label className="label" htmlFor="description">Description</label>
          <textarea className="field" id="description" name="description" rows={3} defaultValue={product?.description} maxLength={2000} />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="label" htmlFor="price">Prix en euros</label>
            <input className="field" id="price" name="price" type="number" inputMode="decimal" min="0.01" max="9999" step="0.01" defaultValue={product?.price} required />
          </div>
          <div>
            <label className="label" htmlFor="unit">Vendu par</label>
            <input className="field" id="unit" name="unit" list="units" maxLength={50} value={unit} onChange={(event) => setUnit(event.target.value)} required />
            <datalist id="units">{units.map((u) => <option key={u} value={u} />)}</datalist>
          </div>
          <div>
            <label className="label" htmlFor="category">Catégorie</label>
            <select className="field" id="category" name="category" defaultValue={product?.category ?? 'viande'}>
              {Object.entries(CATEGORY_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="stock">Stock ({unit || 'unité'})</label>
            <input className="field" id="stock" name="stock" type="number" inputMode="decimal" min="0" max="99999"
              step={unit === 'kg' ? '0.001' : '1'} defaultValue={product?.stock_quantity ?? 0} required />
          </div>
        </div>
        <label className="flex min-h-11 cursor-pointer items-center gap-2">
          <input type="checkbox" name="on_sale" className="size-5 accent-primary" defaultChecked={product?.on_sale ?? true} />
          En vente dans la boutique
        </label>

        <details>
          <summary className="cursor-pointer py-2 font-medium">Traductions (facultatif)</summary>
          <p className="mb-3 text-sm text-muted-foreground">Une case vide affiche le texte français.</p>
          <div className="space-y-4">
            {([['nl', 'néerlandais'], ['en', 'anglais']] as const).map(([code, language]) => (
              <div key={code} className="space-y-4">
                <div>
                  <label className="label" htmlFor={`name_${code}`}>Nom en {language}</label>
                  <input className="field" id={`name_${code}`} name={`name_${code}`} defaultValue={product?.[`name_${code}`]} maxLength={200} />
                </div>
                <div>
                  <label className="label" htmlFor={`description_${code}`}>Description en {language}</label>
                  <textarea className="field" id={`description_${code}`} name={`description_${code}`} rows={2} defaultValue={product?.[`description_${code}`]} maxLength={2000} />
                </div>
              </div>
            ))}
          </div>
        </details>

        <div className="flex flex-col-reverse gap-2 border-t pt-4 sm:flex-row sm:justify-end">
          {product && (
            <button type="button" className="btn btn-ghost text-destructive sm:mr-auto" onClick={() => setConfirmDelete(true)}>Supprimer</button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose}>Fermer</button>
          <button className="btn btn-primary" disabled={busy || uploading}>{busy ? 'Enregistrement…' : 'Enregistrer'}</button>
        </div>
      </form>
    </Modal>
  )
}

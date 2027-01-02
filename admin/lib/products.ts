import { supabase } from '@/lib/supabase'

export type Category = 'viande' | 'legumes'

export const CATEGORY_LABELS: Record<Category, string> = { viande: 'Viande', legumes: 'Légumes et fruits' }

export interface Product {
  id: string
  name: string
  description: string
  price: number
  unit: string
  category: Category
  stock_quantity: number
  on_sale: boolean
  image: string
  name_nl: string
  description_nl: string
  name_en: string
  description_en: string
  created_at: string
}

export type ProductDraft = Omit<Product, 'id' | 'created_at'>

const COLUMNS = 'id, name, description, price, unit, category, stock_quantity, on_sale, image, name_nl, description_nl, name_en, description_en, created_at'
const PHOTO_BUCKET = 'product-photos'
const PHOTO_SIZE = 1200

// Une commande a changé le stock depuis l'affichage de la page
export class StockChangedError extends Error {}

export async function fetchProducts(): Promise<Product[]> {
  const { data, error } = await supabase.from('products').select(COLUMNS).order('name')
  if (error) throw error
  return data as Product[]
}

export async function createProduct(draft: ProductDraft): Promise<Product> {
  const { data, error } = await supabase.from('products').insert(draft).select(COLUMNS).single()
  if (error) throw error
  return data as Product
}

// N'envoie que ce qui a changé, pour ne pas écraser le stock réservé entre-temps par une commande
export async function updateProduct(product: Product, draft: Partial<ProductDraft>): Promise<Product> {
  const changes = Object.fromEntries(
    Object.entries(draft).filter(([key, value]) => product[key as keyof Product] !== value),
  )
  if (Object.keys(changes).length === 0) return product

  let query = supabase.from('products').update(changes).eq('id', product.id)
  if ('stock_quantity' in changes) query = query.eq('stock_quantity', product.stock_quantity)
  const { data, error } = await query.select(COLUMNS).maybeSingle()
  if (error) throw error
  if (!data) throw new StockChangedError()
  return data as Product
}

export async function deleteProduct(id: string) {
  const { error } = await supabase.from('products').delete().eq('id', id)
  if (error) throw error
}

// Réduit la photo avant l'envoi : une photo de téléphone pèse souvent plusieurs Mo
async function resizePhoto(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, PHOTO_SIZE / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Photo conversion failed'))), 'image/jpeg', 0.85),
  )
}

export async function uploadPhoto(file: File): Promise<string> {
  const path = `${crypto.randomUUID()}.jpg`
  const bucket = supabase.storage.from(PHOTO_BUCKET)
  const { error } = await bucket.upload(path, await resizePhoto(file), { contentType: 'image/jpeg', cacheControl: '31536000' })
  if (error) throw error
  return bucket.getPublicUrl(path).data.publicUrl
}

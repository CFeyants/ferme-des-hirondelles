import { Category, Product } from '@/data'
import { Locale, translations } from '@/lib/i18n/translations'
import { createClient } from '@/lib/supabase/client'

// Plus petite quantité vendue d'un produit au poids (en kg)
const MIN_WEIGHT = 0.25

interface ProductRow {
  id: string
  name: string
  description: string
  price: number
  unit: string
  category: Category
  image: string
  stock_quantity: number
  name_nl: string
  description_nl: string
  name_en: string
  description_en: string
}

const toProduct = (row: ProductRow): Product => ({
  id: row.id,
  name: row.name,
  description: row.description,
  price: row.price,
  unit: row.unit,
  category: row.category,
  image: row.image,
  inStock: row.stock_quantity >= (row.unit === 'kg' ? MIN_WEIGHT : 1),
  stockQuantity: row.stock_quantity,
  translations: {
    nl: { name: row.name_nl, description: row.description_nl },
    en: { name: row.name_en, description: row.description_en },
  },
})

// Les produits en vente, dans l'ordre de la boutique. Ils se gèrent dans le site administrateur.
export async function fetchProducts(): Promise<Product[]> {
  const { data, error } = await createClient()
    .from('products')
    .select('id, name, description, price, unit, category, image, stock_quantity, name_nl, description_nl, name_en, description_en')
    .eq('on_sale', true)
    .order('category', { ascending: false })
    .order('name')
  if (error) throw error
  return (data as ProductRow[]).map(toProduct)
}

export function localizeProduct(product: Product, locale: Locale) {
  const translated = locale === 'fr' ? undefined : product.translations[locale]
  const units: Record<string, string> = translations[locale].productUnits
  return {
    name: translated?.name || product.name,
    description: translated?.description || product.description,
    unit: units[product.unit] ?? product.unit,
  }
}

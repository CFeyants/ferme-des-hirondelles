export const formatPrice = (value: number) =>
  new Intl.NumberFormat('fr-BE', { style: 'currency', currency: 'EUR' }).format(value)

export const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('fr-BE', { dateStyle: 'medium', timeZone: 'Europe/Brussels' })

// "500 g", "1,5 kg", "2 × botte"
export function formatQuantity(quantity: number, unit: string): string {
  if (unit !== 'kg') return `${quantity.toLocaleString('fr-BE')} × ${unit}`
  if (quantity < 1) return `${Math.round(quantity * 1000)} g`
  return `${quantity.toLocaleString('fr-BE', { maximumFractionDigits: 3 })} kg`
}

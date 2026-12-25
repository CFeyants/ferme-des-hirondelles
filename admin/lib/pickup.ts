// La commande retient seulement « vendredi » ou « samedi ». Les dates sont manipulées
// sous la forme AAAA-MM-JJ, à l'heure de la ferme.

const DAY = 86_400_000

export const farmDate = (moment: Date) => moment.toLocaleDateString('sv-SE', { timeZone: 'Europe/Brussels' })

export const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * DAY).toISOString().slice(0, 10)

// Le retrait suit la commande : une commande passée le vendredi ou le samedi, quand la
// boutique est fermée, compte pour la semaine suivante.
export function pickupDate(order: { createdAt: string; pickupDate: string }): string {
  const ordered = farmDate(new Date(order.createdAt))
  const daysToFriday = (5 - new Date(ordered).getUTCDay() + 7) % 7 || 7
  return addDays(ordered, daysToFriday + (order.pickupDate === 'samedi' ? 1 : 0))
}

export const formatPickup = (date: string, weekday: 'short' | 'long' = 'long') =>
  new Date(date).toLocaleDateString('fr-BE', { weekday, day: 'numeric', month: weekday === 'long' ? 'long' : 'short', timeZone: 'UTC' })

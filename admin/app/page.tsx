'use client'

import { useState } from 'react'
import { Check, Download, Phone, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmModal, LoadError, Notice, PageHeader, Skeleton } from '@/components/ui'
import { downloadCsv } from '@/lib/csv'
import { formatPrice, formatQuantity } from '@/lib/format'
import {
  depositText, fetchOrders, groupByPickup, needsRefund, Order, orderStep, OrderUpdate, preparationList, retryRefund, Step, STEP_LABELS,
  updateOrder,
} from '@/lib/orders'
import { farmDate, formatPickup } from '@/lib/pickup'
import { useLoader } from '@/lib/useLoader'

const STEP_STYLES: Record<Step, string> = {
  awaiting: 'bg-muted text-muted-foreground',
  todo: 'bg-warning text-warning-foreground',
  ready: 'bg-accent text-accent-foreground',
  done: 'bg-muted text-muted-foreground',
  cancelled: 'bg-muted text-muted-foreground line-through',
}

const STEP_ORDER: Step[] = ['todo', 'ready', 'awaiting', 'done', 'cancelled']

// Une commande reste à traiter tant que l'acompte d'une annulation n'est pas remboursé
const isOpen = (order: Order) => ['awaiting', 'todo', 'ready'].includes(orderStep(order)) || needsRefund(order)

const REFUND_FAILED = 'L’acompte n’a pas pu être remboursé. Réessayez avec le bouton « Rembourser l’acompte » de la commande.'

// Ce que l'annulation fait de l'acompte
const cancelDepositText = ({ onlinePayment, payment, deposit }: Order) =>
  payment?.status === 'paid' ? ` Son acompte de ${formatPrice(payment.amount)} lui sera remboursé en ligne.`
  : !onlinePayment && deposit ? ' S’il a déjà versé un acompte, remboursez-le vous-même.'
  : ''

export default function OrdersPage() {
  const { data: orders, setData, failed, loading, reload } = useLoader(fetchOrders)
  const [chosenDate, setChosenDate] = useState<string>()
  const [showPast, setShowPast] = useState(false)
  const [busyId, setBusyId] = useState<string>()
  const [toCancel, setToCancel] = useState<Order>()

  const groups = groupByPickup(orders ?? [])
  const today = farmDate(new Date())
  // Un retrait passé reste visible tant qu'il contient une commande non terminée
  const dates = [...groups.keys()].filter((date) => showPast || date >= today || groups.get(date)!.some(isOpen))
  const hasPast = dates.length < groups.size
  const date = chosenDate && dates.includes(chosenDate) ? chosenDate : dates.find((d) => d >= today) ?? dates.at(-1)
  const dayOrders = [...(date ? groups.get(date)! : [])].sort((a, b) =>
    STEP_ORDER.indexOf(orderStep(a)) - STEP_ORDER.indexOf(orderStep(b)) || a.customerName.localeCompare(b.customerName, 'fr'))
  const toPrepare = preparationList(dayOrders)

  const replace = (saved: Order) => setData((current) => current?.map((o) => (o.id === saved.id ? saved : o)))

  const change = async (order: Order, update: OrderUpdate, message: string) => {
    setBusyId(order.id)
    try {
      const { order: saved, emailSent } = await updateOrder(order.id, update)
      replace(saved)
      if (needsRefund(saved)) toast.error(REFUND_FAILED, { duration: 15000 })
      toast.success(emailSent ? `${message}, client prévenu par e-mail` : message)
      if (emailSent === false) toast.warning('L’e-mail n’est pas parti. Prévenez le client par téléphone.', { duration: 10000 })
    } catch (error) {
      console.error(error)
      toast.error('Le changement n’a pas été enregistré. Réessayez.')
      reload()
    } finally {
      setBusyId(undefined)
      setToCancel(undefined)
    }
  }

  const refund = async (order: Order) => {
    setBusyId(order.id)
    try {
      const saved = await retryRefund(order.id)
      replace(saved)
      if (needsRefund(saved)) toast.error(REFUND_FAILED, { duration: 15000 })
      else toast.success('Remboursement demandé')
    } catch (error) {
      console.error(error)
      toast.error('La demande n’est pas passée. Réessayez.')
    } finally {
      setBusyId(undefined)
    }
  }

  const exportDay = () => downloadCsv(`commandes-${date}.csv`, [
    ['Commande', 'Client', 'Téléphone', 'E-mail', 'Produits', 'Total', 'Acompte', 'Solde', 'État'],
    ...dayOrders.map((o) => [
      o.id, o.customerName, o.customerPhone ?? '', o.customerEmail,
      o.items.map((i) => `${i.name} (${formatQuantity(i.quantity, i.unit)})`).join(', '),
      o.total, o.deposit ?? 0, o.remainingBalance ?? o.total, STEP_LABELS[orderStep(o)],
    ]),
  ])

  return (
    <>
      <PageHeader title="Commandes" loading={loading} onReload={reload}>
        <button type="button" className="btn btn-outline" onClick={exportDay} disabled={dayOrders.length === 0}>
          <Download className="size-4" aria-hidden /> Exporter
        </button>
      </PageHeader>

      {failed ? <LoadError onRetry={reload} /> : !orders ? <Skeleton /> : (
        <>
          <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Jour de retrait">
            {dates.map((d) => (
              <button
                key={d} type="button" aria-pressed={d === date} onClick={() => setChosenDate(d)}
                className={`btn ${d === date ? 'btn-primary' : 'btn-outline'}`}
              >
                {formatPickup(d, 'short')}
                <span className="text-sm opacity-80">({groups.get(d)!.filter((o) => orderStep(o) !== 'cancelled').length})</span>
              </button>
            ))}
            {(hasPast || showPast) && (
              <button type="button" className="btn btn-ghost" onClick={() => setShowPast(!showPast)}>
                {showPast ? 'Masquer les anciens retraits' : 'Anciens retraits'}
              </button>
            )}
          </div>

          {!date ? <Notice><p>Aucune commande à préparer pour l’instant.</p></Notice> : (
            <div className="grid gap-6 md:grid-cols-3">
              <section className="md:order-2">
                <div className="panel p-4 md:sticky md:top-4">
                  <h2 className="mb-2 text-lg font-semibold">Total à préparer</h2>
                  {toPrepare.length === 0 ? <p className="text-muted-foreground">Tout est prêt.</p> : (
                    <ul className="divide-y">
                      {toPrepare.map(({ name, unit, quantity }) => (
                        <li key={`${name}|${unit}`} className="flex justify-between gap-4 py-2">
                          <span>{name}</span>
                          <span className="shrink-0 text-right font-semibold tabular-nums">{formatQuantity(quantity, unit)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              <section className="space-y-4 md:col-span-2">
                <h2 className="text-lg font-semibold first-letter:uppercase">
                  {formatPickup(date)}{date < today && <span className="text-destructive"> (retrait passé)</span>}
                </h2>
                {dayOrders.map((order) => (
                  <OrderCard
                    key={order.id} order={order} busy={busyId === order.id}
                    onChange={(update, message) => change(order, update, message)}
                    onCancel={() => setToCancel(order)}
                    onRefund={() => refund(order)}
                  />
                ))}
              </section>
            </div>
          )}
        </>
      )}

      {toCancel && (
        <ConfirmModal
          title="Annuler cette commande ?"
          text={`La commande de ${toCancel.customerName} sera annulée et ses produits remis en stock.${cancelDepositText(toCancel)} Ce choix est définitif. ${toCancel.locale ? 'Le client sera prévenu par e-mail.' : 'Le client n’est pas prévenu automatiquement.'}`}
          confirmLabel="Annuler la commande"
          busy={busyId === toCancel.id}
          onConfirm={() => change(toCancel, { status: 'cancelled' }, 'Commande annulée')}
          onClose={() => setToCancel(undefined)}
        />
      )}
    </>
  )
}

function OrderCard({ order, busy, onChange, onCancel, onRefund }: {
  order: Order
  busy: boolean
  onChange: (update: OrderUpdate, message: string) => void
  onCancel: () => void
  onRefund: () => void
}) {
  const step = orderStep(order)

  return (
    <article className="panel p-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold break-words">{order.customerName}</h3>
          <p className="font-mono text-xs text-muted-foreground">{order.id}</p>
        </div>
        <span className={`shrink-0 rounded-full px-3 py-1 text-sm font-medium ${STEP_STYLES[step]}`}>{STEP_LABELS[step]}</span>
      </div>

      <ul className="mb-3 divide-y border-y">
        {order.items.map((item, index) => (
          <li key={index} className="flex justify-between gap-4 py-2">
            <span>{item.name}</span>
            <span className="shrink-0 text-right font-semibold tabular-nums">{formatQuantity(item.quantity, item.unit)}</span>
          </li>
        ))}
      </ul>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p>Total <strong>{formatPrice(order.total)}</strong></p>
          <p className={`text-sm ${needsRefund(order) ? 'text-destructive' : 'text-muted-foreground'}`}>{depositText(order)}</p>
        </div>
        {order.customerPhone && (
          <a className="btn btn-ghost px-2" href={`tel:${order.customerPhone.replace(/[^\d+]/g, '')}`}>
            <Phone className="size-4" aria-hidden /> {order.customerPhone}
          </a>
        )}
      </div>

      {needsRefund(order) && (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={onRefund}>
          <Undo2 className="size-4" aria-hidden /> Rembourser l’acompte
        </button>
      )}

      {step !== 'cancelled' && (
        <div className="flex flex-wrap gap-2">
          {step === 'todo' && (
            <button type="button" className="btn btn-primary flex-1" disabled={busy}
              onClick={() => onChange({ isPrepared: true, status: 'confirmed' }, 'Commande prête')}>
              <Check className="size-4" aria-hidden /> Commande prête
            </button>
          )}
          {step === 'ready' && (
            <button type="button" className="btn btn-primary flex-1" disabled={busy}
              onClick={() => onChange({ status: 'picked_up' }, 'Commande remise au client')}>
              <Check className="size-4" aria-hidden /> Remise et payée
            </button>
          )}
          {(step === 'ready' || step === 'done') && (
            <button type="button" className="btn btn-outline" disabled={busy}
              onClick={() => onChange(step === 'done' ? { status: 'confirmed' } : { isPrepared: false }, 'Retour à l’étape précédente')}>
              <Undo2 className="size-4" aria-hidden /> Revenir
            </button>
          )}
          {step !== 'done' && (
            <button type="button" className="btn btn-ghost text-destructive" disabled={busy} onClick={onCancel}>Annuler</button>
          )}
        </div>
      )}
    </article>
  )
}

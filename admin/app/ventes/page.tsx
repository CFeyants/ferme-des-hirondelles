'use client'

import { ReactNode, useState } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import { SalesChart } from '@/components/SalesChart'
import { LoadError, Notice, PageHeader, Skeleton } from '@/components/ui'
import { formatPrice, formatQuantity } from '@/lib/format'
import { fetchOrders } from '@/lib/orders'
import { farmDate, formatPickup } from '@/lib/pickup'
import { fetchProducts } from '@/lib/products'
import { Period, PERIODS, salesReport } from '@/lib/sales'
import { useLoader } from '@/lib/useLoader'

const loadAll = async () => {
  const [orders, products] = await Promise.all([fetchOrders(), fetchProducts()])
  return { orders, products }
}

const formatMonth = (key: string, month: 'short' | 'long') =>
  new Date(`${key}-01`).toLocaleDateString('fr-BE', { month, year: month === 'long' ? 'numeric' : undefined, timeZone: 'UTC' })

const formatDay = (key: string) =>
  new Date(key).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export default function SalesPage() {
  const { data, failed, loading, reload } = useLoader(loadAll)
  const [period, setPeriod] = useState<Period>('12w')

  return (
    <>
      <PageHeader title="Ventes" subtitle="Ventes en ligne seulement. Celles de la caisse n’y sont pas encore." loading={loading} onReload={reload} />
      <div className="mb-6 flex flex-wrap gap-2" role="group" aria-label="Période">
        {(Object.keys(PERIODS) as Period[]).map((key) => (
          <button key={key} type="button" aria-pressed={key === period} onClick={() => setPeriod(key)}
            className={`btn px-3 ${key === period ? 'btn-primary' : 'btn-outline'}`}>
            {PERIODS[key].label}
          </button>
        ))}
      </div>
      {failed ? <LoadError onRetry={reload} /> : !data ? <Skeleton /> : <Report {...data} period={period} />}
    </>
  )
}

function Report({ orders, products, period }: Awaited<ReturnType<typeof loadAll>> & { period: Period }) {
  const report = salesReport(orders, period, farmDate(new Date()))
  const { unit, previous } = PERIODS[period]
  const soldIds = new Set(report.products.map((p) => p.id))
  const unsold = products.filter((p) => p.on_sale && !soldIds.has(p.id))
  const best = report.products[0]?.total

  const pending = report.pending.count > 0 && (
    <p className="text-muted-foreground">
      Pas encore comptées : {report.pending.count} commande{report.pending.count > 1 ? 's' : ''} à remettre,
      pour {formatPrice(report.pending.total)}.
    </p>
  )

  if (report.orderCount === 0) {
    return (
      <Notice>
        <p>Aucune vente sur cette période. Une commande compte dès que vous la marquez « Remise et payée ».</p>
        {pending}
      </Notice>
    )
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 *:first:col-span-2 sm:grid-cols-3 sm:*:first:col-span-1">
        <Tile label="Ventes" value={formatPrice(report.total)}>
          {report.comparable && report.previousTotal > 0
            ? <Change current={report.total} previous={report.previousTotal} suffix={` par rapport ${previous}`} />
            : <span className="text-muted-foreground">Pas encore assez de recul pour comparer</span>}
        </Tile>
        <Tile label="Commandes remises" value={String(report.orderCount)} />
        <Tile label="Montant moyen" value={formatPrice(report.total / report.orderCount)} />
      </div>
      {pending}

      <section className="panel p-4">
        <h2 className="mb-6 text-lg font-semibold">{unit === 'week' ? 'Ventes par week-end de retrait' : 'Ventes par mois'}</h2>
        <SalesChart
          key={period}
          bars={report.buckets.map((bucket) => ({
            ...bucket,
            label: unit === 'week' ? formatDay(bucket.key) : formatMonth(bucket.key, 'short'),
            longLabel: unit === 'week' ? `Week-end du ${formatPickup(bucket.key).replace(/^\S+ /, '')}` : formatMonth(bucket.key, 'long'),
          }))}
        />
      </section>

      <div className="grid items-start gap-6 md:grid-cols-3">
        <section className="panel p-4 md:col-span-2">
          <h2 className="mb-2 text-lg font-semibold">Ce qui se vend le mieux</h2>
          <ol className="divide-y">
            {report.products.map((product) => (
              <li key={`${product.id}|${product.unit}`} className="py-3">
                <div className="flex justify-between gap-4">
                  <span className="font-medium">{product.name}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{formatPrice(product.total)}</span>
                </div>
                <div className="my-2 h-2 rounded-r bg-primary" style={{ width: `${(product.total / best) * 100}%` }} aria-hidden />
                <div className="flex justify-between gap-4 text-sm">
                  <span className="text-muted-foreground">{formatQuantity(product.quantity, product.unit)}</span>
                  {report.comparable && (product.previousTotal > 0
                    ? <Change current={product.total} previous={product.previousTotal} />
                    : <span className="text-muted-foreground">Pas vendu avant</span>)}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className="panel p-4">
          <h2 className="mb-2 text-lg font-semibold">En vente, mais aucun achat</h2>
          {unsold.length === 0 ? <p className="text-muted-foreground">Tous les produits ont été achetés au moins une fois.</p> : (
            <ul className="divide-y">
              {unsold.map((product) => (
                <li key={product.id} className="flex items-baseline justify-between gap-4 py-2">
                  <span>{product.name}</span>
                  {product.stock_quantity === 0 && <span className="shrink-0 text-sm text-muted-foreground">Stock épuisé</span>}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}

const Tile = ({ label, value, children }: { label: string; value: string; children?: ReactNode }) => (
  <div className="panel p-4">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className="text-2xl font-semibold">{value}</p>
    {children && <p className="mt-1 text-sm">{children}</p>}
  </div>
)

function Change({ current, previous, suffix = '' }: { current: number; previous: number; suffix?: string }) {
  const percent = Math.round((current / previous - 1) * 100)
  if (percent === 0) return <span className="text-muted-foreground">Stable{suffix}</span>
  const Icon = percent > 0 ? TrendingUp : TrendingDown
  return (
    <span>
      <Icon className="mr-1 inline size-4" aria-hidden />
      {percent > 0 ? '+' : '−'}{Math.abs(percent)} %<span className="text-muted-foreground">{suffix}</span>
    </span>
  )
}

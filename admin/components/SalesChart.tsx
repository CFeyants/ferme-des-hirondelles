'use client'

import { useState } from 'react'
import { formatPrice } from '@/lib/format'
import { niceMax } from '@/lib/sales'

export interface Bar {
  key: string
  label: string
  longLabel: string
  total: number
  orders: number
}

const countOrders = (count: number) => `${count} commande${count > 1 ? 's' : ''}`

export function SalesChart({ bars }: { bars: Bar[] }) {
  const [active, setActive] = useState<number>()
  const max = niceMax(Math.max(...bars.map((bar) => bar.total)))
  const labelStep = bars.length > 6 ? 3 : 1
  const center = active === undefined ? 0 : ((active + 0.5) / bars.length) * 100

  return (
    <>
      <div className="flex gap-2 text-xs text-muted-foreground tabular-nums">
        <div className="flex h-48 flex-col justify-between text-right" aria-hidden>
          {[max, max / 2, 0].map((tick) => <span key={tick} className="-my-2">{tick.toLocaleString('fr-BE')} €</span>)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative h-48" onMouseLeave={() => setActive(undefined)}>
            {['top-0', 'top-1/2', 'bottom-0'].map((position) => (
              <div key={position} className={`absolute inset-x-0 border-t ${position}`} aria-hidden />
            ))}
            <div className="absolute inset-0 flex">
              {bars.map((bar, index) => (
                <button
                  key={bar.key} type="button"
                  aria-label={`${bar.longLabel} : ${formatPrice(bar.total)}, ${countOrders(bar.orders)}`}
                  onMouseEnter={() => setActive(index)} onFocus={() => setActive(index)}
                  onBlur={() => setActive(undefined)} onClick={() => setActive(index)}
                  className="flex h-full flex-1 items-end justify-center px-px"
                >
                  <span
                    className={`block w-full max-w-10 rounded-t bg-primary transition-opacity ${active === undefined || active === index ? '' : 'opacity-50'}`}
                    style={{ height: `${(bar.total / max) * 100}%` }}
                  />
                </button>
              ))}
            </div>
            {active !== undefined && (
              <div
                aria-hidden
                className="pointer-events-none absolute -top-2 rounded-lg border bg-card px-3 py-2 text-sm whitespace-nowrap text-foreground shadow-md"
                style={{ left: `${center}%`, transform: `translateX(-${center}%)` }}
              >
                <p className="font-semibold">{formatPrice(bars[active].total)}</p>
                <p className="text-muted-foreground">{bars[active].longLabel}, {countOrders(bars[active].orders)}</p>
              </div>
            )}
          </div>
          <div className="mt-2 flex" aria-hidden>
            {bars.map((bar, index) => (
              <span key={bar.key} className="flex flex-1 justify-center whitespace-nowrap">
                {(bars.length - 1 - index) % labelStep === 0 && <span className="w-0 overflow-visible"><span className="block w-max -translate-x-1/2">{bar.label}</span></span>}
              </span>
            ))}
          </div>
        </div>
      </div>
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer py-2 font-medium">Voir les chiffres</summary>
        <table className="w-full tabular-nums">
          <thead>
            <tr className="border-b text-left">
              <th className="py-2 font-medium">Période</th>
              <th className="py-2 text-right font-medium">Commandes</th>
              <th className="py-2 text-right font-medium">Ventes</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((bar) => (
              <tr key={bar.key} className="border-b">
                <td className="py-2">{bar.longLabel}</td>
                <td className="py-2 text-right">{bar.orders}</td>
                <td className="py-2 text-right">{formatPrice(bar.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  )
}

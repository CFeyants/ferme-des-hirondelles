'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useStore } from '@/context/StoreContext'
import { useLanguage } from '@/context/LanguageContext'
import { Button } from '@/components/ui/button'
import { AlertTriangle, CheckCircle, Loader2, MapPin, Calendar, Printer } from 'lucide-react'
import { fetchOrder } from '@/lib/orders'

const PAYMENT_CHECKS = 8
const CHECK_INTERVAL_MS = 2000

export default function ConfirmationPage() {
  const { lastOrder, setLastOrder, refillCart } = useStore()
  const { t } = useLanguage()
  const router = useRouter()
  const [checking, setChecking] = useState(true)
  const order = checking ? null : lastOrder

  // Au retour de la page de paiement, l'adresse contient le numéro de la commande. La banque
  // peut répondre avec un peu de retard : on redemande quelques fois.
  useEffect(() => {
    let stopped = false
    const check = async () => {
      const id = new URLSearchParams(window.location.search).get('order')
      for (let i = 0; id && i < PAYMENT_CHECKS && !stopped; i++) {
        if (i > 0) await new Promise(resolve => setTimeout(resolve, CHECK_INTERVAL_MS))
        try {
          const current = await fetchOrder(id)
          if (stopped) return
          setLastOrder(current)
          if (current.payment?.status !== 'open') break
        } catch (error) {
          console.error('Failed to fetch order', error)
        }
      }
      if (!stopped) setChecking(false)
    }
    check()
    return () => { stopped = true }
  }, [])

  if (checking) {
    return (
      <div className="container mx-auto px-4 py-20 text-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin text-green-600 mx-auto mb-4" />
        <p>{t('confirmation.checking')}</p>
      </div>
    )
  }

  if (!order) {
    return (
      <div className="container mx-auto px-4 py-20 text-center">
        <h2 className="text-2xl font-bold mb-4">{t('common.error')}</h2>
        <p>{t('confirmation.error')}</p>
        <Link href="/"><Button className="mt-4">{t('common.backHome')}</Button></Link>
      </div>
    )
  }

  const paid = !order.onlinePayment || order.payment?.status === 'paid'
  if (order.status === 'cancelled' || !paid) {
    const outcome = order.status !== 'cancelled' ? 'pending' : paid ? 'cancelled' : 'failed'
    return (
      <div className="container mx-auto px-4 py-20 max-w-xl text-center">
        <AlertTriangle className="h-10 w-10 text-amber-600 mx-auto mb-4" />
        <h1 className="text-2xl font-bold mb-4">{t(`confirmation.${outcome}Title`)}</h1>
        <p className="mb-2">{t(`confirmation.${outcome}Text`)}</p>
        <p className="mb-6 font-mono text-stone-500">{order.id}</p>
        {outcome === 'failed' ? (
          <Button onClick={() => { refillCart(order.items); router.push('/boutique') }}>{t('confirmation.refill')}</Button>
        ) : (
          <Link href="/mon-compte"><Button>{t('account.title')}</Button></Link>
        )}
      </div>
    )
  }

  return (
    <div className="container mx-auto px-4 py-16 max-w-3xl">
      <div className="text-center space-y-6 mb-12">
        <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto text-green-600">
          <CheckCircle className="h-10 w-10" />
        </div>
        <h1 className="text-3xl md:text-4xl font-serif font-bold text-stone-900">{t('confirmation.title')}</h1>
        <p className="text-lg text-stone-600">
          {t('confirmation.subtitle')} <span className="font-mono font-bold text-stone-900">{order.id}</span>
        </p>
        {order.emailSent && (
          <p className="text-stone-600">{t('confirmation.emailSent')} <strong>{order.customerEmail}</strong></p>
        )}
      </div>

      <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
        <div className="p-6 bg-stone-50 border-b border-stone-200 flex justify-between items-center">
          <h2 className="font-bold text-lg">{t('confirmation.pickupDetails')}</h2>
          <Button variant="ghost" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4 mr-2" /> {t('confirmation.print')}
          </Button>
        </div>
        <div className="p-8 space-y-8">
          <div className="flex flex-col md:flex-row gap-8">
            <div className="flex-1 space-y-2">
              <div className="flex items-start gap-3">
                <MapPin className="h-5 w-5 text-green-600 mt-1" />
                <div>
                  <p className="font-bold">{t('confirmation.location')}</p>
                  <p>Ferme des Hirondelles</p>
                  <p>33 rue du Moulin, 1950 Crainhem</p>
                </div>
              </div>
            </div>
            <div className="flex-1 space-y-2">
              <div className="flex items-start gap-3">
                <Calendar className="h-5 w-5 text-green-600 mt-1" />
                <div>
                  <p className="font-bold">{t('confirmation.pickupDate')}</p>
                  <p className="capitalize">{order.pickupDate}</p>
                  <p className="text-sm text-stone-500">
                    {order.pickupDate === 'vendredi' ? t('confirmation.fridayTime') : t('confirmation.saturdayTime')}
                  </p>
                </div>
              </div>
            </div>
          </div>
          <div className="border-t pt-6">
            <h3 className="font-bold mb-4">{t('confirmation.products')}</h3>
            <div className="space-y-3">
              {order.items.map((item, idx) => (
                <div key={idx} className="flex justify-between text-sm">
                  <span>{item.quantity}x {item.name}</span>
                  <span className="font-mono">{(item.price * item.quantity).toFixed(2)}€</span>
                </div>
              ))}
            </div>
            <div className="border-t mt-4 pt-4 flex justify-between font-bold text-lg">
              <span>{t('confirmation.total')}</span>
              <span>{order.total.toFixed(2)}€</span>
            </div>
            {order.payment && (
              <div className="mt-2 space-y-1 text-sm text-stone-600">
                <div className="flex justify-between"><span>{t('confirmation.deposit')}</span><span>{order.payment.amount.toFixed(2)}€</span></div>
                <div className="flex justify-between"><span>{t('confirmation.balance')}</span><span>{(order.remainingBalance ?? 0).toFixed(2)}€</span></div>
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-12 text-center">
        <Link href="/"><Button variant="outline" className="mr-4">{t('confirmation.backHome')}</Button></Link>
        <Link href="/boutique"><Button>{t('confirmation.newOrder')}</Button></Link>
      </div>
    </div>
  )
}

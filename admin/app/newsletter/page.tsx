'use client'

import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { MonthlyNewsletter } from '@/components/MonthlyNewsletter'
import { ConfirmModal, LoadError, Notice, PageHeader, Skeleton } from '@/components/ui'
import { formatDate } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import { useLoader } from '@/lib/useLoader'

interface Subscriber {
  id: string
  email: string
  locale: 'fr' | 'nl' | 'en'
  subscribed_at: string
  requested_at: string | null // absent pour les inscriptions d'avant la confirmation par e-mail
}

const LANGUAGES = { fr: 'Français', nl: 'Néerlandais', en: 'Anglais' }

async function fetchSubscribers(): Promise<Subscriber[]> {
  const { data, error } = await supabase
    .from('newsletter_subscribers')
    .select('id, email, locale, subscribed_at, requested_at')
    .order('subscribed_at', { ascending: false })
  if (error) throw error
  return data as Subscriber[]
}

export default function NewsletterPage() {
  const { data: subscribers, setData, failed, loading, reload } = useLoader(fetchSubscribers)
  const [toDelete, setToDelete] = useState<Subscriber>()
  const [busy, setBusy] = useState(false)

  const remove = async ({ id }: Subscriber) => {
    setBusy(true)
    const { error } = await supabase.from('newsletter_subscribers').delete().eq('id', id)
    setBusy(false)
    setToDelete(undefined)
    if (error) {
      console.error(error)
      toast.error('L’adresse n’a pas été supprimée. Réessayez.')
      return
    }
    setData((current) => current?.filter((s) => s.id !== id))
    toast.success('Adresse supprimée')
  }

  return (
    <>
      <PageHeader title="Newsletter" loading={loading} onReload={reload} />

      <MonthlyNewsletter />

      <h2 className="text-lg font-semibold">Adresses non confirmées</h2>
      <p className="mb-4 max-w-prose text-muted-foreground">
        Ces personnes n’ont pas confirmé leur inscription : <strong>ne leur écrivez pas</strong>. Les inscrits confirmés sont dans Brevo.
      </p>

      {failed ? <LoadError onRetry={reload} /> : !subscribers ? <Skeleton /> : subscribers.length === 0 ? (
        <Notice><p>Aucune adresse.</p></Notice>
      ) : (
        <ul className="panel divide-y">
          {subscribers.map((subscriber) => (
            <li key={subscriber.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="font-medium break-all">{subscriber.email}</p>
                <p className="text-sm text-muted-foreground">{LANGUAGES[subscriber.locale]}, le {formatDate(subscriber.subscribed_at)}{!subscriber.requested_at && ', pendant la construction du site'}</p>
              </div>
              <button type="button" className="btn btn-ghost px-3 text-destructive" aria-label={`Supprimer ${subscriber.email}`} onClick={() => setToDelete(subscriber)}>
                <Trash2 className="size-5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}

      {toDelete && (
        <ConfirmModal
          title="Supprimer cette adresse ?" text={`${toDelete.email} sera effacée de la base.`}
          confirmLabel="Supprimer" busy={busy} onConfirm={() => remove(toDelete)} onClose={() => setToDelete(undefined)}
        />
      )}
    </>
  )
}

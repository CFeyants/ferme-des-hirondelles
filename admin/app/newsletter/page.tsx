'use client'

import { useState } from 'react'
import { Download, ExternalLink, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmModal, LoadError, Notice, PageHeader, Skeleton } from '@/components/ui'
import { downloadCsv } from '@/lib/csv'
import { formatDate } from '@/lib/format'
import { supabase } from '@/lib/supabase'
import { useLoader } from '@/lib/useLoader'

interface Subscriber {
  id: string
  email: string
  locale: 'fr' | 'nl' | 'en'
  subscribed_at: string
}

const LANGUAGES = { fr: 'Français', nl: 'Néerlandais', en: 'Anglais' }

async function fetchSubscribers(): Promise<Subscriber[]> {
  const { data, error } = await supabase
    .from('newsletter_subscribers')
    .select('id, email, locale, subscribed_at')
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

  const exportAll = () => downloadCsv(`newsletter-${new Date().toISOString().slice(0, 10)}.csv`, [
    ['E-mail', 'Langue', 'Inscription'],
    ...(subscribers ?? []).map((s) => [s.email, LANGUAGES[s.locale], formatDate(s.subscribed_at)]),
  ])

  return (
    <>
      <PageHeader title="Newsletter" subtitle={subscribers && `En attente de confirmation : ${subscribers.length}`} loading={loading} onReload={reload}>
        <button type="button" className="btn btn-outline" onClick={exportAll} disabled={!subscribers?.length}>
          <Download className="size-4" aria-hidden /> Exporter
        </button>
        <a className="btn btn-primary" href="https://app.brevo.com/" target="_blank" rel="noreferrer">
          <ExternalLink className="size-4" aria-hidden /> Ouvrir Brevo
        </a>
      </PageHeader>

      <p className="mb-6 max-w-prose text-muted-foreground">
        Les inscrits confirmés et l’envoi de la newsletter sont dans Brevo. Cette page montre les adresses
        qui n’ont pas encore cliqué sur le lien de confirmation.
      </p>

      {failed ? <LoadError onRetry={reload} /> : !subscribers ? <Skeleton /> : subscribers.length === 0 ? (
        <Notice><p>Aucune inscription en attente.</p></Notice>
      ) : (
        <ul className="panel divide-y">
          {subscribers.map((subscriber) => (
            <li key={subscriber.id} className="flex items-center justify-between gap-3 px-4 py-2">
              <div className="min-w-0">
                <p className="font-medium break-all">{subscriber.email}</p>
                <p className="text-sm text-muted-foreground">{LANGUAGES[subscriber.locale]}, le {formatDate(subscriber.subscribed_at)}</p>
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
          title="Supprimer cette adresse ?" text={`${toDelete.email} sera retirée des inscriptions en attente.`}
          confirmLabel="Supprimer" busy={busy} onConfirm={() => remove(toDelete)} onClose={() => setToDelete(undefined)}
        />
      )}
    </>
  )
}

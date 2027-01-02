'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/context/LanguageContext'
import { postNewsletter } from '@/lib/newsletter'

// Page ouverte par le lien de l'e-mail de confirmation. L'inscription demande un clic, car
// certaines messageries ouvrent d'elles-mêmes les liens qu'elles reçoivent.
export default function NewsletterConfirmPage() {
  const { t } = useLanguage()
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'invalid' | 'error'>('idle')

  const confirm = async () => {
    setStatus('loading')
    try {
      const id = new URLSearchParams(window.location.search).get('id')
      const res = await postNewsletter('/confirm', { id })
      setStatus(res.ok ? 'success' : res.status === 404 ? 'invalid' : 'error')
    } catch {
      setStatus('error')
    }
  }

  const done = status === 'success' || status === 'invalid'

  return (
    <div className="container mx-auto px-4 py-20 max-w-xl text-center">
      <h1 className="text-3xl font-serif font-bold text-stone-900 mb-4">{t('newsletter.confirmTitle')}</h1>
      <p className="text-stone-600 mb-8" role="status">
        {status === 'success' ? t('newsletter.confirmSuccess')
          : status === 'invalid' ? t('newsletter.confirmInvalid')
          : status === 'error' ? t('newsletter.error')
          : t('newsletter.confirmText')}
      </p>
      {done ? (
        <Button asChild variant="outline"><Link href="/">{t('common.backHome')}</Link></Button>
      ) : (
        <Button onClick={confirm} disabled={status === 'loading'} className="bg-green-700 hover:bg-green-800">
          {t('newsletter.confirmButton')}
        </Button>
      )}
    </div>
  )
}

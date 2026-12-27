'use client'

import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'

type Stage = 'loading' | 'login' | 'denied' | 'enroll' | 'verify' | 'ready' | 'error'

// Où en est la connexion ? Ce contrôle choisit seulement l'écran à montrer : les droits
// sont vérifiés par la base et par la fonction serveur à chaque demande.
async function currentStage(): Promise<Stage> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return 'login'

  const { data: isAdmin, error } = await supabase.rpc('is_admin_account')
  if (error) throw error
  if (!isAdmin) return 'denied'

  const { data: level, error: levelError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (levelError) throw levelError
  if (level.currentLevel === 'aal2') return 'ready'
  return level.nextLevel === 'aal2' ? 'verify' : 'enroll'
}

export function AdminGate({ children }: { children: ReactNode }) {
  const [stage, setStage] = useState<Stage>('loading')

  const refresh = useCallback(async () => {
    try {
      setStage(await currentStage())
    } catch (error) {
      console.error(error)
      setStage('error')
    }
  }, [])

  useEffect(() => {
    refresh()
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setStage('login')
    })
    return () => subscription.unsubscribe()
  }, [refresh])

  if (stage === 'ready') return <>{children}</>

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-8">
      <p className="mb-6 text-center font-serif text-2xl">Ferme des Hirondelles</p>
      <div className="panel p-6">
        {stage === 'loading' && <p role="status" className="text-center text-muted-foreground">Chargement…</p>}
        {stage === 'login' && <LoginForm onDone={refresh} />}
        {stage === 'enroll' && <EnrollForm onDone={refresh} />}
        {stage === 'verify' && <VerifyForm onDone={refresh} />}
        {stage === 'denied' && (
          <>
            <h1 className="mb-2 text-xl font-semibold">Accès réservé</h1>
            <p className="text-muted-foreground">Ce compte ne donne pas accès à la gestion de la ferme.</p>
          </>
        )}
        {stage === 'error' && (
          <>
            <p role="alert" className="mb-4">La connexion au serveur a échoué. Vérifiez votre connexion internet.</p>
            <button type="button" className="btn btn-primary w-full" onClick={refresh}>Réessayer</button>
          </>
        )}
      </div>
      {!['loading', 'login'].includes(stage) && (
        <button type="button" className="btn btn-ghost mt-4 self-center" onClick={() => supabase.auth.signOut({ scope: 'local' })}>
          Changer de compte
        </button>
      )}
    </main>
  )
}

const ErrorText = ({ children }: { children: string }) =>
  children ? <p role="alert" className="text-sm font-medium text-destructive">{children}</p> : null

function LoginForm({ onDone }: { onDone: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.signInWithPassword({
      email: String(form.get('email')).trim(),
      password: String(form.get('password')),
    })
    if (error) {
      setError(error.status === 400 ? 'E-mail ou mot de passe incorrect.' : 'La connexion a échoué. Réessayez dans un instant.')
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <h1 className="text-xl font-semibold">Gestion de la ferme</h1>
      <div>
        <label className="label" htmlFor="email">E-mail</label>
        <input className="field" id="email" name="email" type="email" autoComplete="username" required />
      </div>
      <div>
        <label className="label" htmlFor="password">Mot de passe</label>
        <input className="field" id="password" name="password" type="password" autoComplete="current-password" required />
      </div>
      <ErrorText>{error}</ErrorText>
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  )
}

function CodeForm({ factorId, onDone }: { factorId: string; onDone: () => Promise<void> }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get('code')).replace(/\s/g, '')
    setBusy(true)
    setError('')
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
    if (error) {
      setError('Ce code ne fonctionne pas. Attendez le code suivant, puis réessayez.')
      setBusy(false)
      return
    }
    await onDone()
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div>
        <label className="label" htmlFor="code">Code à 6 chiffres</label>
        <input
          className="field text-center text-xl tracking-widest"
          id="code" name="code" inputMode="numeric" autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}" title="6 chiffres" required autoFocus
        />
      </div>
      <ErrorText>{error}</ErrorText>
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? 'Vérification…' : 'Valider'}</button>
    </form>
  )
}

function VerifyForm({ onDone }: { onDone: () => Promise<void> }) {
  const [factorId, setFactorId] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data }) => {
      if (data?.totp[0]) setFactorId(data.totp[0].id)
      else setError('La vérification n’a pas pu démarrer. Rechargez la page.')
    })
  }, [])

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Double vérification</h1>
      <p className="text-muted-foreground">Ouvrez votre application d’authentification et recopiez le code affiché.</p>
      <ErrorText>{error}</ErrorText>
      {factorId && <CodeForm factorId={factorId} onDone={onDone} />}
    </div>
  )
}

function EnrollForm({ onDone }: { onDone: () => Promise<void> }) {
  const [factor, setFactor] = useState<{ id: string; totp: { qr_code: string; secret: string; uri: string } }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const start = async () => {
    setBusy(true)
    setError('')
    try {
      // Une activation abandonnée en cours de route bloquerait la suivante
      const { data: factors, error: listError } = await supabase.auth.mfa.listFactors()
      if (listError) throw listError
      for (const { id, status } of factors.all) {
        if (status === 'unverified') await supabase.auth.mfa.unenroll({ factorId: id })
      }
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'Ferme des Hirondelles' })
      if (error) throw error
      setFactor(data)
    } catch (error) {
      console.error(error)
      setError('L’activation n’a pas pu démarrer. Réessayez dans un instant.')
    } finally {
      setBusy(false)
    }
  }

  if (!factor) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Protéger votre compte</h1>
        <p className="text-muted-foreground">
          Les commandes contiennent les coordonnées des clients. En plus du mot de passe, un code affiché sur votre
          téléphone vous sera demandé.
        </p>
        <p className="text-muted-foreground">
          Installez d’abord une application d’authentification sur votre téléphone, par exemple Google Authenticator
          ou Microsoft Authenticator.
        </p>
        <ErrorText>{error}</ErrorText>
        <button type="button" className="btn btn-primary w-full" onClick={start} disabled={busy}>
          L’application est installée
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Relier votre téléphone</h1>
      <p className="text-muted-foreground">Dans l’application d’authentification, ajoutez un compte et scannez ce carré.</p>
      <img src={factor.totp.qr_code} alt="QR code à scanner" className="mx-auto size-48 rounded-lg bg-white p-2" />
      <details className="text-sm">
        <summary className="cursor-pointer py-2 font-medium">Vous êtes déjà sur ce téléphone ?</summary>
        <a className="btn btn-outline my-2 w-full" href={factor.totp.uri}>Ouvrir dans l’application</a>
        <p>Ou recopiez cette clé dans l’application :</p>
        <p className="mt-1 rounded-lg bg-muted p-3 font-mono break-all select-all">{factor.totp.secret}</p>
      </details>
      <CodeForm factorId={factor.id} onDone={onDone} />
    </div>
  )
}

// N'accepte qu'une page de ce site : un lien piégé pourrait sinon envoyer le
// visiteur vers un autre site, ou exécuter du code (« javascript: »).
export function safePath(path: string | null, fallback: string): string {
  if (!path?.startsWith('/')) return fallback
  try {
    const { origin, pathname, search, hash } = new URL(path, 'http://localhost')
    return origin === 'http://localhost' && !pathname.startsWith('//') ? pathname + search + hash : fallback
  } catch {
    return fallback
  }
}

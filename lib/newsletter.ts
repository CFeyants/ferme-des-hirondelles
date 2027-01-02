const NEWSLETTER_URL = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/functions/v1/make-server-eb0bde5e/newsletter`

export const postNewsletter = (path: '' | '/confirm', body: unknown) =>
  fetch(`${NEWSLETTER_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

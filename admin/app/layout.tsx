import type { Metadata, Viewport } from 'next'
import { Toaster } from 'sonner'
import { AdminGate } from '@/components/AdminGate'
import { Shell } from '@/components/Shell'
import './globals.css'

export const metadata: Metadata = {
  title: 'Gestion · Ferme des Hirondelles',
  robots: { index: false, follow: false },
}

export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body className="min-h-dvh font-sans antialiased">
        <AdminGate>
          <Shell>{children}</Shell>
        </AdminGate>
        <Toaster position="top-center" theme="system" richColors />
      </body>
    </html>
  )
}

'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { ChartColumn, ClipboardList, LogOut, Mail, Package } from 'lucide-react'
import { supabase } from '@/lib/supabase'

const PAGES = [
  { href: '/', label: 'Commandes', icon: ClipboardList },
  { href: '/ventes', label: 'Ventes', icon: ChartColumn },
  { href: '/produits', label: 'Produits', icon: Package },
  { href: '/newsletter', label: 'Newsletter', icon: Mail },
]

export function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  return (
    <div className="pb-24 md:pb-8">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-2">
          <p className="font-serif text-lg">Ferme des Hirondelles</p>
          {/* En bas de l'écran sur téléphone, à portée du pouce */}
          <nav
            aria-label="Pages"
            className="fixed inset-x-0 bottom-0 z-10 flex border-t bg-card pb-[env(safe-area-inset-bottom)] md:static md:gap-2 md:border-0 md:pb-0"
          >
            {PAGES.map(({ href, label, icon: Icon }) => (
              <Link
                key={href}
                href={href}
                aria-current={pathname === href ? 'page' : undefined}
                className="flex flex-1 flex-col items-center gap-1 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground aria-[current]:text-primary md:flex-row md:gap-2 md:rounded-lg md:px-4 md:text-base md:aria-[current]:bg-accent md:aria-[current]:text-accent-foreground"
              >
                <Icon className="size-5" aria-hidden /> {label}
              </Link>
            ))}
          </nav>
          <button type="button" className="btn btn-ghost -mr-2 px-2" onClick={() => supabase.auth.signOut({ scope: 'local' })}>
            <LogOut className="size-5" aria-hidden /> <span className="text-sm">Déconnexion</span>
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
    </div>
  )
}

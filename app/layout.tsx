import './globals.css'
import { Inter, Montserrat } from 'next/font/google'
import type { Viewport } from 'next'
import Providers from './providers'
import ThemeSync from './components/ThemeSync'

const inter = Inter({ 
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-inter',
})

const montserrat = Montserrat({
  subsets: ['latin'],
  display: 'swap',
  variable: '--font-montserrat',
})

export const metadata = {
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#16a34a' },
    { media: '(prefers-color-scheme: dark)', color: '#052e16' },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="cs" className={`scroll-smooth ${inter.variable} ${montserrat.variable}`} suppressHydrationWarning>
      <body className={`${inter.className} text-stone-900 antialiased font-sans`} suppressHydrationWarning>
        <Providers>
          <ThemeSync />
          {children}
        </Providers>
      </body>
    </html>
  )
}

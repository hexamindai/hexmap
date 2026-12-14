import type { Metadata } from "next"
import { Architects_Daughter, Hanken_Grotesk, JetBrains_Mono } from "next/font/google"
import "./globals.css"

const sans = Hanken_Grotesk({ subsets: ["latin"], variable: "--sans" })
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--mono" })
const hand = Architects_Daughter({ subsets: ["latin"], weight: "400", variable: "--hand" })

export const metadata: Metadata = {
  title: "hexmap: one map for your team's coding agents",
  description:
    "hexmap connects your team's coding agents, tasks and tools into one live graph, and gates what agents may do.",
  icons: { icon: "/icon.png" },
  openGraph: {
    title: "hexmap",
    description:
      "One map for your team's coding agents: who works on what, every link, every tool call gated.",
    images: ["/media/hexmap-loop-poster.jpg"],
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${hand.variable}`}>
      <body>{children}</body>
    </html>
  )
}

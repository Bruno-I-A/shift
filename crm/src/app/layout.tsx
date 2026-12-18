import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Geist, Geist_Mono } from "next/font/google";
import { COOKIE_TEMA, lerTema } from "@/lib/tema";

import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Shift CRM", template: "%s · Shift CRM" },
  description: "Quadro dos projetos e clientes da Shift.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const tema = lerTema((await cookies()).get(COOKIE_TEMA)?.value);
  return (
    // O botão de tema troca o atributo no navegador; a hidratação não deve reclamar.
    <html lang="pt-BR" data-theme={tema} suppressHydrationWarning className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">{children}</body>
    </html>
  );
}

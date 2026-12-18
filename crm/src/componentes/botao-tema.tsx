"use client";

import { useState } from "react";

import { COOKIE_TEMA, type Tema } from "@/lib/tema";

export function BotaoTema({ inicial }: { inicial: Tema }) {
  const [tema, setTema] = useState(inicial);
  const outro: Tema = tema === "claro" ? "escuro" : "claro";

  function trocar() {
    document.documentElement.dataset.theme = outro;
    document.cookie = `${COOKIE_TEMA}=${outro}; path=/; max-age=31536000; samesite=lax`;
    setTema(outro);
  }

  return (
    <button
      type="button"
      onClick={trocar}
      aria-label={`Usar tema ${outro}`}
      className="inline-flex shrink-0 items-center gap-2 rounded-md px-2 py-2 text-sm text-suave transition-colors hover:bg-superficie-2 hover:text-texto lg:px-3"
    >
      <svg viewBox="0 0 24 24" className="size-4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {outro === "claro" ? (
          <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        ) : (
          <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z" />
        )}
      </svg>
      <span className="hidden lg:inline">Tema {outro}</span>
    </button>
  );
}

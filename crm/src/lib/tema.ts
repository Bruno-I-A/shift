/** O tema escolhido mora num cookie para o servidor já entregar a página na cor certa, sem piscar. */
export type Tema = "claro" | "escuro";

export const COOKIE_TEMA = "crm_tema";

/** Claro é o padrão; só muda quem escolheu o escuro. */
export const lerTema = (valor: string | undefined): Tema => (valor === "escuro" ? "escuro" : "claro");

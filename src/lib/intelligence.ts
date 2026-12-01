export interface HistoryLike {
  itemCode: string;
  description: string;
  unitPrice: number;
  supplierId: number | null;
  supplierName: string;
  purchasedAt: string;
}

export interface SupplierLike {
  id: number;
  categories: string[];
  active: boolean;
}

const CATEGORY_RULES: { category: string; keywords: string[] }[] = [
  {
    category: "Peças e Veículos",
    keywords: [
      "pneu",
      "filtro",
      "pastilha",
      "freio",
      "bateria",
      "amortecedor",
      "embreagem",
      "radiador",
      "lona",
      "retentor",
      "mangueira",
      "farol",
      "combustivel",
      "combustível",
      "diesel",
      "arla",
      "graxa",
    ],
  },
  {
    category: "Serviços",
    keywords: [
      "servico",
      "serviço",
      "manutencao",
      "manutenção",
      "instalacao",
      "instalação",
      "mao de obra",
      "mão de obra",
      "reparo",
      "troca do",
      "locacao",
      "locação",
      "calibracao",
      "calibração",
    ],
  },
  {
    category: "Construção Civil",
    keywords: [
      "cimento",
      "areia",
      "brita",
      "tijolo",
      "bloco",
      "argamassa",
      "concreto",
      "vergalhao",
      "vergalhão",
      "aço",
      "aco",
      "telha",
      "gesso",
      "reboco",
      "tinta",
      "massa corrida",
      "piso",
      "ceramica",
      "cerâmica",
      "madeira",
      "prego",
      "cal",
      "impermeabilizante",
    ],
  },
  {
    category: "Elétrica e Iluminação",
    keywords: [
      "cabo",
      "fio",
      "disjuntor",
      "tomada",
      "interruptor",
      "led",
      "lampada",
      "lâmpada",
      "luminaria",
      "luminária",
      "quadro eletrico",
      "quadro elétrico",
      "eletroduto",
      "transformador",
      "nobreak",
      "sensor",
      "refletor",
    ],
  },
  {
    category: "Hidráulica",
    keywords: [
      "tubo",
      "pvc",
      "joelho",
      "registro",
      "torneira",
      "valvula",
      "válvula",
      "bomba",
      "caixa d'agua",
      "sifao",
      "sifão",
      "conexao",
      "conexão",
      "ralo",
      "flange",
    ],
  },
  {
    category: "Materiais de Escritório",
    keywords: [
      "papel",
      "sulfite",
      "caneta",
      "toner",
      "cartucho",
      "grampeador",
      "pasta",
      "caderno",
      "envelope",
      "etiqueta",
      "post-it",
      "lapis",
      "lápis",
      "marcador",
      "escritorio",
      "escritório",
      "impressao",
      "impressão",
    ],
  },
  {
    category: "TI e Informática",
    keywords: [
      "notebook",
      "computador",
      "desktop",
      "monitor",
      "teclado",
      "mouse",
      "ssd",
      "memoria",
      "memória",
      "roteador",
      "switch",
      "cabo de rede",
      "impressora",
      "webcam",
      "headset",
      "licenca",
      "licença",
      "servidor",
    ],
  },
  {
    category: "EPIs e Segurança",
    keywords: [
      "luva",
      "capacete",
      "bota",
      "botina",
      "oculos",
      "óculos",
      "protetor",
      "mascara",
      "máscara",
      "cinto de seguranca",
      "colete",
      "extintor",
      "epi",
      "uniforme",
    ],
  },
  {
    category: "Manutenção e Ferramentas",
    keywords: [
      "parafuso",
      "porca",
      "arruela",
      "furadeira",
      "esmerilhadeira",
      "chave",
      "alicate",
      "martelo",
      "disco de corte",
      "lubrificante",
      "oleo",
      "óleo",
      "rolamento",
      "correia",
      "solda",
      "compressor",
    ],
  },
  {
    category: "Limpeza e Copa",
    keywords: [
      "detergente",
      "desinfetante",
      "agua sanitaria",
      "água sanitária",
      "saco de lixo",
      "papel toalha",
      "papel higienico",
      "sabonete",
      "alcool",
      "álcool",
      "cafe",
      "café",
      "acucar",
      "açúcar",
      "copo descartavel",
    ],
  },
];

export function normalizeText(str: string): string {
  return (str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyItemCategory(code: string, description: string): string {
  // casa palavras inteiras (aceita plural simples) para evitar "cal" casar com "calibração"
  const padded = ` ${normalizeText(`${code} ${description}`)} `;
  for (const rule of CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      const k = normalizeText(kw);
      if (padded.includes(` ${k} `) || padded.includes(` ${k}s `) || padded.includes(` ${k}es `)) {
        return rule.category;
      }
    }
  }
  return "Suprimentos Gerais";
}

function tokenSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeText(a).split(" ").filter((t) => t.length > 2));
  const tokensB = new Set(normalizeText(b).split(" ").filter((t) => t.length > 2));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union === 0 ? 0 : intersection / union;
}

export interface ItemLike {
  code: string;
  description: string;
  qty: number;
}

export interface EnrichedItem {
  category: string;
  estUnitPrice: number;
  lastPrice: number | null;
  lastSupplier: string | null;
}

/** Classifica o item e procura a última compra parecida no histórico. */
export function enrichItem(item: ItemLike, history: HistoryLike[]): EnrichedItem {
  const category = classifyItemCategory(item.code, item.description);
  const codeKey = normalizeText(item.code);
  const matches = history
    .filter((h) => {
      if (codeKey && normalizeText(h.itemCode) === codeKey) return true;
      return tokenSimilarity(h.description, item.description) >= 0.5;
    })
    .sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt));
  const last = matches[0];
  return {
    category,
    estUnitPrice: last ? last.unitPrice : 0,
    lastPrice: last ? last.unitPrice : null,
    lastSupplier: last ? last.supplierName || null : null,
  };
}

export interface SupplierSuggestion {
  supplierId: number;
  score: number;
  reasons: string[];
}

/** Sugere fornecedores pela categoria dos itens e pelo histórico de compras. */
export function suggestSuppliers(
  itemsIn: { description: string; code: string; category: string }[],
  history: HistoryLike[],
  suppliers: SupplierLike[]
): SupplierSuggestion[] {
  const cats = new Set(itemsIn.map((i) => i.category));
  const histCount = new Map<number, number>();
  for (const it of itemsIn) {
    const codeKey = normalizeText(it.code);
    for (const h of history) {
      if (h.supplierId == null) continue;
      if ((codeKey && normalizeText(h.itemCode) === codeKey) || tokenSimilarity(h.description, it.description) >= 0.5) {
        histCount.set(h.supplierId, (histCount.get(h.supplierId) ?? 0) + 1);
      }
    }
  }
  return suppliers
    .filter((s) => s.active)
    .map((s) => {
      const reasons: string[] = [];
      let score = 0;
      const matched = s.categories.filter((c) => cats.has(c));
      if (matched.length) {
        score += 50;
        reasons.push(`Categoria: ${matched.join(", ")}`);
      }
      const h = histCount.get(s.id) ?? 0;
      if (h) {
        score += 30 + Math.min(h * 5, 20);
        reasons.push(`Já forneceu item parecido (${h}x)`);
      }
      return { supplierId: s.id, score, reasons };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score);
}

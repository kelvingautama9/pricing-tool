import {
  BASE_PRICE_TABLE,
  SUBSTANCE_90_PRICE_TABLE,
  CustomerDiscountItem,
  FluteType,
  MidLayerMaterial,
  OuterLayerMaterial,
  OUTER_LAYER_OPTIONS,
  MID_LAYER_OPTIONS,
  PricingInput,
  calculateCartonPricing,
  formatRupiah,
  resolveCustomerEffectiveMargin,
} from './pricingEngine';

// Dynamic Context Sniffer & Anti-Hallucination Engine
export interface WebAppContext {
  appTitle: string;
  metaDescription: string;
  currentPath: string;
  detectedDomain: 'ecommerce' | 'coding' | 'analytics' | 'productivity' | 'general';
  activePageSummary: string;
}

export interface StoredBatchItem {
  id: string;
  name: string;
  topLayer: OuterLayerMaterial;
  flute1Layer?: MidLayerMaterial;
  midLayer: MidLayerMaterial;
  flute2Layer?: MidLayerMaterial;
  botLayer: OuterLayerMaterial;
  flute: FluteType;
  sheetLengthMm: number;
  sheetWidthMm: number;
  marginPercent?: number;
  quantityPcs?: number;
}

const DEFAULT_STORED_BATCH_ITEMS: StoredBatchItem[] = [
  {
    id: 'batch-1',
    name: 'Item 1',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    flute: 'B/F',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
  },
  {
    id: 'batch-2',
    name: 'Item 2',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    flute: 'B/F',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
  },
  {
    id: 'batch-3',
    name: 'Item 3',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    flute: 'B/F',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
  },
];

export function readStoredBatchItems(): StoredBatchItem[] {
  if (typeof window === 'undefined') return DEFAULT_STORED_BATCH_ITEMS;
  try {
    const raw = localStorage.getItem('mypak_batch_items_v2');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch {
    // Ignore storage error
  }
  return DEFAULT_STORED_BATCH_ITEMS;
}

export function detectCurrentWebContext(): WebAppContext {
  if (typeof window === 'undefined') {
    return {
      appTitle: 'MYPAK Sheet Pricing Calculator',
      metaDescription: '',
      currentPath: '/',
      detectedDomain: 'general',
      activePageSummary: '',
    };
  }

  const title = document.title || 'MYPAK Sheet Pricing Calculator';
  const metaDesc =
    document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
  const path = window.location.pathname;

  const combined = `${title} ${metaDesc} ${path}`.toLowerCase();
  let domain: WebAppContext['detectedDomain'] = 'general';

  if (/shop|store|product|cart|harga|checkout|katalog|pricing|sheet/i.test(combined)) {
    domain = 'ecommerce';
  } else if (/code|developer|api|git|terminal|debug|function/i.test(combined)) {
    domain = 'coding';
  } else if (/metric|dashboard|chart|analisis|report|sql|data/i.test(combined)) {
    domain = 'analytics';
  } else if (/task|note|calendar|doc|project|todo|crm/i.test(combined)) {
    domain = 'productivity';
  }

  const mainHeadings = Array.from(document.querySelectorAll('h1, h2'))
    .slice(0, 3)
    .map((el) => el.textContent?.trim())
    .filter(Boolean)
    .join(' | ');

  return {
    appTitle: title,
    metaDescription: metaDesc,
    currentPath: path,
    detectedDomain: domain,
    activePageSummary: mainHeadings,
  };
}

/**
 * 1. SMART CONTEXT ROUTER / MINI-RAG LOKAL (Saves up to 80% input tokens while keeping 100% accuracy)
 * & 2. DETERMINISTIC PRE-CALCULATION ENGINE (100% Exact TypeScript Math Execution before LLM call)
 */
export interface DetectedSpecAction {
  topLayer: OuterLayerMaterial;
  flute1Layer?: MidLayerMaterial;
  midLayer: MidLayerMaterial;
  flute2Layer?: MidLayerMaterial;
  botLayer: OuterLayerMaterial;
  flute: FluteType;
  marginPercent?: number;
  customerId?: string | null;
  customerName?: string;
  sheetLengthMm?: number;
  sheetWidthMm?: number;
  label: string;
  pricePerM2: number;
}

const VALID_OUTER_SET = new Set<string>(OUTER_LAYER_OPTIONS.map((o) => o.id));
const VALID_MID_SET = new Set<string>(MID_LAYER_OPTIONS.map((m) => m.id));

function parseExplicitMarginFromPrompt(promptText?: string): number | null {
  if (!promptText) return null;
  // Match explicit discount/margin expressions in user prompt e.g. "diskon -2.5%", "margin 5%", "-2,5%"
  const m =
    promptText.match(/(?:diskon|margin)\s*([+-]?\d+(?:[.,]\d+)?)\s*%/i) ||
    promptText.match(/(?:^|\s)([+-]\d+(?:[.,]\d+)?)\s*%/);
  if (!m) return null;
  const val = parseFloat(m[1].replace(',', '.'));
  if (!Number.isFinite(val)) return null;
  if (/diskon/i.test(m[0]) && val > 0 && !m[1].startsWith('+')) {
    return -val;
  }
  return val;
}

export function extractSpecsFromText(
  text: string,
  defaultFlute: FluteType = 'B/F',
  defaultMargin = 0,
  activeCustomer?: CustomerDiscountItem | null,
  defaultLengthMm?: number,
  defaultWidthMm?: number,
  userPromptText?: string
): DetectedSpecAction[] {
  if (!text) return [];
  const results: DetectedSpecAction[] = [];
  const seen = new Set<string>();
  const batchItems = readStoredBatchItems();

  // Check if user prompt explicitly requested a margin/discount percentage
  const promptExplicitMargin = parseExplicitMarginFromPrompt(userPromptText);

  // Detect if text mentions a specific flute near the spec or globally
  const combinedSource = `${userPromptText || ''} ${text}`;
  let detectedFlute: FluteType = defaultFlute;
  if (/\bCB\s*\/?\s*F(?:lute)?\b/i.test(combinedSource) || /\bdouble\s*wall\b/i.test(combinedSource)) {
    detectedFlute = 'CB/F';
  } else if (/\bE\s*\/?\s*F(?:lute)?\b/i.test(combinedSource) || /\bE-Flute\b/i.test(combinedSource)) {
    detectedFlute = 'E/F';
  } else if (/\bC\s*\/?\s*F(?:lute)?\b/i.test(combinedSource) || /\bC-Flute\b/i.test(combinedSource)) {
    detectedFlute = 'C/F';
  } else if (/\bB\s*\/?\s*F(?:lute)?\b/i.test(combinedSource) || /\bB-Flute\b/i.test(combinedSource)) {
    detectedFlute = 'B/F';
  }

  // Helper to resolve exact margin & override identical to Kalkulator Utama & Multi Item
  const resolveExactSpecPricing = (spec: {
    topLayer: OuterLayerMaterial;
    flute1Layer?: MidLayerMaterial;
    midLayer: MidLayerMaterial;
    flute2Layer?: MidLayerMaterial;
    botLayer: OuterLayerMaterial;
    flute: FluteType;
  }) => {
    // Check if this spec matches a row in Multi-Item
    const matchedBatchRow = batchItems.find((b) =>
      spec.flute === 'CB/F'
        ? b.flute === 'CB/F' &&
          b.topLayer === spec.topLayer &&
          (b.flute1Layer || 'M125') === (spec.flute1Layer || 'M125') &&
          b.midLayer === spec.midLayer &&
          (b.flute2Layer || 'M125') === (spec.flute2Layer || 'M125') &&
          b.botLayer === spec.botLayer
        : b.flute !== 'CB/F' &&
          b.topLayer === spec.topLayer &&
          b.midLayer === spec.midLayer &&
          b.botLayer === spec.botLayer
    );

    const effectiveFlute =
      spec.flute === 'CB/F'
        ? 'CB/F'
        : matchedBatchRow && !/\b[BCE]\s*\/?\s*F(?:lute)?\b/i.test(combinedSource)
        ? matchedBatchRow.flute
        : spec.flute;

    let effectiveMargin = defaultMargin;
    let overrideActive = false;
    let resolvedCustomerId: string | null | undefined = activeCustomer ? activeCustomer.id : null;

    if (promptExplicitMargin !== null) {
      effectiveMargin = promptExplicitMargin;
      overrideActive = false;
      resolvedCustomerId = null;
    } else if (activeCustomer) {
      const resolved = resolveCustomerEffectiveMargin(activeCustomer, {
        ...spec,
        flute: effectiveFlute,
      });
      effectiveMargin = resolved.effectiveMarginPercent;
      overrideActive = resolved.customerSpecial275EfOverrideActive;
      resolvedCustomerId = activeCustomer.id;
    }

    const sheetLengthMm = matchedBatchRow?.sheetLengthMm || defaultLengthMm;
    const sheetWidthMm = matchedBatchRow?.sheetWidthMm || defaultWidthMm;

    const calc = calculateCartonPricing({
      topLayer: spec.topLayer,
      flute1Layer: effectiveFlute === 'CB/F' ? spec.flute1Layer || 'M125' : undefined,
      midLayer: spec.midLayer,
      flute2Layer: effectiveFlute === 'CB/F' ? spec.flute2Layer || 'M125' : undefined,
      botLayer: spec.botLayer,
      flute: effectiveFlute,
      marginPercent: effectiveMargin,
      customerSpecial275EfOverrideActive: overrideActive,
      sheetLengthMm,
      sheetWidthMm,
    });

    return {
      calc,
      effectiveFlute,
      effectiveMargin,
      resolvedCustomerId,
      sheetLengthMm,
      sheetWidthMm,
    };
  };

  // 1. Check 5-Layer Double Wall specs first: Top/Flute1/Mid/Flute2/Bot
  const regex5 =
    /\b([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\b/g;
  let m5: RegExpExecArray | null;
  while ((m5 = regex5.exec(text)) !== null) {
    const top = m5[1].toUpperCase() as OuterLayerMaterial;
    const f1 = m5[2].toUpperCase() as MidLayerMaterial;
    const mid = m5[3].toUpperCase() as MidLayerMaterial;
    const f2 = m5[4].toUpperCase() as MidLayerMaterial;
    const bot = m5[5].toUpperCase() as OuterLayerMaterial;

    if (
      !VALID_OUTER_SET.has(top) ||
      !VALID_MID_SET.has(f1) ||
      !VALID_MID_SET.has(mid) ||
      !VALID_MID_SET.has(f2) ||
      !VALID_OUTER_SET.has(bot)
    ) {
      continue;
    }

    const {
      calc,
      effectiveMargin,
      resolvedCustomerId,
      sheetLengthMm,
      sheetWidthMm,
    } = resolveExactSpecPricing({
      topLayer: top,
      flute1Layer: f1,
      midLayer: mid,
      flute2Layer: f2,
      botLayer: bot,
      flute: 'CB/F',
    });

    const key = `${top}/${f1}/${mid}/${f2}/${bot}-CB/F-${effectiveMargin}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (calc.success) {
      results.push({
        topLayer: top,
        flute1Layer: f1,
        midLayer: mid,
        flute2Layer: f2,
        botLayer: bot,
        flute: 'CB/F',
        marginPercent: effectiveMargin,
        customerId: resolvedCustomerId,
        sheetLengthMm,
        sheetWidthMm,
        label: `${top}/${f1}/${mid}/${f2}/${bot} (CB/F)`,
        pricePerM2: calc.hargaBersihPerM2,
      });
    }
  }

  // 2. Check 3-Layer Single Wall specs: Top/Mid/Bot (skip substrings of 5-layer matches)
  const stripped5 = text.replace(regex5, ' ');
  const regex3 = /\b([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\b/g;
  const swFlute: FluteType = detectedFlute === 'CB/F' ? 'B/F' : detectedFlute;

  let m3: RegExpExecArray | null;
  while ((m3 = regex3.exec(stripped5)) !== null) {
    const top = m3[1].toUpperCase() as OuterLayerMaterial;
    const mid = m3[2].toUpperCase() as MidLayerMaterial;
    const bot = m3[3].toUpperCase() as OuterLayerMaterial;

    if (!VALID_OUTER_SET.has(top) || !VALID_MID_SET.has(mid) || !VALID_OUTER_SET.has(bot)) {
      continue;
    }

    // Look ahead slightly in text around the match for an explicit flute e.g. "K275/M150/K275 C/F"
    const snippetAround = stripped5.slice(
      Math.max(0, m3.index - 15),
      Math.min(stripped5.length, m3.index + m3[0].length + 20)
    );
    let localFlute: FluteType = swFlute;
    if (/\bE\s*\/?\s*F\b/i.test(snippetAround)) localFlute = 'E/F';
    else if (/\bC\s*\/?\s*F\b/i.test(snippetAround)) localFlute = 'C/F';
    else if (/\bB\s*\/?\s*F\b/i.test(snippetAround)) localFlute = 'B/F';

    const {
      calc,
      effectiveFlute,
      effectiveMargin,
      resolvedCustomerId,
      sheetLengthMm,
      sheetWidthMm,
    } = resolveExactSpecPricing({
      topLayer: top,
      midLayer: mid,
      botLayer: bot,
      flute: localFlute,
    });

    const key = `${top}/${mid}/${bot}-${effectiveFlute}-${effectiveMargin}`;
    if (seen.has(key)) continue;
    seen.add(key);

    if (calc.success) {
      results.push({
        topLayer: top,
        midLayer: mid,
        botLayer: bot,
        flute: effectiveFlute,
        marginPercent: effectiveMargin,
        customerId: resolvedCustomerId,
        sheetLengthMm,
        sheetWidthMm,
        label: `${top}/${mid}/${bot} (${effectiveFlute})`,
        pricePerM2: calc.hargaBersihPerM2,
      });
    }
  }

  return results.slice(0, 4);
}

/**
 * Format compact, 100% deterministic calculation line including Weight/GSM, Rp/Kg, MOQ, and Modifier Breakdown
 */
function formatDeterministicCalcLine(
  prefixLabel: string,
  res: ReturnType<typeof calculateCartonPricing>
): string {
  if (!res.success) return `${prefixLabel}: Error (${res.errorMessage})`;

  const modSign = res.totalAdditiveModifierPercent > 0 ? '+' : '';
  const marginSign = res.marginPercent > 0 ? '+' : '';
  const multNote = res.input.customerSpecial275EfOverrideActive
    ? '0% [Override Kolom 275/EF Customer Aktif]'
    : `+${res.totalMultiplierPercent}%`;
  const modFormula = `Mod=${modSign}${res.totalAdditiveModifierPercent}% (Diskon/Margin ${marginSign}${res.marginPercent}% + Mult275/EF ${multNote} - Downgrade ${res.totalDowngradePercent}%)`;

  const dimPart =
    res.hargaPerSheetRp !== undefined && res.areaPerSheetM2
      ? ` | Uk=${res.input.sheetLengthMm}x${res.input.sheetWidthMm}mm (Luas=${res.areaPerSheetM2.toFixed(5)} M²) -> Harga/Pcs=${formatRupiah(res.hargaPerSheetRp)}`
      : '';

  const moqPart =
    res.moqResult && res.moqResult.roundedMoq > 0
      ? ` | MOQ=${res.moqResult.roundedMoq.toLocaleString('id-ID')} pcs (${res.moqResult.out} Out)`
      : '';

  const weightPart =
    res.weightResult && res.weightResult.totalGsm > 0
      ? ` | GSM=${res.weightResult.totalGsm.toLocaleString('id-ID', { maximumFractionDigits: 2 })} g/m²${
          res.weightResult.beratPerPcsGram > 0
            ? `, Berat/Pcs=${res.weightResult.beratPerPcsGram.toLocaleString('id-ID', { maximumFractionDigits: 2 })}g (${res.weightResult.beratPerPcsKg.toLocaleString('id-ID', { maximumFractionDigits: 4 })}kg), Rp/Kg=Rp ${res.weightResult.rpPerKg.toLocaleString('id-ID')}`
            : ''
        }`
      : '';

  return `${prefixLabel}: Spek=${res.inputSubstanceString} (${res.input.flute}) | Acuan=#${res.baseRowNo} ${res.mappedReferenceSubstance} (${formatRupiah(res.basePrice)}) | VBase=${formatRupiah(res.virtualBase)} (+Upgrade Rp ${res.totalNominalUpgrade}) | ${modFormula} => HARGA/M²=${formatRupiah(res.hargaBersihPerM2)} (mentah ${res.hargaFinalMentah.toFixed(2)})${dimPart}${moqPart}${weightPart}`;
}

export type QueryIntent = 'chitchat' | 'pricing' | 'multi_item' | 'customer_db' | 'po_document';

/**
 * Lightweight, zero-latency intent classifier to avoid injecting 2,000+ pricing tokens
 * on simple chitchat (e.g. "Bisa bahasa jepang?", "Halo", "Terima kasih").
 */
export function classifyQueryIntent(
  query: string,
  customers: CustomerDiscountItem[],
  hasAttachments = false
): QueryIntent {
  if (hasAttachments) return 'po_document';
  const q = (query || '').trim().toLowerCase();
  if (!q) return 'chitchat';

  // Multi-item / batch / PO / order keywords
  if (
    /\b(multi[\s-]?item|batch|daftar\s+item|semua\s+item|tabel\s+item|purchase\s+order|\bpo\b|invoice|faktur|total\s+order|grand\s+total|total\s+tonase)\b/i.test(
      q
    )
  ) {
    return 'multi_item';
  }

  // Customer database / tier keywords or direct customer name match
  if (
    /\b(customer|klien|pelanggan|tier\s*[1-4]?|daftar\s+pt|semua\s+pt|103\s+customer|diskon\s+pt|diskon\s+cv)\b/i.test(
      q
    )
  ) {
    return 'customer_db';
  }

  // Direct pricing, substance, flute, dimension, MOQ, weight, or calculator intent
  if (
    /\b([mk]\d{2,3}|b\/?f|c\/?f|e\/?f|cb\/?f|b-flute|c-flute|e-flute|single\s*wall|double\s*wall|flute|harga|price|pricelist|kalkulator|spek|spec|substance|downgrade|upgrade|lightweight|modifier|margin|diskon|disc|moq|tonase|berat|gramatur|gsm|pcs|sheet|karton|box|penawaran|quotation|whatsapp|\bwa\b|hitung|ukuran|dimensi|lebar|panjang|afval|deckle|out\b|m2|m²|rp\/kg|rupiah|acuan|master\s+tabel|aktif|saat\s+ini|rekomendasi|hemat)\b/i.test(
      q
    ) ||
    /\b\d{3,4}\s*[x×*]\s*\d{3,4}\b/i.test(q) ||
    /[+-]\s*\d+(?:[.,]\d+)?\s*%/.test(q)
  ) {
    return 'pricing';
  }

  // Check if query mentions a known customer company token (>= 4 chars)
  const qTokens = q
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  if (
    qTokens.length > 0 &&
    customers.some((c) => {
      const cLow = c.name.toLowerCase();
      return qTokens.some((tok) => cLow.includes(tok));
    })
  ) {
    return 'customer_db';
  }

  return 'chitchat';
}

/**
 * Build Smart Mini-RAG + Deterministic Pre-Calculation Context for the latest user query
 * Token-optimized: Skips heavy pricing dumps on chitchat, includes Multi-Item only when needed,
 * and always injects exact deterministic math for pricing queries.
 */
export function buildSmartRagAndPreCalcContext(
  userQuery: string,
  customers: CustomerDiscountItem[],
  selectedCustomerId: string | null,
  activeCalculationInput: PricingInput,
  explicitIntent?: QueryIntent
): string {
  const q = (userQuery || '').trim();
  const qLower = q.toLowerCase();
  const intent = explicitIntent || classifyQueryIntent(q, customers, false);

  // Lazy context injection: zero pricing/database overhead for general chitchat
  if (intent === 'chitchat') {
    return '';
  }

  const activeCust = customers.find((c) => c.id === selectedCustomerId) || null;
  const includeBatchSnapshot = intent === 'multi_item' || intent === 'po_document';
  const batchItems = includeBatchSnapshot ? readStoredBatchItems() : [];
  const isCustomBatchDiscountMode =
    includeBatchSnapshot &&
    typeof window !== 'undefined' &&
    localStorage.getItem('mypak_batch_discount_mode_v1') === 'custom';

  // 1. Pre-calculate Multi-Item rows ONLY when user asks about multi-item/batch/PO
  const batchPreCalcLines: string[] = includeBatchSnapshot
    ? batchItems.map((item, idx) => {
    const resolved = isCustomBatchDiscountMode
      ? {
          effectiveMarginPercent: typeof item.marginPercent === 'number' ? item.marginPercent : 0,
          customerSpecial275EfOverrideActive: false,
        }
      : activeCust
      ? resolveCustomerEffectiveMargin(activeCust, {
          topLayer: item.topLayer,
          flute1Layer: item.flute === 'CB/F' ? item.flute1Layer || 'M125' : undefined,
          midLayer: item.midLayer,
          flute2Layer: item.flute === 'CB/F' ? item.flute2Layer || 'M125' : undefined,
          botLayer: item.botLayer,
          flute: item.flute,
        })
      : {
          effectiveMarginPercent: activeCalculationInput.marginPercent,
          customerSpecial275EfOverrideActive: Boolean(
            activeCalculationInput.customerSpecial275EfOverrideActive
          ),
        };

    const res = calculateCartonPricing({
      topLayer: item.topLayer,
      flute1Layer: item.flute === 'CB/F' ? item.flute1Layer || 'M125' : undefined,
      midLayer: item.midLayer,
      flute2Layer: item.flute === 'CB/F' ? item.flute2Layer || 'M125' : undefined,
      botLayer: item.botLayer,
      flute: item.flute,
      marginPercent: resolved.effectiveMarginPercent,
      customerSpecial275EfOverrideActive: resolved.customerSpecial275EfOverrideActive,
      sheetLengthMm: item.sheetLengthMm,
      sheetWidthMm: item.sheetWidthMm,
      quantityPcs: item.quantityPcs,
    });

    return formatDeterministicCalcLine(`Multi-Item #${idx + 1} "${item.name}"`, res);
  })
    : [];

  // 2. Check if user is asking for ALL customers or specific customer/tier
  const asksAllCustomers =
    /\b(semua\s+customer|daftar\s+customer|daftar\s+lengkap|seluruh\s+customer|103\s+customer|list\s+customer|semua\s+pt|berapa\s+customer|total\s+customer)\b/i.test(
      qLower
    );

  const queryTokens = qLower
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(
      (w) =>
        w.length >= 3 &&
        ![
          'yang',
          'untuk',
          'berapa',
          'harga',
          'spek',
          'karton',
          'sheet',
          'dan',
          'atau',
          'dengan',
          'dari',
          'pada',
          'pt',
          'cv',
          'tier',
          'diskon',
          'margin',
          'flute',
          'item',
          'box',
          'hitung',
          'cek',
          'manual',
        ].includes(w)
    );

  const matchedCustomers = customers.filter((c) => {
    const cLower = c.name.toLowerCase();
    if (qLower.includes(cLower)) return true;
    return queryTokens.some((tok) => cLower.includes(tok));
  });

  const tierMatch = qLower.match(/\btier\s*([1-4])\b/i);
  const requestedTier = tierMatch ? (`Tier ${tierMatch[1]}` as CustomerDiscountItem['tier']) : null;
  const tierFilteredCustomers = requestedTier
    ? customers.filter((c) => c.tier === requestedTier)
    : [];

  // 3. Deterministic Pre-Calculation Engine for specs in query + active calculator
  type PreCalcSpecItem = {
    isDW: boolean;
    top: OuterLayerMaterial;
    f1?: MidLayerMaterial;
    mid: MidLayerMaterial;
    f2?: MidLayerMaterial;
    bot: OuterLayerMaterial;
    lengthMm?: number;
    widthMm?: number;
  };
  const mentionedSpecs: PreCalcSpecItem[] = [];

  const regex5 =
    /\b([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\b/g;
  let m5: RegExpExecArray | null;
  while ((m5 = regex5.exec(q)) !== null) {
    const top = m5[1].toUpperCase() as OuterLayerMaterial;
    const f1 = m5[2].toUpperCase() as MidLayerMaterial;
    const mid = m5[3].toUpperCase() as MidLayerMaterial;
    const f2 = m5[4].toUpperCase() as MidLayerMaterial;
    const bot = m5[5].toUpperCase() as OuterLayerMaterial;
    if (
      VALID_OUTER_SET.has(top) &&
      VALID_MID_SET.has(f1) &&
      VALID_MID_SET.has(mid) &&
      VALID_MID_SET.has(f2) &&
      VALID_OUTER_SET.has(bot)
    ) {
      mentionedSpecs.push({ isDW: true, top, f1, mid, f2, bot });
    }
  }

  const strippedQ = q.replace(regex5, ' ');
  const regex3 = /\b([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\s*\/\s*([MKmk]\d{2,3})\b/g;
  let m3: RegExpExecArray | null;
  while ((m3 = regex3.exec(strippedQ)) !== null) {
    const top = m3[1].toUpperCase() as OuterLayerMaterial;
    const mid = m3[2].toUpperCase() as MidLayerMaterial;
    const bot = m3[3].toUpperCase() as OuterLayerMaterial;
    if (VALID_OUTER_SET.has(top) && VALID_MID_SET.has(mid) && VALID_OUTER_SET.has(bot)) {
      mentionedSpecs.push({ isDW: false, top, mid, bot });
    }
  }

  // Detect dimensions in query like "1860 x 1161" or use active calculator dimensions
  const dimMatch = q.match(/\b(\d{3,4})\s*[x×*]\s*(\d{3,4})\b/i);
  const queryLengthMm = dimMatch ? Number(dimMatch[1]) : activeCalculationInput.sheetLengthMm;
  const queryWidthMm = dimMatch ? Number(dimMatch[2]) : activeCalculationInput.sheetWidthMm;

  const specsToPreCalc: PreCalcSpecItem[] =
    mentionedSpecs.length > 0
      ? mentionedSpecs.slice(0, 3)
      : [
          {
            isDW: activeCalculationInput.flute === 'CB/F',
            top: activeCalculationInput.topLayer,
            f1: activeCalculationInput.flute1Layer || 'M125',
            mid: activeCalculationInput.midLayer,
            f2: activeCalculationInput.flute2Layer || 'M125',
            bot: activeCalculationInput.botLayer,
            lengthMm: queryLengthMm,
            widthMm: queryWidthMm,
          },
        ];

  const marginsToCalc: Array<{
    label: string;
    margin: number;
    customerRef?: CustomerDiscountItem;
  }> = [
    {
      label: activeCust
        ? `Aktif (${activeCust.name})`
        : `Aktif (${activeCalculationInput.marginPercent}%)`,
      margin: activeCalculationInput.marginPercent,
      customerRef: activeCust || undefined,
    },
  ];

  matchedCustomers.slice(0, 3).forEach((mc) => {
    if (!activeCust || mc.id !== activeCust.id) {
      marginsToCalc.push({
        label: `${mc.name} (${mc.tier})`,
        margin: mc.swMarginPercent,
        customerRef: mc,
      });
    }
  });

  const explicitPct = parseExplicitMarginFromPrompt(q);
  if (
    explicitPct !== null &&
    !marginsToCalc.some((x) => x.margin === explicitPct && !x.customerRef)
  ) {
    marginsToCalc.push({ label: `Manual (${explicitPct}%)`, margin: explicitPct });
  }

  const deterministicPreCalcLines: string[] = [];
  for (const sp of specsToPreCalc) {
    const lenMm = sp.lengthMm ?? queryLengthMm;
    const widMm = sp.widthMm ?? queryWidthMm;

    for (const mg of marginsToCalc) {
      if (sp.isDW) {
        const resolved = mg.customerRef
          ? resolveCustomerEffectiveMargin(mg.customerRef, {
              topLayer: sp.top,
              flute1Layer: sp.f1,
              midLayer: sp.mid,
              flute2Layer: sp.f2,
              botLayer: sp.bot,
              flute: 'CB/F',
            })
          : {
              effectiveMarginPercent: mg.margin,
              customerSpecial275EfOverrideActive: false,
            };

        const cbf = calculateCartonPricing({
          topLayer: sp.top,
          flute1Layer: sp.f1,
          midLayer: sp.mid,
          flute2Layer: sp.f2,
          botLayer: sp.bot,
          flute: 'CB/F',
          marginPercent: resolved.effectiveMarginPercent,
          customerSpecial275EfOverrideActive: resolved.customerSpecial275EfOverrideActive,
          sheetLengthMm: lenMm,
          sheetWidthMm: widMm,
        });

        deterministicPreCalcLines.push(formatDeterministicCalcLine(`• [${mg.label}] CB/F`, cbf));
      } else {
        for (const fluteType of ['B/F', 'C/F', 'E/F'] as const) {
          const resolved = mg.customerRef
            ? resolveCustomerEffectiveMargin(mg.customerRef, {
                topLayer: sp.top,
                midLayer: sp.mid,
                botLayer: sp.bot,
                flute: fluteType,
              })
            : {
                effectiveMarginPercent: mg.margin,
                customerSpecial275EfOverrideActive: false,
              };

          const swRes = calculateCartonPricing({
            topLayer: sp.top,
            midLayer: sp.mid,
            botLayer: sp.bot,
            flute: fluteType,
            marginPercent: resolved.effectiveMarginPercent,
            customerSpecial275EfOverrideActive: resolved.customerSpecial275EfOverrideActive,
            sheetLengthMm: lenMm,
            sheetWidthMm: widMm,
          });

          deterministicPreCalcLines.push(
            formatDeterministicCalcLine(`• [${mg.label}] ${fluteType}`, swRes)
          );
        }
      }
    }
  }

  // 4. Compact Customer & Master Table Context (Only included when needed to save tokens)
  const tierCounts = {
    'Tier 1': customers.filter((c) => c.tier === 'Tier 1').length,
    'Tier 2': customers.filter((c) => c.tier === 'Tier 2').length,
    'Tier 3': customers.filter((c) => c.tier === 'Tier 3').length,
    'Tier 4': customers.filter((c) => c.tier === 'Tier 4').length,
  };

  let customerRagBlock = `Mode Diskon/Customer Aktif (Sinkron di Kalkulator & Multi-Item): ${
    activeCust
      ? `${activeCust.name} (${activeCust.tier} | Diskon SW: ${activeCust.swMarginPercent}% | Kolom 275/EF: ${activeCust.dwMarginPercent}% [Override Anti-Double-Count Aktif])`
      : `Manual (${activeCalculationInput.marginPercent > 0 ? '+' : ''}${activeCalculationInput.marginPercent}% | Tanpa Override Customer, sehingga bahan 275 otomatis +2% & E-Flute +2%)`
  }`;

  if (matchedCustomers.length > 0 && !asksAllCustomers) {
    customerRagBlock += `\nCustomer Cocok (${matchedCustomers.length}): ${matchedCustomers
      .slice(0, 10)
      .map(
        (c) =>
          `${c.name} [${c.tier} | SW:${c.swMarginPercent}% | 275/EF:${c.dwMarginPercent}%]`
      )
      .join('; ')}`;
  }

  if (tierFilteredCustomers.length > 0 && !asksAllCustomers) {
    customerRagBlock += `\nCustomer ${requestedTier} (${tierFilteredCustomers.length} PT): ${tierFilteredCustomers
      .map((c) => `${c.name}[SW:${c.swMarginPercent}%|275/EF:${c.dwMarginPercent}%]`)
      .join('; ')}`;
  }

  if (asksAllCustomers) {
    customerRagBlock += `\nTotal Customer: ${customers.length} (T1:${tierCounts['Tier 1']}, T2:${tierCounts['Tier 2']}, T3:${tierCounts['Tier 3']}, T4:${tierCounts['Tier 4']})\nDaftar: ${customers
      .map((c, idx) => `${idx + 1}.${c.name}[${c.tier}|SW:${c.swMarginPercent}%|275/EF:${c.dwMarginPercent}%]`)
      .join('; ')}`;
  }

  // Only dump the master tables if user explicitly asks about acuan / master table / pricelist / substance 90
  const asksMasterTable = /\b(tabel\s+master|harga\s+dasar|15\s+acuan|daftar\s+acuan|semua\s+acuan|acuan\s+harga|m90|substance\s*90|pricelist\s*90)\b/i.test(
    qLower
  );
  const masterTableSection = asksMasterTable
    ? `\n[TABEL MASTER 15 ACUAN (Rp/M²)]\n${BASE_PRICE_TABLE.map(
        (r) => `${r.no}.${r.substance}(BF:${r['B/F']},CF:${r['C/F']},EF:${r['E/F'] ?? '-'},CBF:${r['CB/F'] ?? '-'})`
      ).join('; ')}\n[TABEL PRICELIST SUBSTANCE 90 — EXACT MATCH TANPA DOWNGRADE (Rp/M²)]\n${SUBSTANCE_90_PRICE_TABLE.map(
        (r) => `${r.no}.${r.substance}(BF:${r['B/F']},CF:${r['C/F']})`
      ).join('; ')}`
    : '';

  const sections: string[] = [];
  if (deterministicPreCalcLines.length > 0) {
    sections.push(
      `[DETERMINISTIC PRE-CALC — ANGKA EKSAK SISTEM, SALIN LANGSUNG]\n${deterministicPreCalcLines.join('\n')}`
    );
  }
  if (batchPreCalcLines.length > 0) {
    sections.push(
      `[MULTI-ITEM TABLE SNAPSHOT]\n${batchPreCalcLines.join('\n')}`
    );
  }
  sections.push(`[KONTEKS DISKON & CUSTOMER]\n${customerRagBlock}${masterTableSection}`);

  return sections.join('\n\n');
}

/**
 * 3. INSTANT RESPONSE CACHE (0ms Latency for Repeated Queries in the Same Context)
 */
const SESSION_RESPONSE_CACHE = new Map<
  string,
  { content: string; reasoning?: string; modelUsed: string; timestamp: number }
>();

export function getCachedAIResponse(
  query: string,
  calculatorSnapshot: string,
  roleId: string
): { content: string; reasoning?: string; modelUsed: string } | null {
  const normalizedKey = `${roleId}::${calculatorSnapshot}::${query.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  const hit = SESSION_RESPONSE_CACHE.get(normalizedKey);
  if (!hit) return null;
  if (Date.now() - hit.timestamp > 15 * 60 * 1000) {
    SESSION_RESPONSE_CACHE.delete(normalizedKey);
    return null;
  }
  return hit;
}

export function setCachedAIResponse(
  query: string,
  calculatorSnapshot: string,
  roleId: string,
  data: { content: string; reasoning?: string; modelUsed: string }
): void {
  if (!query.trim() || !data.content || data.content.length < 20) return;
  const normalizedKey = `${roleId}::${calculatorSnapshot}::${query.trim().toLowerCase().replace(/\s+/g, ' ')}`;
  SESSION_RESPONSE_CACHE.set(normalizedKey, {
    ...data,
    timestamp: Date.now(),
  });
}

/**
 * 4. AUTO-RESIZE & SMART IMAGE COMPRESSION BEFORE UPLOAD
 */
export function compressImageFileToBase64(
  fileOrBlob: File | Blob,
  maxDimension = 1280,
  quality = 0.82
): Promise<{ base64Data: string; previewUrl: string; mimeType: string; sizeBytes: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
    reader.onload = (ev) => {
      const rawDataUrl = String(ev.target?.result || '');
      const img = new Image();
      img.onerror = () => {
        const commaIdx = rawDataUrl.indexOf(',');
        resolve({
          base64Data: commaIdx !== -1 ? rawDataUrl.slice(commaIdx + 1) : '',
          previewUrl: rawDataUrl,
          mimeType: fileOrBlob.type || 'image/jpeg',
          sizeBytes: fileOrBlob.size,
        });
      };
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          const commaIdx = rawDataUrl.indexOf(',');
          resolve({
            base64Data: commaIdx !== -1 ? rawDataUrl.slice(commaIdx + 1) : '',
            previewUrl: rawDataUrl,
            mimeType: fileOrBlob.type || 'image/jpeg',
            sizeBytes: fileOrBlob.size,
          });
          return;
        }

        ctx.drawImage(img, 0, 0, width, height);
        const targetMime = 'image/jpeg';
        const compressedDataUrl = canvas.toDataURL(targetMime, quality);
        const commaIdx = compressedDataUrl.indexOf(',');
        const base64Data = commaIdx !== -1 ? compressedDataUrl.slice(commaIdx + 1) : '';
        const approxBytes = Math.round((base64Data.length * 3) / 4);

        resolve({
          base64Data,
          previewUrl: compressedDataUrl,
          mimeType: targetMime,
          sizeBytes: approxBytes,
        });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(fileOrBlob);
  });
}

export function buildUniversalSystemInstruction(
  basePrompt: string,
  rolePrompt?: string,
  activeCalculatorSnapshot?: string,
  customerDatabaseSnapshot?: string,
  intent?: QueryIntent,
  rollingSummary?: string
): string {
  const memoryBlock = rollingSummary?.trim()
    ? `\n\n[RINGKASAN MEMORI PERCAKAPAN SEBELUMNYA]\n${rollingSummary.trim()}`
    : '';

  // Ultra-lean prompt for general chitchat (~130 tokens instead of 2,800+ tokens)
  if (intent === 'chitchat' && !customerDatabaseSnapshot?.trim()) {
    return `Anda adalah BlackEYE AI, asisten pintar MYPAK Sheet Pricing Calculator.
Jawab pertanyaan umum pengguna secara langsung, ramah, ringkas, dan akurat sesuai bahasa yang diminta. Jika pengguna bertanya tentang kalkulasi harga karton sheet atau PO nanti, beri tahu bahwa Anda siap membantu menghitungnya.${memoryBlock}`.trim();
  }

  const groundingEnvelope = `[RUNTIME GROUNDING — MYPAK DETERMINISTIC ENGINE]
Kalkulator Aktif: ${activeCalculatorSnapshot || 'Standar'}
${customerDatabaseSnapshot ? `${customerDatabaseSnapshot}\n` : ''}${memoryBlock ? `${memoryBlock}\n` : ''}
[ATURAN AKURASI & EFISIENSI]
1. 100% SALIN ANGKA EKSAK dari blok [DETERMINISTIC PRE-CALC], [HASIL ANALISIS & VALIDASI PO DETERMINISTIK], atau [MULTI-ITEM TABLE SNAPSHOT]. DILARANG menghitung ulang manual atau menebak angka.
2. Transparansi Lightweight/Modifier: sebutkan komponen eksaknya (Diskon/Margin + Multiplier 275/EF - Downgrade).
3. Ringkas, to-the-point, tanpa basa-basi (bullet 4–6 baris untuk 1 item; tabel hanya jika diminta atau >=5 item).

[ROLE]
${rolePrompt || basePrompt}`.trim();

  return groundingEnvelope;
}

export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

import {
  calculateCartonPricing,
  CustomerDiscountItem,
  FluteType,
  formatRupiah,
  MID_LAYER_OPTIONS,
  MidLayerMaterial,
  OUTER_LAYER_OPTIONS,
  OuterLayerMaterial,
  PricingCalculationResult,
  PricingInput,
  resolveCustomerEffectiveMargin,
} from './pricingEngine';

export interface ExtractedPoRawItem {
  itemName?: string;
  rawSpecText: string;
  flute?: string;
  topLayer?: string;
  flute1Layer?: string;
  midLayer?: string;
  flute2Layer?: string;
  botLayer?: string;
  sheetLengthMm?: number;
  sheetWidthMm?: number;
  quantityPcs?: number;
  poUnitPriceRp?: number;
}

export interface ExtractedPoDocument {
  isPoDocument: boolean;
  poNumber?: string;
  poDate?: string;
  customerName?: string;
  notes?: string;
  items: ExtractedPoRawItem[];
}

export interface ValidatedPoItem {
  id: string;
  itemName: string;
  rawSpecText: string;
  flute: FluteType;
  topLayer: OuterLayerMaterial;
  flute1Layer?: MidLayerMaterial;
  midLayer: MidLayerMaterial;
  flute2Layer?: MidLayerMaterial;
  botLayer: OuterLayerMaterial;
  substanceLabel: string;
  sheetLengthMm: number;
  sheetWidthMm: number;
  quantityPcs?: number;
  poUnitPriceRp?: number;
  calculation: PricingCalculationResult;
  effectiveMarginPercent: number;
  overrideActive: boolean;
  priceDiffRp?: number;
  priceDiffPercent?: number;
  priceStatus: 'match' | 'under_price' | 'over_price' | 'no_po_price' | 'incomplete';
  warnings: string[];
}

export interface PoValidationReport {
  analyzedAt: number;
  sourceFileName: string;
  modelUsed: string;
  poNumber?: string;
  poDate?: string;
  rawCustomerName?: string;
  matchedCustomerId?: string | null;
  matchedCustomerName?: string;
  matchedCustomerTier?: string;
  matchedCustomerSwMargin?: number;
  matchedCustomerDwMargin?: number;
  notes?: string;
  items: ValidatedPoItem[];
  totalSystemValueRp: number;
  totalPoValueRp?: number;
  totalTonnageKg: number;
}

const VALID_OUTER_SET = new Set<string>(OUTER_LAYER_OPTIONS.map((o) => o.id));
const VALID_MID_SET = new Set<string>(MID_LAYER_OPTIONS.map((m) => m.id));

function normalizeOuterMaterial(raw?: string, fallback: OuterLayerMaterial = 'K125'): OuterLayerMaterial {
  if (!raw) return fallback;
  const cleaned = raw.toUpperCase().replace(/[^KM0-9]/g, '');
  if (VALID_OUTER_SET.has(cleaned)) return cleaned as OuterLayerMaterial;
  // Handle bare numbers like "90", "150", "125", "200", "275"
  const numMatch = cleaned.match(/\d{2,3}/);
  if (numMatch) {
    const gsm = numMatch[0];
    const asKraft = `K${gsm}`;
    if (VALID_OUTER_SET.has(asKraft)) return asKraft as OuterLayerMaterial;
    const asMed = `M${gsm}`;
    if (VALID_OUTER_SET.has(asMed)) return asMed as OuterLayerMaterial;
  }
  // Map closest valid Kraft/Medium
  if (cleaned.startsWith('K')) {
    const n = parseInt(cleaned.slice(1), 10);
    if (n >= 240) return 'K275';
    if (n >= 175) return 'K200';
    if (n >= 140) return 'K150';
    return 'K125';
  }
  if (cleaned.startsWith('M')) {
    const n = parseInt(cleaned.slice(1), 10);
    if (n >= 145) return 'M150';
    if (n >= 130) return 'M135';
    if (n >= 118) return 'M125';
    if (n >= 105) return 'M110';
    if (n >= 95) return 'M100';
    return 'M90';
  }
  return fallback;
}

function normalizeMidMaterial(raw?: string, fallback: MidLayerMaterial = 'M125'): MidLayerMaterial {
  if (!raw) return fallback;
  const cleaned = raw.toUpperCase().replace(/[^KM0-9]/g, '');
  if (VALID_MID_SET.has(cleaned)) return cleaned as MidLayerMaterial;
  // Inner layer cannot be K90/K100/K110/K125 -> normalize to M90/M100/M110/M125
  if (cleaned === 'K125') return 'M125';
  if (cleaned === 'K110') return 'M110';
  if (cleaned === 'K100') return 'M100';
  if (cleaned === 'K90') return 'M90';
  const numMatch = cleaned.match(/\d{2,3}/);
  if (numMatch) {
    const gsm = numMatch[0];
    const asMed = `M${gsm}`;
    if (VALID_MID_SET.has(asMed)) return asMed as MidLayerMaterial;
    const asKraft = `K${gsm}`;
    if (VALID_MID_SET.has(asKraft)) return asKraft as MidLayerMaterial;
  }
  return fallback;
}

function normalizeFlute(raw?: string, rawSpecText?: string, defaultFlute: FluteType = 'B/F'): FluteType {
  const src = `${raw || ''} ${rawSpecText || ''}`.toUpperCase();
  if (/\b(CB\/?F|BC\/?F|B\/C|C\/B|BC\b|CB\b|DOUBLE\s*WALL|DW\b|5\s*PLY|5\s*LAYER)\b/.test(src)) {
    return 'CB/F';
  }
  if (/\b(E\/?F|E-?FLUTE|EF\b)\b/.test(src)) return 'E/F';
  if (/\b(C\/?F|C-?FLUTE|CF\b)\b/.test(src)) return 'C/F';
  if (/\b(B\/?F|B-?FLUTE|BF\b)\b/.test(src)) return 'B/F';
  return defaultFlute;
}

/**
 * Expand shorthand specs like "K150/M125x3/K125" or "K150/M125/M125/M125/K125" or "K150/M125/K125"
 */
function parseLayersFromRawSpec(rawSpecText: string): string[] {
  if (!rawSpecText) return [];
  // Expand M125x3 or M90x3 -> M90/M90/M90
  const expanded = rawSpecText.replace(
    /([KMkm]?\d{2,3})\s*[x×*]\s*(\d)/g,
    (_, code: string, countStr: string) => {
      const cnt = Math.min(5, Math.max(1, parseInt(countStr, 10) || 1));
      return Array(cnt).fill(code).join('/');
    }
  );
  const slashMatch = expanded.match(
    /([KMkm]?\d{2,3}(?:\s*[/\-]\s*[KMkm]?\d{2,3}){2,4})/
  );
  if (!slashMatch) return [];
  return slashMatch[1]
    .split(/\s*[/\-]\s*/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

/**
 * Fuzzy-match extracted customer/PT name against the 103-customer database
 */
export function matchCustomerByName(
  rawName: string | undefined,
  customers: CustomerDiscountItem[]
): CustomerDiscountItem | null {
  if (!rawName || !rawName.trim() || customers.length === 0) return null;
  const clean = (s: string) =>
    s
      .toLowerCase()
      .replace(/\b(pt|cv|ud|tbk|ltd|inc|corp|persero|indonesia)\b\.?/g, ' ')
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const target = clean(rawName);
  if (!target || target.length < 3) return null;
  const targetTokens = target.split(' ').filter((w) => w.length >= 2);
  if (targetTokens.length === 0) return null;

  let bestMatch: CustomerDiscountItem | null = null;
  let bestScore = 0;

  for (const c of customers) {
    const cClean = clean(c.name);
    if (!cClean) continue;
    if (cClean === target || cClean.includes(target) || target.includes(cClean)) {
      return c;
    }
    const cTokens = cClean.split(' ').filter((w) => w.length >= 2);
    const hits = targetTokens.filter((t) =>
      cTokens.some((ct) => ct === t || (t.length >= 4 && (ct.includes(t) || t.includes(ct))))
    ).length;
    const score = hits / Math.max(targetTokens.length, cTokens.length);
    if (score > bestScore && score >= 0.45) {
      bestScore = score;
      bestMatch = c;
    }
  }

  return bestMatch;
}

/**
 * Local deterministic fallback parser for pure-text / Excel / CSV POs
 * (Runs if network/vision API is unavailable or supplements text files)
 */
export function parsePoTextLocally(rawText: string, defaultFlute: FluteType = 'B/F'): ExtractedPoDocument {
  const lines = rawText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: ExtractedPoRawItem[] = [];

  const poNumMatch = rawText.match(/(?:PO\s*(?:No|Number|#)?|No\.?\s*PO)\s*[:.#-]?\s*([A-Z0-9\/\-_.]{4,30})/i);
  const ptMatch = rawText.match(/\b((?:PT|CV)\.?\s+[A-Z][A-Za-z0-9\s.&'-]{3,45})/);

  for (const line of lines) {
    const layers = parseLayersFromRawSpec(line);
    if (layers.length >= 3) {
      const dimMatch = line.match(/\b(\d{3,4})\s*[x×*]\s*(\d{3,4})\b/i);
      const qtyMatch = line.match(/\b(\d{1,3}(?:[.,]\d{3})+|\d{2,6})\s*(?:pcs|lbr|lembar|sht|sheet|unit)\b/i);
      const priceMatch = line.match(/(?:Rp\.?|IDR)\s*([0-9.]+(?:,[0-9]{1,2})?)/i);

      const parseNum = (s?: string) => {
        if (!s) return undefined;
        const n = parseFloat(s.replace(/\./g, '').replace(',', '.'));
        return Number.isFinite(n) && n > 0 ? n : undefined;
      };

      const isDW = layers.length >= 5 || /\b(CB\/?F|BC|DW|DOUBLE\s*WALL)\b/i.test(line);
      items.push({
        rawSpecText: line.slice(0, 120),
        flute: normalizeFlute(undefined, line, isDW ? 'CB/F' : defaultFlute),
        topLayer: layers[0],
        flute1Layer: isDW ? layers[1] : undefined,
        midLayer: isDW ? layers[2] : layers[1],
        flute2Layer: isDW ? layers[3] : undefined,
        botLayer: isDW ? layers[4] : layers[2],
        sheetLengthMm: dimMatch ? parseInt(dimMatch[1], 10) : undefined,
        sheetWidthMm: dimMatch ? parseInt(dimMatch[2], 10) : undefined,
        quantityPcs: qtyMatch ? Math.round(parseNum(qtyMatch[1]) || 0) || undefined : undefined,
        poUnitPriceRp: priceMatch ? parseNum(priceMatch[1]) : undefined,
      });
    }
  }

  return {
    isPoDocument: items.length > 0,
    poNumber: poNumMatch?.[1],
    customerName: ptMatch?.[1]?.trim(),
    items,
  };
}

/**
 * Deterministic TypeScript PO Validation Engine (0% Hallucination)
 * Validates every extracted PO line item using calculateCartonPricing() & customer discount database.
 */
export function buildValidatedPoReport(
  extracted: ExtractedPoDocument,
  options: {
    sourceFileName: string;
    modelUsed: string;
    customers: CustomerDiscountItem[];
    selectedCustomerId: string | null;
    fallbackMarginPercent: number;
    defaultFlute: FluteType;
  }
): PoValidationReport {
  const matchedCustomer =
    matchCustomerByName(extracted.customerName, options.customers) ||
    (options.selectedCustomerId
      ? options.customers.find((c) => c.id === options.selectedCustomerId) || null
      : null);

  const validatedItems: ValidatedPoItem[] = [];
  let totalSystemValueRp = 0;
  let totalPoValueRp = 0;
  let hasAnyPoPrice = false;
  let totalTonnageKg = 0;

  extracted.items.forEach((rawItem, idx) => {
    const parsedFromRaw = parseLayersFromRawSpec(rawItem.rawSpecText || '');
    const inferredIsDW =
      parsedFromRaw.length >= 5 ||
      Boolean(rawItem.flute1Layer && rawItem.flute2Layer) ||
      normalizeFlute(rawItem.flute, rawItem.rawSpecText, options.defaultFlute) === 'CB/F';

    const flute: FluteType = inferredIsDW
      ? 'CB/F'
      : normalizeFlute(rawItem.flute, rawItem.rawSpecText, options.defaultFlute === 'CB/F' ? 'B/F' : options.defaultFlute);

    const topLayer = normalizeOuterMaterial(
      rawItem.topLayer || parsedFromRaw[0],
      'K125'
    );
    const flute1Layer =
      flute === 'CB/F'
        ? normalizeMidMaterial(rawItem.flute1Layer || parsedFromRaw[1], 'M125')
        : undefined;
    const midLayer = normalizeMidMaterial(
      rawItem.midLayer || (flute === 'CB/F' ? parsedFromRaw[2] : parsedFromRaw[1]),
      'M125'
    );
    const flute2Layer =
      flute === 'CB/F'
        ? normalizeMidMaterial(rawItem.flute2Layer || parsedFromRaw[3], 'M125')
        : undefined;
    const botLayer = normalizeOuterMaterial(
      rawItem.botLayer || (flute === 'CB/F' ? parsedFromRaw[4] : parsedFromRaw[2]),
      'K125'
    );

    const sheetLengthMm =
      typeof rawItem.sheetLengthMm === 'number' && rawItem.sheetLengthMm > 0
        ? Math.round(rawItem.sheetLengthMm)
        : 0;
    const sheetWidthMm =
      typeof rawItem.sheetWidthMm === 'number' && rawItem.sheetWidthMm > 0
        ? Math.round(rawItem.sheetWidthMm)
        : 0;
    const quantityPcs =
      typeof rawItem.quantityPcs === 'number' && rawItem.quantityPcs > 0
        ? Math.round(rawItem.quantityPcs)
        : undefined;
    const poUnitPriceRp =
      typeof rawItem.poUnitPriceRp === 'number' && rawItem.poUnitPriceRp > 0
        ? rawItem.poUnitPriceRp
        : undefined;

    let effectiveMarginPercent = options.fallbackMarginPercent;
    let overrideActive = false;

    if (matchedCustomer) {
      const resolved = resolveCustomerEffectiveMargin(matchedCustomer, {
        topLayer,
        flute1Layer,
        midLayer,
        flute2Layer,
        botLayer,
        flute,
      });
      effectiveMarginPercent = resolved.effectiveMarginPercent;
      overrideActive = resolved.customerSpecial275EfOverrideActive;
    }

    const input: PricingInput = {
      topLayer,
      flute1Layer,
      midLayer,
      flute2Layer,
      botLayer,
      flute,
      marginPercent: effectiveMarginPercent,
      customerSpecial275EfOverrideActive: overrideActive,
      sheetLengthMm: sheetLengthMm || undefined,
      sheetWidthMm: sheetWidthMm || undefined,
    };

    const calculation = calculateCartonPricing(input);
    const substanceLabel =
      flute === 'CB/F'
        ? `${topLayer}/${flute1Layer}/${midLayer}/${flute2Layer}/${botLayer}`
        : `${topLayer}/${midLayer}/${botLayer}`;

    const warnings: string[] = [];
    if (calculation.moqResult?.validation.warnings && calculation.moqResult.validation.warnings.length > 0) {
      warnings.push(...calculation.moqResult.validation.warnings.map((w) => w.title));
    }
    if (quantityPcs && calculation.moqResult?.roundedMoq && quantityPcs < calculation.moqResult.roundedMoq) {
      warnings.push(
        `Qty ${quantityPcs.toLocaleString('id-ID')} pcs di bawah MOQ (${calculation.moqResult.roundedMoq.toLocaleString('id-ID')} pcs)`
      );
    }
    if (!sheetLengthMm || !sheetWidthMm) {
      warnings.push('Dimensi P×L mm tidak tertera di PO (hanya harga per M²)');
    }

    let priceDiffRp: number | undefined;
    let priceDiffPercent: number | undefined;
    let priceStatus: ValidatedPoItem['priceStatus'] = 'no_po_price';

    if (!calculation.success) {
      priceStatus = 'incomplete';
    } else if (poUnitPriceRp && calculation.hargaPerSheetRp) {
      priceDiffRp = Number((poUnitPriceRp - calculation.hargaPerSheetRp).toFixed(2));
      priceDiffPercent = Number(
        (((poUnitPriceRp - calculation.hargaPerSheetRp) / calculation.hargaPerSheetRp) * 100).toFixed(2)
      );
      if (Math.abs(priceDiffPercent) <= 1.0) {
        priceStatus = 'match';
      } else if (priceDiffRp < 0) {
        priceStatus = 'under_price';
      } else {
        priceStatus = 'over_price';
      }
    }

    if (calculation.success && calculation.hargaPerSheetRp && quantityPcs) {
      totalSystemValueRp += calculation.hargaPerSheetRp * quantityPcs;
    }
    if (poUnitPriceRp && quantityPcs) {
      totalPoValueRp += poUnitPriceRp * quantityPcs;
      hasAnyPoPrice = true;
    }
    if (calculation.weightResult?.beratPerPcsKg && quantityPcs) {
      totalTonnageKg += calculation.weightResult.beratPerPcsKg * quantityPcs;
    }

    validatedItems.push({
      id: `po-item-${Date.now()}-${idx}`,
      itemName: rawItem.itemName?.trim() || `PO Item #${idx + 1}`,
      rawSpecText: rawItem.rawSpecText || substanceLabel,
      flute,
      topLayer,
      flute1Layer,
      midLayer,
      flute2Layer,
      botLayer,
      substanceLabel,
      sheetLengthMm,
      sheetWidthMm,
      quantityPcs,
      poUnitPriceRp,
      calculation,
      effectiveMarginPercent,
      overrideActive,
      priceDiffRp,
      priceDiffPercent,
      priceStatus,
      warnings,
    });
  });

  return {
    analyzedAt: Date.now(),
    sourceFileName: options.sourceFileName,
    modelUsed: options.modelUsed,
    poNumber: extracted.poNumber || undefined,
    poDate: extracted.poDate || undefined,
    rawCustomerName: extracted.customerName || undefined,
    matchedCustomerId: matchedCustomer?.id || null,
    matchedCustomerName: matchedCustomer?.name,
    matchedCustomerTier: matchedCustomer?.tier,
    matchedCustomerSwMargin: matchedCustomer?.swMarginPercent,
    matchedCustomerDwMargin: matchedCustomer?.dwMarginPercent,
    notes: extracted.notes || undefined,
    items: validatedItems,
    totalSystemValueRp: Math.round(totalSystemValueRp),
    totalPoValueRp: hasAnyPoPrice ? Math.round(totalPoValueRp) : undefined,
    totalTonnageKg: Number(totalTonnageKg.toFixed(2)),
  };
}

/**
 * Call native server-side PO extractor (/api/gemini/extract-po) and run deterministic pricing validation.
 */
export async function analyzePoAttachments(payload: {
  images?: Array<{ mimeType: string; data: string; name: string }>;
  pdfBase64?: string;
  documentText?: string;
  sourceFileName: string;
  userNote?: string;
  customers: CustomerDiscountItem[];
  selectedCustomerId: string | null;
  fallbackMarginPercent: number;
  defaultFlute: FluteType;
  signal?: AbortSignal;
}): Promise<PoValidationReport | null> {
  try {
    const res = await fetch('/api/gemini/extract-po', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images: payload.images?.map((i) => ({ mimeType: i.mimeType, data: i.data })),
        pdfBase64: payload.pdfBase64,
        documentText: payload.documentText,
        userNote: payload.userNote,
      }),
      signal: payload.signal,
    });

    if (res.ok) {
      const json = await res.json();
      if (json.success && json.data && json.data.isPoDocument && Array.isArray(json.data.items) && json.data.items.length > 0) {
        return buildValidatedPoReport(json.data as ExtractedPoDocument, {
          sourceFileName: payload.sourceFileName,
          modelUsed: json.modelUsed || 'gemini-2.5-flash',
          customers: payload.customers,
          selectedCustomerId: payload.selectedCustomerId,
          fallbackMarginPercent: payload.fallbackMarginPercent,
          defaultFlute: payload.defaultFlute,
        });
      }
    }
  } catch {
    // Fallback to local text parser if documentText is available
  }

  if (payload.documentText && payload.documentText.trim()) {
    const localExtracted = parsePoTextLocally(payload.documentText, payload.defaultFlute);
    if (localExtracted.isPoDocument && localExtracted.items.length > 0) {
      return buildValidatedPoReport(localExtracted, {
        sourceFileName: payload.sourceFileName,
        modelUsed: 'local-po-parser',
        customers: payload.customers,
        selectedCustomerId: payload.selectedCustomerId,
        fallbackMarginPercent: payload.fallbackMarginPercent,
        defaultFlute: payload.defaultFlute,
      });
    }
  }

  return null;
}

/**
 * Format deterministic PO validation summary for AI grounding (0% hallucination)
 */
export function formatPoReportForAiPrompt(report: PoValidationReport): string {
  const headerLines = [
    `[HASIL ANALISIS & VALIDASI PO DETERMINISTIK — 100% ANGKA EKSAK SISTEM MYPAK]`,
    `File: ${report.sourceFileName}${report.poNumber ? ` | No PO: ${report.poNumber}` : ''}${report.poDate ? ` | Tgl: ${report.poDate}` : ''}`,
    `Customer di PO: ${report.rawCustomerName || '-'} -> Database Match: ${
      report.matchedCustomerName
        ? `${report.matchedCustomerName} (${report.matchedCustomerTier} | SW: ${report.matchedCustomerSwMargin}% | 275/EF: ${report.matchedCustomerDwMargin}%)`
        : 'Tidak cocok otomatis (gunakan diskon/margin aktif)'
    }`,
  ];

  const itemLines = report.items.map((it, i) => {
    const dimStr = it.sheetLengthMm && it.sheetWidthMm ? `${it.sheetLengthMm}×${it.sheetWidthMm} mm` : 'Dimensi belum terbaca';
    const sysPcs = it.calculation.hargaPerSheetRp ? `${formatRupiah(it.calculation.hargaPerSheetRp, true)}/pcs` : '-';
    const poPcs = it.poUnitPriceRp ? `${formatRupiah(it.poUnitPriceRp, true)}/pcs` : 'Tidak tertulis';
    const diffStr =
      typeof it.priceDiffRp === 'number' && typeof it.priceDiffPercent === 'number'
        ? ` | Selisih: ${it.priceDiffRp >= 0 ? '+' : ''}${formatRupiah(it.priceDiffRp, true)} (${it.priceDiffPercent >= 0 ? '+' : ''}${it.priceDiffPercent}%) [${
            it.priceStatus === 'match'
              ? 'SESUAI'
              : it.priceStatus === 'under_price'
              ? 'PO LEBIH RENDAH'
              : 'PO LEBIH TINGGI'
          }]`
        : '';
    const moqStr = it.calculation.moqResult?.roundedMoq
      ? ` | MOQ: ${it.calculation.moqResult.roundedMoq} pcs`
      : '';
    const qtyStr = it.quantityPcs ? ` | Qty: ${it.quantityPcs.toLocaleString('id-ID')} pcs` : '';
    const warnStr = it.warnings.length > 0 ? ` | Warning: ${it.warnings.join('; ')}` : '';
    return `${i + 1}. ${it.itemName}: ${it.substanceLabel} · ${it.flute} | ${dimStr}${qtyStr}${moqStr} | Sistem: ${formatRupiah(it.calculation.hargaBersihPerM2)}/M² (${sysPcs}) | Harga PO: ${poPcs}${diffStr}${warnStr}`;
  });

  const footer =
    report.totalSystemValueRp > 0
      ? `Total Nilai Sistem: ${formatRupiah(report.totalSystemValueRp)}${
          report.totalPoValueRp ? ` | Total Nilai PO: ${formatRupiah(report.totalPoValueRp)}` : ''
        } | Total Tonase: ${(report.totalTonnageKg / 1000).toFixed(2)} ton`
      : '';

  return `${headerLines.join('\n')}\n${itemLines.join('\n')}${footer ? `\n${footer}` : ''}\nINSTRUKSI: Jelaskan hasil validasi PO ini secara ringkas, tegas, dan akurat memakai angka eksak di atas (jangan hitung ulang manual).`;
}

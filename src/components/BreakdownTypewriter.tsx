import React, { useState, useMemo } from 'react';
import {
  Copy,
  Check,
  Calculator,
} from 'lucide-react';
import {
  PricingCalculationResult,
  CustomerDiscountItem,
  formatRupiah,
} from '../utils/pricingEngine';
import { triggerHaptic } from '../utils/hapticsAndImport';

interface BreakdownTypewriterProps {
  result: PricingCalculationResult;
  customer?: CustomerDiscountItem | null;
  customerMarginResolution?: {
    effectiveMarginPercent: number;
    customerSpecial275EfOverrideActive: boolean;
    modeLabel: string;
  } | null;
}

export const BreakdownTypewriter: React.FC<BreakdownTypewriterProps> = ({
  result,
  customer,
  customerMarginResolution,
}) => {
  const [copied, setCopied] = useState(false);
  const [isCompact, setIsCompact] = useState(false);

  const marginSign = result.marginPercent > 0 ? '+' : '';
  const modSign = result.totalAdditiveModifierPercent > 0 ? '+' : '';
  const modNominalSign = result.totalAdditiveNominalRp >= 0 ? '+' : '−';

  // Helper for conditional percentage coloring:
  // < 0 (e.g. -5%)  => merah tua (text-red-700 dark:text-red-400 font-bold)
  // > 0 (e.g. +5%)  => hijau tua (text-emerald-700 dark:text-emerald-400 font-bold)
  // === 0 (0%)      => hitam tebal (text-[#1C1B1A] dark:text-[#F2EFE9] font-bold)
  const getPercentColorClass = (val: number): string => {
    if (val < 0) {
      return 'text-red-700 dark:text-red-400 font-bold';
    }
    if (val > 0) {
      return 'text-emerald-700 dark:text-emerald-400 font-bold';
    }
    return 'text-[#1C1B1A] dark:text-[#F2EFE9] font-bold';
  };

  // Construct copyable plain-text breakdown without deckle and without kelipatan 50
  const plainTextBreakdown = useMemo(() => {
    const downgradeText =
      result.downgradeDetails.length === 0
        ? `   • Diskon Downgrade : -0% (Standar)`
        : [
            `   • Diskon Downgrade : -${result.totalDowngradePercent}%`,
            ...result.downgradeDetails.map((dw) => `     - ${dw.reason}`),
          ].join('\n');

    const upgradeText =
      result.upgradeDetails.length === 0
        ? `   • Upgrade Nominal  : +Rp 0 (Standar)`
        : [
            `   • Upgrade Nominal  : +${formatRupiah(result.totalNominalUpgrade)}`,
            ...result.upgradeDetails.map((u) => `     - ${u.reason}`),
          ].join('\n');

    const lines: string[] = [
      `=== RINCIAN KALKULASI HARGA KARTON ===`,
      `Spesifikasi : ${result.inputSubstanceString} (${result.input.flute})`,
      `Tipe Dinding: ${result.isDoubleWall ? 'Double Wall 5-Layer' : 'Single Wall 3-Layer'}`,
      ``,
      `1. Base Master Table:`,
      `   • Acuan    : ${result.mappedReferenceSubstance} ${result.autoSwapped ? '(Auto-Swap)' : ''}`,
      `   • Base Rp  : ${formatRupiah(result.basePrice)} / M²`,
      ``,
      `2. PriceList:`,
      upgradeText,
      `   • PriceList: ${formatRupiah(result.virtualBase)} / M²`,
      ``,
      `3. Lightweight (${modSign}${result.totalAdditiveModifierPercent}%):`,
      `   • Margin   : ${marginSign}${result.marginPercent}% ${customer ? `(${customer.name})` : ''}`,
      `   • Mult 275 : +${result.totalMultiplierPercent}%`,
      downgradeText,
      `   • Nominal  : ${modNominalSign}${formatRupiah(Math.abs(result.totalAdditiveNominalRp), true)} / M²`,
      ``,
      `4. Harga bersih (Per M²):`,
      `   • Rumus    : ${formatRupiah(result.virtualBase)} ${result.totalAdditiveModifierPercent >= 0 ? '+' : '−'} ${Math.abs(result.totalAdditiveModifierPercent)}%`,
      `   • Desimal  : Rp ${result.hargaFinalMentah.toFixed(2)}`,
      `   • Akhir    : ${formatRupiah(result.hargaBersihPerM2)} / M² (Pembulatan 5)`,
    ];

    if (result.areaPerSheetM2 && result.hargaPerSheetRp !== undefined) {
      lines.push(
        ``,
        `5. Hitung Luas & Harga/Pcs:`,
        `   • Dimensi  : ${result.input.sheetLengthMm} × ${result.input.sheetWidthMm} mm`,
        `   • Luas/Pcs : (${result.input.sheetLengthMm} × ${result.input.sheetWidthMm}) ÷ 1.000.000 = ${result.areaPerSheetM2.toFixed(5)} M²`,
        result.moqResult ? `   • MOQ      : ${result.moqResult.roundedMoq.toLocaleString('id-ID')} pcs (Min. 500m)` : '',
        `   • Rumus    : ${result.areaPerSheetM2.toFixed(5)} M² × ${formatRupiah(result.hargaBersihPerM2)}`,
        `   • HARGA/PCS: ${formatRupiah(result.hargaPerSheetRp)} / pcs`
      );
    }

    if (result.weightResult && result.weightResult.beratPerPcsGram > 0) {
      lines.push(
        ``,
        `6. Berat & Tonase:`,
        `   • Berat/Pcs: ${result.weightResult.beratPerPcsKg.toFixed(4)} kg`,
        `   • Rp / Kg  : Rp ${result.weightResult.rpPerKg.toLocaleString('id-ID')} / kg`,
        `   • Rumus Rp/Kg : ${formatRupiah(result.hargaPerSheetRp || 0)} ÷ ${result.weightResult.beratPerPcsKg.toFixed(4)} kg`
      );
      if (result.input.quantityPcs && result.weightResult.tonaseTon > 0) {
        lines.push(
          `   • Tonase   : ${result.weightResult.tonaseTon.toFixed(2)} ton`
        );
      }
    }

    return lines.filter(Boolean).join('\n');
  }, [result, customer, marginSign, modSign, modNominalSign]);

  const handleCopyText = async () => {
    try {
      triggerHaptic('medium');
      await navigator.clipboard.writeText(plainTextBreakdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  const cleanDowngradeReason = (reason: string) =>
    reason.replace(/\s*\([^)]*%\s*(?:SW|DW)\)\s*$/i, '').trim();

  return (
    <div className="pt-2.5 space-y-3 font-sans text-xs min-w-0">
      {/* Top Utility Ribbon: Quick Copy & Density Toggle */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/6 dark:border-white/8 text-[11px]">
        <div className="flex items-center gap-1.5 text-neutral-500 dark:text-neutral-400 font-medium shrink-0">
          <Calculator className="w-3.5 h-3.5 text-[#C65D3B]" />
          <span>Rumus</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsCompact(!isCompact)}
            className="text-[10px] text-neutral-500 dark:text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-[#F2EFE9] underline decoration-dotted cursor-pointer transition-colors whitespace-nowrap"
          >
            {isCompact ? 'Tampilan Detail' : 'Tampilan Ringkas'}
          </button>

          <button
            type="button"
            onClick={handleCopyText}
            className={`flex items-center gap-1 px-2 py-0.5 rounded-xs font-mono text-[10px] font-semibold transition-colors cursor-pointer select-none whitespace-nowrap ${
              copied
                ? 'bg-emerald-600 text-white'
                : 'bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-black/8 dark:hover:bg-white/8 text-neutral-700 dark:text-neutral-300 border border-black/8 dark:border-white/10'
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3 h-3" />
                <span>Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Salin Teks</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* Step 1: Base Harga Master Table                           */}
      {/* ========================================================= */}
      <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
              Step 1
            </span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
              Harga Dasar
            </span>
          </div>
          <div className="font-mono font-bold text-xs text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums shrink-0 whitespace-nowrap text-right">
            {formatRupiah(result.basePrice)}{' '}
            <span className="text-[10px] font-normal text-neutral-400">/ M²</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono pt-1 border-t border-black/4 dark:border-white/6 text-neutral-600 dark:text-neutral-400">
          <div className="p-1.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
            <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
              {result.isSubstance90Pricelist ? 'Pricelist 90 (Exact)' : 'Acuan'}
            </span>
            <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] block truncate mt-0.5">
              {result.mappedReferenceSubstance}
            </span>
          </div>
          <div className="p-1.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
            <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
              Flute
            </span>
            <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] block truncate mt-0.5">
              {result.input.flute} · {result.isDoubleWall ? 'DW (5L)' : 'SW (3L)'}
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* Step 2: PriceList & Nominal Upgrades                      */}
      {/* ========================================================= */}
      <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
              Step 2
            </span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
              Pembentukan PriceList
            </span>
          </div>
          <div className="font-mono font-bold text-xs text-amber-700 dark:text-amber-400 tabular-nums shrink-0 whitespace-nowrap text-right">
            {result.totalNominalUpgrade > 0
              ? `+${formatRupiah(result.totalNominalUpgrade)}`
              : '+Rp 0'}
          </div>
        </div>

        {/* Rincian Tambahan Nominal Upgrade */}
        {result.upgradeDetails.length > 0 && (
          <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 text-[10px] font-mono">
            <div className="flex flex-wrap items-center justify-between gap-1 text-amber-700 dark:text-amber-400 font-bold">
              <span>Upgrade Nominal : +{formatRupiah(result.totalNominalUpgrade)}</span>
              <span className="text-[9px] text-neutral-400 font-normal">
                (Di atas Base M125)
              </span>
            </div>
            <div className="space-y-1 text-neutral-600 dark:text-neutral-300">
              {result.upgradeDetails.map((up, idx) => (
                <div key={idx} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 leading-snug">- {up.reason}</span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400 tabular-nums shrink-0 whitespace-nowrap">
                    +{formatRupiah(up.amountRp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Symmetrical Math Formula Card — Mobile Safe */}
        <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1 text-[10.5px] font-mono min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-neutral-500 text-[10px] shrink-0">
              Rumus PriceList:
            </span>
            <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums text-right">
              {formatRupiah(result.basePrice)} + {formatRupiah(result.totalNominalUpgrade)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-black/4 dark:border-white/6">
            <span className="text-neutral-500 text-[10px] shrink-0">Hasil:</span>
            <span className="text-[#C65D3B] font-bold tabular-nums whitespace-nowrap">
              {formatRupiah(result.virtualBase)} / M²
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* Step 3: Lightweight (%)                                   */}
      {/* ========================================================= */}
      <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
              Step 3
            </span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
              Lightweight (%)
            </span>
          </div>
          <div
            className={`font-mono text-xs tabular-nums shrink-0 whitespace-nowrap text-right ${getPercentColorClass(
              result.totalAdditiveModifierPercent
            )}`}
          >
            {modSign}{result.totalAdditiveModifierPercent}%
          </div>
        </div>

        {/* 3-Part Component Cards — Equal Height & Aligned Baselines */}
        <div className="grid grid-cols-3 gap-1.5 text-[10.5px] font-mono pt-1 border-t border-black/4 dark:border-white/6">
          <div className="p-1.5 sm:p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0 flex flex-col justify-between">
            <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
              Diskon
            </span>
            <span
              className={`block tabular-nums whitespace-nowrap mt-0.5 text-[11px] ${getPercentColorClass(
                result.marginPercent
              )}`}
            >
              {marginSign}{result.marginPercent}%
            </span>
            <span
              className="block text-[8.5px] text-neutral-400 truncate mt-0.5 font-sans"
              title={customer ? customer.name : 'Global'}
            >
              {customer ? customer.name : 'Acuan'}
            </span>
          </div>

          <div className="p-1.5 sm:p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0 flex flex-col justify-between">
            <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
              Mult 275/EF
            </span>
            <span
              className={`block tabular-nums whitespace-nowrap mt-0.5 text-[11px] ${getPercentColorClass(
                result.totalMultiplierPercent
              )}`}
            >
              {result.totalMultiplierPercent > 0 ? `+${result.totalMultiplierPercent}%` : '0%'}
            </span>
            <span className="block text-[8.5px] text-neutral-400 truncate mt-0.5 font-sans">
              {result.totalMultiplierPercent > 0 ? 'Aktif' : 'Nol'}
            </span>
          </div>

          <div className="p-1.5 sm:p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0 flex flex-col justify-between">
            <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
              Downgrade
            </span>
            <span
              className={`block tabular-nums whitespace-nowrap mt-0.5 text-[11px] ${
                result.totalDowngradePercent > 0
                  ? 'text-red-700 dark:text-red-400 font-bold'
                  : 'text-[#1C1B1A] dark:text-[#F2EFE9] font-bold'
              }`}
            >
              {result.totalDowngradePercent > 0 ? `−${result.totalDowngradePercent}%` : '0%'}
            </span>
            <span className="block text-[8.5px] text-neutral-400 truncate mt-0.5 font-sans">
              {result.isSubstance90Pricelist
                ? 'Tanpa Downgrade'
                : result.totalDowngradePercent > 0
                ? 'Potongan'
                : 'Nol'}
            </span>
          </div>
        </div>

        {/* Rincian Penjelasan Downgrade */}
        {result.downgradeDetails.length > 0 && (
          <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 text-[10px] font-mono">
            <div className="flex flex-wrap items-center justify-between gap-1 text-red-700 dark:text-red-400 font-bold pb-1 border-b border-black/4 dark:border-white/6">
              <span>Diskon Downgrade : −{result.totalDowngradePercent}%</span>
              <span className="text-[9px] text-neutral-400 font-normal font-sans">
                {result.isDoubleWall ? 'Double Wall' : 'Single Wall'}
              </span>
            </div>
            <div className="space-y-1 text-neutral-600 dark:text-neutral-300">
              {result.downgradeDetails.map((dw, idx) => (
                <div key={idx} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 leading-snug">
                    - {cleanDowngradeReason(dw.reason)}
                  </span>
                  <span className="font-bold text-red-700 dark:text-red-400 tabular-nums shrink-0 whitespace-nowrap">
                    −{dw.discountPercent}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Rincian Multiplier 275/EF jika ada */}
        {result.multiplierDetails.length > 0 && result.totalMultiplierPercent > 0 && (
          <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 text-[10px] font-mono">
            <div className="flex flex-wrap items-center justify-between gap-1 text-emerald-700 dark:text-emerald-400 font-bold pb-1 border-b border-black/4 dark:border-white/6">
              <span>Multiplier 275 / EF : +{result.totalMultiplierPercent}%</span>
              <span className="text-[9px] text-neutral-400 font-normal font-sans">
                Bahan K275 / Flute E/F
              </span>
            </div>
            <div className="space-y-1 text-neutral-600 dark:text-neutral-300">
              {result.multiplierDetails.map((m, idx) => (
                <div key={idx} className="flex items-start justify-between gap-2">
                  <span className="min-w-0 leading-snug">- {m.label}</span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-400 tabular-nums shrink-0 whitespace-nowrap">
                    +{m.percent}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Additive Formula Bar — 2 Clean Rows, Zero Overlap */}
        <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 text-[10px] font-mono min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
            <span className="text-neutral-500 shrink-0">Rumus:</span>
            <span className="tabular-nums text-right">
              (
              <span className={getPercentColorClass(result.marginPercent)}>
                {marginSign}{result.marginPercent}%
              </span>
              ) + (
              <span className={getPercentColorClass(result.totalMultiplierPercent)}>
                +{result.totalMultiplierPercent}%
              </span>
              ) − (
              <span
                className={
                  result.totalDowngradePercent > 0
                    ? 'text-red-700 dark:text-red-400 font-bold'
                    : 'text-[#1C1B1A] dark:text-[#F2EFE9] font-bold'
                }
              >
                {result.totalDowngradePercent}%
              </span>
              )
            </span>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 pt-1 border-t border-black/4 dark:border-white/6">
            <span className="text-neutral-500 shrink-0">Hasil:</span>
            <div className="flex items-baseline flex-wrap justify-end gap-1 tabular-nums">
              <span className={getPercentColorClass(result.totalAdditiveModifierPercent)}>
                {modSign}{result.totalAdditiveModifierPercent}%
              </span>
              <span className="text-neutral-400 font-normal text-[9.5px] whitespace-nowrap">
                ({modNominalSign}{formatRupiah(Math.abs(result.totalAdditiveNominalRp), true)} / M²)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* Step 4: Harga Bersih / M² (Clean 3-Row Stack — No Clip)   */}
      {/* ========================================================= */}
      <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
              Step 4
            </span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
              Harga bersih (Per M²)
            </span>
          </div>
          <div className="font-mono font-bold text-xs text-[#C65D3B] tabular-nums shrink-0 whitespace-nowrap text-right">
            {formatRupiah(result.hargaBersihPerM2)}{' '}
            <span className="text-[10px] font-normal text-neutral-400">/ M²</span>
          </div>
        </div>

        {/* Dedicated Math Formula Card: Stacked Key-Value Rows (Mobile & Desktop Safe) */}
        <div className="p-2.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 font-mono text-[10.5px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-neutral-500 text-[10px] shrink-0">Rumus:</span>
            <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums text-right whitespace-nowrap">
              {formatRupiah(result.virtualBase)} {result.totalAdditiveModifierPercent >= 0 ? '+' : '−'} {Math.abs(result.totalAdditiveModifierPercent)}%
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 pt-1.5 border-t border-black/4 dark:border-white/6 text-[10px]">
            <span className="text-neutral-500 shrink-0">Desimal:</span>
            <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
              Rp {result.hargaFinalMentah.toFixed(2)}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 pt-1.5 border-t border-black/4 dark:border-white/6 text-[10px]">
            <span className="text-neutral-500 shrink-0">Pembulatan 5:</span>
            <span className="text-[#C65D3B] text-xs font-bold tabular-nums whitespace-nowrap">
              {formatRupiah(result.hargaBersihPerM2)} / M²
            </span>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* Step 5: Luas Sheet & Harga / Pcs (Symmetrical & Clean)     */}
      {/* ========================================================= */}
      {result.areaPerSheetM2 && result.hargaPerSheetRp !== undefined && (
        <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
                Step 5
              </span>
              <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
                Hitung Luas & Harga/Pcs
              </span>
            </div>
            <div className="font-mono font-bold text-xs text-[#C65D3B] tabular-nums shrink-0 whitespace-nowrap text-right">
              {formatRupiah(result.hargaPerSheetRp)}{' '}
              <span className="text-[10px] font-normal text-neutral-400">/ pcs</span>
            </div>
          </div>

          {/* Symmetrical 2 Cards: Luas Sheet Area & MOQ Produksi */}
          <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-mono pt-1 border-t border-black/4 dark:border-white/6">
            <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
              <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
                Luas Sheet (M²)
              </span>
              <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] text-xs block tabular-nums whitespace-nowrap mt-0.5">
                {result.areaPerSheetM2.toFixed(5)} M²
              </span>
              <span className="block text-[9px] text-neutral-400 mt-0.5 tabular-nums truncate">
                {result.input.sheetLengthMm} × {result.input.sheetWidthMm} mm
              </span>
            </div>

            {result.moqResult && (
              <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
                <span className="text-neutral-400 block text-[9px] uppercase tracking-wide truncate">
                  MOQ Produksi
                </span>
                <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] text-xs block tabular-nums whitespace-nowrap mt-0.5">
                  {result.moqResult.roundedMoq.toLocaleString('id-ID')} pcs
                </span>
                <span className="block text-[9px] text-neutral-400 mt-0.5 tabular-nums truncate">
                  {result.moqResult.out} Out
                </span>
              </div>
            )}
          </div>

          {/* Rumus Hitung Luas — Clean & Mobile Safe */}
          <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1.5 text-[10px] font-mono">
            <div className="flex flex-wrap items-center justify-between gap-1 text-[#1C1B1A] dark:text-[#F2EFE9] font-bold">
              <span>Rumus Hitung Luas</span>
              <span className="text-[9px] text-neutral-400 font-normal">
                (P × L ÷ 1.000.000)
              </span>
            </div>
            <div className="space-y-1 text-neutral-600 dark:text-neutral-300">
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">- Panjang (P)</span>
                <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums shrink-0 whitespace-nowrap">
                  {result.input.sheetLengthMm} mm
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="min-w-0">- Lebar (L)</span>
                <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums shrink-0 whitespace-nowrap">
                  {result.input.sheetWidthMm} mm
                </span>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                <span className="min-w-0">- Konversi M²</span>
                <span className="text-neutral-700 dark:text-neutral-300 font-medium tabular-nums text-right">
                  ({result.input.sheetLengthMm} × {result.input.sheetWidthMm}) ÷ 1.000.000
                </span>
              </div>
            </div>
          </div>

          {/* Clean Prominent Highlight for Harga / Pcs */}
          <div className="flex items-center justify-between gap-2 p-2.5 rounded-xs bg-[#C65D3B]/10 dark:bg-[#C65D3B]/15 border-l-[3px] border-[#C65D3B] text-xs">
            <div className="min-w-0 pr-1">
              <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] block tracking-tight">
                Harga/Pcs
              </span>
              <span className="text-[10px] text-neutral-500 dark:text-neutral-400 font-mono block truncate">
                {result.areaPerSheetM2.toFixed(5)} M² × {formatRupiah(result.hargaBersihPerM2)}
              </span>
            </div>
            <div className="text-base sm:text-lg font-bold font-mono text-[#C65D3B] tabular-nums shrink-0 whitespace-nowrap text-right">
              {formatRupiah(result.hargaPerSheetRp)}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* Step 6: Berat Karton, Tonase & Nilai Rp / Kg              */}
      {/* ========================================================= */}
      {result.weightResult && result.weightResult.beratPerPcsGram > 0 && (
        <div className="p-2.5 rounded-md bg-[#F9F8F6] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="px-1.5 py-0.5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] font-mono text-[10px] font-bold shrink-0 whitespace-nowrap">
                Step 6
              </span>
              <span className="font-semibold text-neutral-800 dark:text-neutral-200 text-xs truncate">
                Spesifikasi Berat & Tonase
              </span>
            </div>
            <div className="font-mono font-bold text-xs text-[#C65D3B] tabular-nums shrink-0 whitespace-nowrap text-right">
              Rp {result.weightResult.rpPerKg.toLocaleString('id-ID')}{' '}
              <span className="text-[10px] font-normal text-neutral-400">/ kg</span>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10px] sm:text-[10.5px] font-mono pt-1 border-t border-black/4 dark:border-white/6">
            <div className="p-1.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
              <span className="text-neutral-400 block text-[8.5px] sm:text-[9px] uppercase tracking-wide truncate">
                Berat / Pcs
              </span>
              <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] block whitespace-nowrap tabular-nums mt-0.5">
                {result.weightResult.beratPerPcsKg.toFixed(4)} kg
              </span>
            </div>

            <div className="p-1.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
              <span className="text-neutral-400 block text-[8.5px] sm:text-[9px] uppercase tracking-wide truncate">
                Nilai Rp / Kg
              </span>
              <span className="font-bold text-[#C65D3B] block whitespace-nowrap tabular-nums mt-0.5">
                Rp {result.weightResult.rpPerKg.toLocaleString('id-ID')}
              </span>
            </div>

            <div className="p-1.5 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 min-w-0">
              <span className="text-neutral-400 block text-[8.5px] sm:text-[9px] uppercase tracking-wide truncate">
                Total Tonase
              </span>
              <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] block whitespace-nowrap tabular-nums mt-0.5">
                {result.input.quantityPcs && result.weightResult.tonaseTon > 0
                  ? `${result.weightResult.tonaseTon.toFixed(2)} ton`
                  : result.weightResult.moqTonaseTon
                  ? `${result.weightResult.moqTonaseTon.toFixed(2)} ton`
                  : '—'}
              </span>
            </div>
          </div>

          {/* Rp / Kg Logic Formula Bar — Stacked on Mobile, Clean Inline on Desktop */}
          <div className="p-2 rounded-xs bg-white dark:bg-[#141210] border border-black/4 dark:border-white/6 space-y-1 text-[10px] font-mono min-w-0">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
              <span className="text-neutral-500 shrink-0">Rumus Rp/Kg:</span>
              <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums text-right">
                {formatRupiah(result.hargaPerSheetRp || 0)} ÷ {result.weightResult.beratPerPcsKg.toFixed(4)} kg
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-black/4 dark:border-white/6">
              <span className="text-neutral-500 shrink-0">Hasil:</span>
              <span className="text-[#C65D3B] font-bold tabular-nums whitespace-nowrap">
                Rp {result.weightResult.rpPerKg.toLocaleString('id-ID')} / kg
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

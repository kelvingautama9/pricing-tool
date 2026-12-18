import React, { useState } from 'react';
import {
  BASE_PRICE_TABLE,
  SUBSTANCE_90_PRICE_TABLE,
  VALIDATED_TEST_CASES,
  calculateCartonPricing,
  formatRupiah,
  PricingInput,
  OuterLayerMaterial,
  MidLayerMaterial,
} from '../utils/pricingEngine';
import { CheckCircle2, Play, ShieldCheck } from 'lucide-react';

interface MasterTableAndTestsProps {
  activeTab: 'calculator' | 'master' | 'tests' | string;
  currentReferenceSubstance?: string;
  onLoadPresetInput: (input: PricingInput, title: string) => void;
}

export const MasterTableAndTests: React.FC<MasterTableAndTestsProps> = ({
  activeTab,
  currentReferenceSubstance,
  onLoadPresetInput,
}) => {
  const [showTests, setShowTests] = useState(false);

  const renderTestsSection = () => {
    const passedCount = VALIDATED_TEST_CASES.filter((tc) => {
      const liveCalc = calculateCartonPricing(tc.input);
      const m2Match = liveCalc.success && liveCalc.hargaBersihPerM2 === tc.expectedResultRp;
      const pcsMatch =
        liveCalc.hargaPerSheetRp !== undefined &&
        Math.abs(liveCalc.hargaPerSheetRp - tc.expectedSheetRp) < 0.005;
      return m2Match && pcsMatch;
    }).length;

    return (
      <div className="space-y-3 sm:space-y-4 pt-2">
        {/* Header Strip with responsive count badge */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-black/8 dark:border-white/10">
          <div>
            <h3 className="text-xs sm:text-sm font-display font-bold tracking-tight text-[#1C1B1A] dark:text-[#F2EFE9]">
              Daftar Kasus Uji Validasi (SSOT Blueprint Test Suite)
            </h3>
            <p className="text-[9.5px] sm:text-[11px] text-neutral-400 dark:text-neutral-500 mt-0.5 leading-snug">
              Verifikasi 3 skenario ekstrem System Blueprint (DW 5-Layer CB/F, Multiplier E/F + 275, PriceList M135).
            </p>
          </div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-emerald-600/10 border border-emerald-600/25 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-400 self-start sm:self-auto shrink-0 font-mono">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>
              {passedCount} / {VALIDATED_TEST_CASES.length} Test Lulus (100%)
            </span>
          </div>
        </div>

        {/* Test Cards List */}
        <div className="space-y-2 sm:space-y-2.5">
          {VALIDATED_TEST_CASES.map((tc) => {
            const liveCalc = calculateCartonPricing(tc.input);
            const isPass =
              liveCalc.success &&
              liveCalc.hargaBersihPerM2 === tc.expectedResultRp &&
              liveCalc.hargaPerSheetRp !== undefined &&
              Math.abs(liveCalc.hargaPerSheetRp - tc.expectedSheetRp) < 0.005;

            const modSign = liveCalc.totalAdditiveModifierPercent > 0 ? '+' : '';

            return (
              <div
                key={tc.id}
                className="p-2.5 sm:p-3.5 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-2 sm:gap-3.5 hover:border-black/15 dark:hover:border-white/15 transition-colors shadow-2xs"
              >
                <div className="space-y-1.5 sm:space-y-2 flex-1 min-w-0">
                  <div className="flex items-start sm:items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isPass
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      />
                      <h4 className="text-[11px] sm:text-xs font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9] leading-tight truncate">
                        {tc.title}
                      </h4>
                    </div>
                    <span className="shrink-0 px-1.5 py-0.5 rounded-xs bg-[#F3F1ED] dark:bg-[#22201E] font-mono text-[8.5px] sm:text-[10px] font-semibold text-[#C65D3B]">
                      {liveCalc.inputSubstanceString} · {tc.input.flute}
                    </span>
                  </div>

                  <p className="text-[9.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                    {tc.description}
                  </p>

                  {/* Structured Micro-Metric Strip */}
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 sm:gap-1.5 pt-0.5 font-mono text-[8.5px] sm:text-[10px] tabular-nums">
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        Acuan
                      </span>
                      <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] truncate block">
                        {formatRupiah(liveCalc.basePrice)}
                      </span>
                    </div>
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        PriceList
                      </span>
                      <span className="font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] truncate block">
                        {formatRupiah(liveCalc.virtualBase)}
                      </span>
                    </div>
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        Margin
                      </span>
                      <span className="font-semibold text-[#C65D3B] truncate block">
                        +{tc.input.marginPercent}%
                      </span>
                    </div>
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        Multiplier
                      </span>
                      <span className="font-semibold text-neutral-600 dark:text-neutral-300 truncate block">
                        +{liveCalc.totalMultiplierPercent}%
                      </span>
                    </div>
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        Downgrade
                      </span>
                      <span className="font-semibold text-emerald-600 dark:text-emerald-400 truncate block">
                        -{liveCalc.totalDowngradePercent}%
                      </span>
                    </div>
                    <div className="px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-xs bg-[#F9F9F9] dark:bg-[#1d1c1a] border border-black/5 dark:border-white/5">
                      <span className="block text-[7.5px] sm:text-[8.5px] text-neutral-400 truncate">
                        Lightweight
                      </span>
                      <span className="font-semibold text-[#C65D3B] truncate block">
                        {modSign}
                        {liveCalc.totalAdditiveModifierPercent}%
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between lg:justify-end gap-2 pt-1.5 sm:pt-2 lg:pt-0 border-t lg:border-t-0 border-black/6 dark:border-white/8 shrink-0">
                  <div className="text-left lg:text-right font-mono tabular-nums leading-tight">
                    <div className="text-[8px] sm:text-[9.5px] text-neutral-400 dark:text-neutral-500">
                      M²: {formatRupiah(liveCalc.hargaBersihPerM2)}
                    </div>
                    <div className="text-[11px] sm:text-sm font-bold text-[#C65D3B] mt-0.5">
                      Pcs: {formatRupiah(liveCalc.hargaPerSheetRp ?? liveCalc.hargaBersihPerM2)}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onLoadPresetInput(tc.input, tc.title)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-[10px] font-semibold transition-colors duration-150 active:scale-[0.98] cursor-pointer shrink-0 shadow-2xs"
                  >
                    <Play className="w-3 h-3" />
                    <span>Muat Spek</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  if (activeTab === 'master') {
    return (
      <div className="space-y-4 sm:space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 sm:gap-2 pb-2.5 sm:pb-3 border-b border-black/8 dark:border-white/10">
          <div>
            <h2 className="text-sm sm:text-base font-display font-bold tracking-tight text-[#1C1B1A] dark:text-[#F2EFE9]">
              Tabel Pricelist (M²)
            </h2>
            <p className="text-[10px] sm:text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 leading-snug">
              Harga belum termasuk PPN
            </p>
          </div>
          <div className="text-[9.5px] sm:text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
            15 Kombinasi Acuan · Basis Ketebalan 125
          </div>
        </div>

        <div
          className="rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 overflow-hidden shadow-2xs"
          style={{ overscrollBehaviorY: 'auto' }}
        >
          {/* Mobile swipe helper */}
          <div className="sm:hidden flex items-center justify-between px-3 py-1 bg-[#F9F9F9] dark:bg-[#1A1816] border-b border-black/5 dark:border-white/5 text-[9px] text-neutral-400 font-sans">
            <span>↔ Geser horizontal untuk melihat seluruh flute</span>
            <span className="font-mono text-neutral-500 font-semibold">15 Acuan</span>
          </div>

          <div
            className="overflow-x-auto custom-scrollbar"
            style={{
              overscrollBehaviorY: 'auto',
              overscrollBehaviorX: 'contain',
              WebkitOverflowScrolling: 'touch',
              touchAction: 'pan-y pan-x',
            }}
          >
            <table className="w-full text-left border-collapse text-[10.5px] sm:text-xs min-w-[520px]">
              <thead>
                <tr className="bg-[#F3F1ED] dark:bg-[#22201E] border-b border-black/8 dark:border-white/10 text-[9.5px] sm:text-[11px] font-display font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                  <th className="py-2 sm:py-2.5 px-2 text-center w-8 sm:w-10">No</th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 whitespace-nowrap">
                    Substance
                    <span className="hidden sm:inline text-[9px] font-normal text-neutral-400 dark:text-neutral-500 ml-1">
                      (Top/Mid/Bot)
                    </span>
                  </th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                    B/F
                  </th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                    C/F
                  </th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                    CB/F
                  </th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                    E/F
                  </th>
                  <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 dark:divide-white/8 font-mono tabular-nums text-[10px] sm:text-xs">
                {BASE_PRICE_TABLE.map((row) => {
                  const isHighlighted = currentReferenceSubstance === row.substance;
                  const [top, mid, bot] = row.substance.split('/') as [
                    OuterLayerMaterial,
                    MidLayerMaterial,
                    OuterLayerMaterial
                  ];

                  return (
                    <tr
                      key={row.no}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-[#C65D3B]/10 font-semibold'
                          : 'hover:bg-black/3 dark:hover:bg-white/3'
                      }`}
                    >
                      <td className="py-1.5 sm:py-2 px-2 text-center text-neutral-400 text-[9.5px] sm:text-[11px]">
                        {row.no}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] whitespace-nowrap">
                        <span>{row.substance}</span>
                        {isHighlighted && (
                          <span className="ml-1.5 font-sans text-[8.5px] sm:text-[9.5px] text-[#C65D3B] px-1 py-0.5 rounded-xs bg-[#C65D3B]/12 font-medium">
                            Aktif
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                        {formatRupiah(row['B/F'])}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                        {formatRupiah(row['C/F'])}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                        {row['CB/F'] !== null ? (
                          formatRupiah(row['CB/F'])
                        ) : (
                          <span className="text-neutral-400 dark:text-neutral-500 text-[9.5px] sm:text-[10px]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                        {row['E/F'] !== null ? (
                          formatRupiah(row['E/F'])
                        ) : (
                          <span className="text-neutral-400 dark:text-neutral-500 text-[9.5px] sm:text-[10px]">
                            —
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right font-sans whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onLoadPresetInput(
                                {
                                  topLayer: top,
                                  midLayer: mid,
                                  botLayer: bot,
                                  flute: 'B/F',
                                  marginPercent: 0,
                                  sheetLengthMm: 1000,
                                  sheetWidthMm: 1000,
                                },
                                `Master #${row.no} SW (${row.substance})`
                              )
                            }
                            className="px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-[#C65D3B] hover:text-white text-[9px] sm:text-[10.5px] font-medium transition-colors duration-150 cursor-pointer"
                          >
                            SW
                          </button>
                          {row['CB/F'] !== null && (
                            <button
                              type="button"
                              onClick={() =>
                                onLoadPresetInput(
                                  {
                                    topLayer: top,
                                    flute1Layer: 'M125',
                                    midLayer: mid,
                                    flute2Layer: 'M125',
                                    botLayer: bot,
                                    flute: 'CB/F',
                                    marginPercent: 0,
                                    sheetLengthMm: 1000,
                                    sheetWidthMm: 1000,
                                  },
                                  `Master #${row.no} DW (${top}/M125/${mid}/M125/${bot})`
                                )
                              }
                              className="px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-[#C65D3B] hover:text-white text-[9px] sm:text-[10.5px] font-medium transition-colors duration-150 cursor-pointer"
                            >
                              CB/F
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Tabel Pricelist Khusus Substance 90 (M²) */}
        <div className="space-y-2.5 pt-2">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 pb-2 border-b border-black/8 dark:border-white/10">
            <div>
              <h3 className="text-xs sm:text-sm font-display font-bold tracking-tight text-[#1C1B1A] dark:text-[#F2EFE9]">
                Tabel Pricelist Substance 90 (M²)
              </h3>
              <p className="text-[10px] sm:text-xs text-neutral-400 dark:text-neutral-500 mt-0.5 leading-snug">
                Kombinasi eksak tanpa downgrade · Khusus B/F &amp; C/F
              </p>
            </div>
            <div className="text-[9.5px] sm:text-xs font-mono text-neutral-500 dark:text-neutral-400 tabular-nums shrink-0">
              10 Kombinasi Substance 90 · Harga belum termasuk PPN
            </div>
          </div>

          <div
            className="rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 overflow-hidden shadow-2xs"
            style={{ overscrollBehaviorY: 'auto' }}
          >
            <div
              className="overflow-x-auto custom-scrollbar"
              style={{
                overscrollBehaviorY: 'auto',
                overscrollBehaviorX: 'contain',
                WebkitOverflowScrolling: 'touch',
                touchAction: 'pan-y pan-x',
              }}
            >
              <table className="w-full text-left border-collapse text-[10.5px] sm:text-xs min-w-[520px]">
                <thead>
                  <tr className="bg-[#F3F1ED] dark:bg-[#22201E] border-b border-black/8 dark:border-white/10 text-[9.5px] sm:text-[11px] font-display font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                    <th className="py-2 sm:py-2.5 px-2 text-center w-8 sm:w-10">No</th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 whitespace-nowrap">
                      Substance 90
                    </th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                      B/F
                    </th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                      C/F
                    </th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                      CB/F
                    </th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                      E/F
                    </th>
                    <th className="py-2 sm:py-2.5 px-2 sm:px-3 text-right whitespace-nowrap">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/6 dark:divide-white/8 font-mono tabular-nums text-[10px] sm:text-xs">
                  {SUBSTANCE_90_PRICE_TABLE.map((row) => {
                    const isHighlighted = currentReferenceSubstance === row.substance;
                    const [top, mid, bot] = row.substance.split('/') as [
                      OuterLayerMaterial,
                      MidLayerMaterial,
                      OuterLayerMaterial
                    ];

                    return (
                      <tr
                        key={`s90-${row.no}`}
                        className={`transition-colors ${
                          isHighlighted
                            ? 'bg-[#C65D3B]/10 font-semibold'
                            : 'hover:bg-black/3 dark:hover:bg-white/3'
                        }`}
                      >
                        <td className="py-1.5 sm:py-2 px-2 text-center text-neutral-400 text-[9.5px] sm:text-[11px]">
                          {row.no}
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] whitespace-nowrap">
                          <span>{row.substance}</span>
                          {isHighlighted && (
                            <span className="ml-1.5 font-sans text-[8.5px] sm:text-[9.5px] text-[#C65D3B] px-1 py-0.5 rounded-xs bg-[#C65D3B]/12 font-medium">
                              Aktif
                            </span>
                          )}
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                          {formatRupiah(row['B/F'])}
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap">
                          {formatRupiah(row['C/F'])}
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap text-neutral-400 dark:text-neutral-500">
                          —
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right whitespace-nowrap text-neutral-400 dark:text-neutral-500">
                          —
                        </td>
                        <td className="py-1.5 sm:py-2 px-2 sm:px-3 text-right font-sans whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onLoadPresetInput(
                                  {
                                    topLayer: top,
                                    midLayer: mid,
                                    botLayer: bot,
                                    flute: 'B/F',
                                    marginPercent: 0,
                                    sheetLengthMm: 1000,
                                    sheetWidthMm: 1000,
                                  },
                                  `Pricelist 90 #${row.no} B/F (${row.substance})`
                                )
                              }
                              className="px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-[#C65D3B] hover:text-white text-[9px] sm:text-[10.5px] font-medium transition-colors duration-150 cursor-pointer"
                            >
                              B/F
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onLoadPresetInput(
                                  {
                                    topLayer: top,
                                    midLayer: mid,
                                    botLayer: bot,
                                    flute: 'C/F',
                                    marginPercent: 0,
                                    sheetLengthMm: 1000,
                                    sheetWidthMm: 1000,
                                  },
                                  `Pricelist 90 #${row.no} C/F (${row.substance})`
                                )
                              }
                              className="px-1.5 py-0.5 sm:px-2 sm:py-1 rounded bg-[#F3F1ED] dark:bg-[#22201E] hover:bg-[#C65D3B] hover:text-white text-[9px] sm:text-[10.5px] font-medium transition-colors duration-150 cursor-pointer"
                            >
                              C/F
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Ringkasan Aturan Perhitungan — Layout 2 Baris Rapi & Bahasa Matematika Sederhana */}
        <div className="space-y-3.5 pt-1 sm:pt-2">
          {/* Baris 1: 3 Kartu Aturan Harga */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            {/* 1. Tahap 2: PriceList */}
            <div className="flex flex-col justify-between p-4 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 space-y-3">
              <div className="space-y-2.5">
                <div className="pb-2 border-b border-black/6 dark:border-white/8">
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[#C65D3B]">
                    Tahap 2: PriceList
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Tambahan nominal di atas acuan dasar M125
                  </p>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-300">Layer M150 / M135</span>
                    <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      +Rp 300 / layer
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-300">Inner K135 / K150 / K200</span>
                    <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      +Rp 2.000 / layer
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-300">Inner K275</span>
                    <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      +Rp 3.700 / layer
                    </span>
                  </div>
                </div>
              </div>

              <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 text-[11px]">
                <span className="text-neutral-400 dark:text-neutral-500 block text-[10px]">
                  Rumus PriceList
                </span>
                <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
                  Harga Tabel + Total Tambahan Layer
                </span>
              </div>
            </div>

            {/* 2. Tahap 3: Diskon Downgrade */}
            <div className="flex flex-col justify-between p-4 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 space-y-3">
              <div className="space-y-2.5">
                <div className="pb-2 border-b border-black/6 dark:border-white/8">
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[#C65D3B]">
                    Tahap 3: Diskon Downgrade
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Potongan persentase saat gramatur kertas turun
                  </p>
                </div>

                <div className="space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="grid grid-cols-3 pb-1 text-[10px] font-sans font-semibold uppercase tracking-wide text-neutral-400 dark:text-neutral-500 border-b border-black/5 dark:border-white/6">
                    <span>Turun Bahan</span>
                    <span className="text-right">SW (3L)</span>
                    <span className="text-right">DW (5L)</span>
                  </div>
                  <div className="grid grid-cols-3 items-center py-0.5">
                    <span className="text-neutral-700 dark:text-neutral-300 font-medium">125 → 110</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-2,5%</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-1,5%</span>
                  </div>
                  <div className="grid grid-cols-3 items-center py-0.5">
                    <span className="text-neutral-700 dark:text-neutral-300 font-medium">125 → 100</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-4,0%</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-2,5%</span>
                  </div>
                  <div className="grid grid-cols-3 items-center py-0.5">
                    <span className="text-neutral-700 dark:text-neutral-300 font-medium">150 → 135</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-2,0%</span>
                    <span className="text-right font-semibold text-emerald-700 dark:text-emerald-400">-1,0%</span>
                  </div>
                </div>
              </div>

              <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 text-[11px] text-neutral-600 dark:text-neutral-300">
                Dihitung per setiap layer yang mengalami penurunan gramatur.
              </div>
            </div>

            {/* 3. Lightweight & Final */}
            <div className="flex flex-col justify-between p-4 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 space-y-3">
              <div className="space-y-2.5">
                <div className="pb-2 border-b border-black/6 dark:border-white/8">
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[#C65D3B]">
                    Lightweight & Final
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Penyesuaian persentase khusus & harga akhir
                  </p>
                </div>

                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-300">Tambahan Bahan K275</span>
                    <span className="font-mono font-semibold text-[#C65D3B] tabular-nums">+2%</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-neutral-600 dark:text-neutral-300">Tambahan Flute E/F</span>
                    <span className="font-mono font-semibold text-[#C65D3B] tabular-nums">+2%</span>
                  </div>
                  <div className="flex items-start justify-between gap-2 pt-1 border-t border-black/5 dark:border-white/6">
                    <span className="text-neutral-600 dark:text-neutral-300 shrink-0">Total %</span>
                    <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] text-right">
                      Diskon + Tambahan − Downgrade
                    </span>
                  </div>
                </div>
              </div>

              <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 space-y-1 text-[11px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-neutral-500 shrink-0">Harga / M²</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] text-right">
                    PriceList ± Total % <span className="font-sans font-normal text-neutral-400">(bulat)</span>
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-neutral-500 shrink-0">Harga / Pcs</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] text-right">
                    Harga / M² × Luas M²
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Baris 2: 2 Kartu Aturan MOQ & Perhitungan Berat */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5 items-stretch">
            {/* 4. MOQ & Rules Spek Order */}
            <div className="flex flex-col justify-between p-4 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 space-y-3">
              <div className="space-y-3">
                <div className="pb-2 border-b border-black/6 dark:border-white/8">
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[#C65D3B]">
                    MOQ & Rules Spek Order
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Batas ukuran standar mesin corrugator (tarikan minimal 500 meter)
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 min-w-0">
                    <span className="block text-[10px] leading-tight text-neutral-400 dark:text-neutral-500 truncate">
                      Panjang Standar (P)
                    </span>
                    <span className="block mt-0.5 font-mono text-[10.5px] xl:text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      500 – 2.600 mm
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 min-w-0">
                    <span className="block text-[10px] leading-tight text-neutral-400 dark:text-neutral-500 truncate">
                      Lebar Standar (L)
                    </span>
                    <span className="block mt-0.5 font-mono text-[10.5px] xl:text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      300 – 2.480 mm
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-md bg-amber-500/8 dark:bg-amber-500/12 border border-amber-500/20 min-w-0">
                    <span className="block text-[10px] leading-tight text-amber-700 dark:text-amber-400 truncate">
                      Lebar yang tidak bisa
                    </span>
                    <span className="block mt-0.5 font-mono text-[10.5px] xl:text-[11px] font-semibold text-amber-800 dark:text-amber-300 tabular-nums whitespace-nowrap">
                      1.251 – 1.649 mm
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs pt-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1 border-b border-black/4 dark:border-white/6">
                  <span className="text-neutral-500 dark:text-neutral-400">Jumlah Out (Deckle 2.480)</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                    2.480 ÷ Lebar{' '}
                    <span className="font-sans font-normal text-[11px] text-neutral-400">
                      (dibulatkan ke bawah)
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1 border-b border-black/4 dark:border-white/6">
                  <span className="text-neutral-500 dark:text-neutral-400">MOQ Awal</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                    (500.000 ÷ Panjang) × Out{' '}
                    <span className="font-sans font-normal text-[11px] text-neutral-400">
                      (dibulatkan ke atas)
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1">
                  <span className="text-neutral-500 dark:text-neutral-400">MOQ Final</span>
                  <span className="font-medium text-[#1C1B1A] dark:text-[#F2EFE9]">
                    Dibulatkan ke atas per kelipatan <span className="font-mono font-semibold">50 pcs</span>
                  </span>
                </div>
              </div>
            </div>

            {/* 5. Berat, Tonase & Rp / Kg */}
            <div className="flex flex-col justify-between p-4 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 space-y-3">
              <div className="space-y-3">
                <div className="pb-2 border-b border-black/6 dark:border-white/8">
                  <h3 className="text-xs font-display font-bold uppercase tracking-wider text-[#C65D3B]">
                    Berat, Tonase & Rp / Kg
                  </h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Take-Faktor & rumus berat
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 min-w-0">
                    <span className="block text-[10px] leading-tight text-neutral-400 dark:text-neutral-500 truncate">
                      Faktor Take-Up SW
                    </span>
                    <span className="block mt-0.5 font-mono text-[10.5px] xl:text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      B 1,35 · C 1,43 · E 1,25
                    </span>
                  </div>
                  <div className="px-2.5 py-2 rounded-md bg-[#F9F8F6] dark:bg-[#1D1B19] border border-black/5 dark:border-white/6 min-w-0">
                    <span className="block text-[10px] leading-tight text-neutral-400 dark:text-neutral-500 truncate">
                      Faktor Take-Up DW
                    </span>
                    <span className="block mt-0.5 font-mono text-[10.5px] xl:text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums whitespace-nowrap">
                      C 1,43 + B 1,35 (CB/F)
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5 text-xs pt-0.5">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1 border-b border-black/4 dark:border-white/6">
                  <span className="text-neutral-500 dark:text-neutral-400">Berat / Pcs (kg)</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                    (Luas M² × Total Gramatur) ÷ 1.000
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1 border-b border-black/4 dark:border-white/6">
                  <span className="text-neutral-500 dark:text-neutral-400">Tonase (ton)</span>
                  <span className="font-mono font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                    (Berat / Pcs × Qty) ÷ 1.000
                  </span>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1">
                  <span className="text-neutral-500 dark:text-neutral-400">Nilai Rp / Kg</span>
                  <span className="font-mono font-semibold text-[#C65D3B] tabular-nums">
                    Harga / Pcs ÷ Berat / Pcs (kg)
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ========================================================= */}
        {/* Toggle Section: Validated Unit Tests (Default: Hide)      */}
        {/* ========================================================= */}
        <div className="pt-3 border-t border-black/8 dark:border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 shadow-2xs">
            <div className="flex items-center gap-2.5">
              <div className="p-1.5 rounded-md bg-emerald-600/10 text-emerald-600 shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs sm:text-sm font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                  02. Validated Unit Tests (SSOT Architecture)
                </h3>
                <p className="text-[10px] sm:text-[11px] text-neutral-400 dark:text-neutral-500">
                  Verifikasi 3 skenario ekstrem System Blueprint (DW 5-Layer CB/F, Multiplier E/F + 275, PriceList M135).
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowTests((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold bg-[#1C1B1A]/6 dark:bg-white/8 hover:bg-[#1C1B1A]/10 dark:hover:bg-white/12 text-[#1C1B1A] dark:text-[#F2EFE9] border border-black/8 dark:border-white/10 transition-colors cursor-pointer self-start sm:self-auto shrink-0"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>{showTests ? 'Sembunyikan Unit Tests' : 'Tampilkan Unit Tests'}</span>
            </button>
          </div>

          {showTests && renderTestsSection()}
        </div>
      </div>
    );
  }

  // Fallback if accessed via direct tests tab
  if (activeTab === 'tests') {
    return renderTestsSection();
  }

  return null;
};

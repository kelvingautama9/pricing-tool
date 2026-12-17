import React from 'react';
import {
  Calculator,
  FileCheck2,
  AlertTriangle,
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  Layers,
} from 'lucide-react';
import { PoValidationReport, ValidatedPoItem } from '../utils/poAnalyzer';
import { formatRupiah, PricingInput } from '../utils/pricingEngine';
import type { BatchRowItem } from './BatchCalculator';

interface PoValidationCardProps {
  report: PoValidationReport;
  onApplyItemToCalculator?: (
    spec: Partial<PricingInput>,
    customerId?: string | null,
    title?: string
  ) => void;
  onApplyAllToBatch?: (items: BatchRowItem[], customerId?: string | null) => void;
}

export const PoValidationCard: React.FC<PoValidationCardProps> = ({
  report,
  onApplyItemToCalculator,
  onApplyAllToBatch,
}) => {
  if (!report || !report.items || report.items.length === 0) return null;

  const handleApplySingle = (item: ValidatedPoItem) => {
    if (!onApplyItemToCalculator) return;
    onApplyItemToCalculator(
      {
        topLayer: item.topLayer,
        flute1Layer: item.flute === 'CB/F' ? item.flute1Layer || 'M125' : undefined,
        midLayer: item.midLayer,
        flute2Layer: item.flute === 'CB/F' ? item.flute2Layer || 'M125' : undefined,
        botLayer: item.botLayer,
        flute: item.flute,
        marginPercent: item.effectiveMarginPercent,
        sheetLengthMm: item.sheetLengthMm || undefined,
        sheetWidthMm: item.sheetWidthMm || undefined,
        quantityPcs: item.quantityPcs,
      },
      report.matchedCustomerId ?? undefined,
      report.poNumber ? `PO ${report.poNumber} · ${item.itemName}` : `PO · ${item.itemName}`
    );
  };

  const handleSendAllToBatch = () => {
    if (!onApplyAllToBatch) return;
    const batchRows: BatchRowItem[] = report.items.map((item, idx) => ({
      id: `po-batch-${Date.now()}-${idx}`,
      name: item.itemName || `PO Item ${idx + 1}`,
      flute: item.flute,
      topLayer: item.topLayer,
      flute1Layer: item.flute === 'CB/F' ? item.flute1Layer || 'M125' : undefined,
      midLayer: item.midLayer,
      flute2Layer: item.flute === 'CB/F' ? item.flute2Layer || 'M125' : undefined,
      botLayer: item.botLayer,
      sheetLengthMm: item.sheetLengthMm || 0,
      sheetWidthMm: item.sheetWidthMm || 0,
      marginPercent: item.effectiveMarginPercent,
      quantityPcs: item.quantityPcs,
    }));
    onApplyAllToBatch(batchRows, report.matchedCustomerId ?? null);
  };

  const renderStatusBadge = (item: ValidatedPoItem) => {
    if (item.priceStatus === 'match') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-emerald-600/12 text-emerald-700 dark:text-emerald-400 font-mono text-[10px] font-semibold">
          <CheckCircle2 className="w-3 h-3 shrink-0" />
          <span>Sesuai</span>
        </span>
      );
    }
    if (item.priceStatus === 'under_price') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-rose-600/12 text-rose-700 dark:text-rose-400 font-mono text-[10px] font-semibold">
          <TrendingDown className="w-3 h-3 shrink-0" />
          <span>PO {item.priceDiffPercent}%</span>
        </span>
      );
    }
    if (item.priceStatus === 'over_price') {
      return (
        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-amber-600/12 text-amber-800 dark:text-amber-300 font-mono text-[10px] font-semibold">
          <TrendingUp className="w-3 h-3 shrink-0" />
          <span>PO +{item.priceDiffPercent}%</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-1.5 py-0.5 rounded-xs bg-black/5 dark:bg-white/10 text-neutral-500 font-mono text-[10px]">
        Estimasi Sistem
      </span>
    );
  };

  return (
    <div className="mb-3 rounded-md border border-black/12 dark:border-white/12 bg-[#FAF8F5] dark:bg-[#1B1917] overflow-hidden">
      {/* Header Bar */}
      <div className="px-3 py-2.5 bg-[#F3F1ED] dark:bg-[#23201D] border-b border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex items-center gap-2">
          <FileCheck2 className="w-4 h-4 text-[#C65D3B] shrink-0" />
          <div className="min-w-0">
            <div className="text-[11.5px] font-display font-bold text-[#1C1B1A] dark:text-[#F2EFE9] truncate">
              Validasi PO Deterministik
              {report.poNumber ? ` · #${report.poNumber}` : ''}
            </div>
            <div className="text-[10px] text-neutral-500 dark:text-neutral-400 truncate">
              {report.matchedCustomerName
                ? `${report.matchedCustomerName} (${report.matchedCustomerTier} · SW ${report.matchedCustomerSwMargin}%)`
                : report.rawCustomerName
                ? `${report.rawCustomerName} (Diskon Manual/Aktif)`
                : report.sourceFileName}
              {report.poDate ? ` · ${report.poDate}` : ''}
            </div>
          </div>
        </div>

        {onApplyAllToBatch && (
          <button
            type="button"
            onClick={handleSendAllToBatch}
            className="px-2.5 py-1.5 rounded-xs bg-[#C65D3B] hover:bg-[#b24f2f] text-white text-[10.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
          >
            <Layers className="w-3 h-3 shrink-0" />
            <span>Kirim ke Multi Item ({report.items.length})</span>
          </button>
        )}
      </div>

      {/* Validated Items List */}
      <div className="divide-y divide-black/6 dark:divide-white/8">
        {report.items.map((item, idx) => (
          <div key={item.id} className="p-3 space-y-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-[10px] font-bold text-neutral-400">
                    #{idx + 1}
                  </span>
                  <span className="text-[11.5px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] truncate max-w-[220px] sm:max-w-none">
                    {item.itemName}
                  </span>
                  {renderStatusBadge(item)}
                </div>
                <div className="font-mono text-[11px] font-bold text-[#C65D3B]">
                  {item.substanceLabel} · {item.flute}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-mono text-neutral-600 dark:text-neutral-400">
                  <span>
                    {item.sheetLengthMm && item.sheetWidthMm
                      ? `${item.sheetLengthMm}×${item.sheetWidthMm} mm`
                      : 'Ukuran belum tertera'}
                  </span>
                  {item.quantityPcs ? (
                    <span>Qty: {item.quantityPcs.toLocaleString('id-ID')} pcs</span>
                  ) : null}
                  {item.calculation.moqResult?.roundedMoq ? (
                    <span>
                      MOQ: {item.calculation.moqResult.roundedMoq.toLocaleString('id-ID')} pcs (
                      {item.calculation.moqResult.out} Out)
                    </span>
                  ) : null}
                </div>
              </div>

              {onApplyItemToCalculator && (
                <button
                  type="button"
                  onClick={() => handleApplySingle(item)}
                  className="px-2.5 py-1.5 rounded-xs bg-white dark:bg-[#161311] hover:bg-[#C65D3B] text-[#1C1B1A] dark:text-[#F2EFE9] hover:text-white border border-black/12 dark:border-white/12 hover:border-[#C65D3B] text-[10.5px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors shrink-0"
                >
                  <Calculator className="w-3 h-3 shrink-0" />
                  <span>Terapkan ke Kalkulator</span>
                </button>
              )}
            </div>

            {/* Price Comparison Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1.5 text-[10.5px] font-mono">
              <div className="px-2 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/6 dark:border-white/8">
                <div className="text-[9.5px] uppercase text-neutral-400">Harga Sistem</div>
                <div className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                  {item.calculation.hargaPerSheetRp
                    ? `${formatRupiah(item.calculation.hargaPerSheetRp, true)}/pcs`
                    : `${formatRupiah(item.calculation.hargaBersihPerM2)}/M²`}
                </div>
                {item.calculation.hargaPerSheetRp ? (
                  <div className="text-[9.5px] text-neutral-500">
                    {formatRupiah(item.calculation.hargaBersihPerM2)}/M²
                  </div>
                ) : null}
              </div>

              <div className="px-2 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/6 dark:border-white/8">
                <div className="text-[9.5px] uppercase text-neutral-400">Harga di PO</div>
                <div className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                  {item.poUnitPriceRp
                    ? `${formatRupiah(item.poUnitPriceRp, true)}/pcs`
                    : 'Tidak tertulis'}
                </div>
                {typeof item.priceDiffRp === 'number' ? (
                  <div
                    className={`text-[9.5px] font-semibold tabular-nums ${
                      item.priceStatus === 'match'
                        ? 'text-emerald-600'
                        : item.priceStatus === 'under_price'
                        ? 'text-rose-600'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    Selisih {item.priceDiffRp >= 0 ? '+' : ''}
                    {formatRupiah(item.priceDiffRp, true)}
                  </div>
                ) : null}
              </div>

              <div className="col-span-2 sm:col-span-1 px-2 py-1.5 rounded-xs bg-white dark:bg-[#161311] border border-black/6 dark:border-white/8">
                <div className="text-[9.5px] uppercase text-neutral-400">Berat & Rp/Kg</div>
                <div className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9] tabular-nums">
                  {item.calculation.weightResult?.beratPerPcsKg
                    ? `${item.calculation.weightResult.beratPerPcsKg.toFixed(4)} kg/pcs`
                    : '-'}
                </div>
                {item.calculation.weightResult?.rpPerKg ? (
                  <div className="text-[9.5px] text-neutral-500">
                    Rp {item.calculation.weightResult.rpPerKg.toLocaleString('id-ID')}/kg
                  </div>
                ) : null}
              </div>
            </div>

            {/* Warnings */}
            {item.warnings.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {item.warnings.map((w, wIdx) => (
                  <div
                    key={wIdx}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-amber-500/10 border border-amber-600/25 text-amber-800 dark:text-amber-300 text-[10px]"
                  >
                    <AlertTriangle className="w-3 h-3 shrink-0" />
                    <span>{w}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Footer Totals */}
      {report.totalSystemValueRp > 0 && (
        <div className="px-3 py-2 bg-[#F3F1ED] dark:bg-[#23201D] border-t border-black/8 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-mono">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Total Sistem:{' '}
              <strong className="text-[#1C1B1A] dark:text-[#F2EFE9]">
                {formatRupiah(report.totalSystemValueRp)}
              </strong>
            </span>
            {report.totalPoValueRp ? (
              <span>
                Total PO:{' '}
                <strong className="text-[#C65D3B]">
                  {formatRupiah(report.totalPoValueRp)}
                </strong>
              </span>
            ) : null}
          </div>
          {report.totalTonnageKg > 0 && (
            <span className="text-neutral-500">
              Tonase:{' '}
              <strong className="text-[#1C1B1A] dark:text-[#F2EFE9]">
                {(report.totalTonnageKg / 1000).toFixed(2)} ton
              </strong>
            </span>
          )}
        </div>
      )}
    </div>
  );
};

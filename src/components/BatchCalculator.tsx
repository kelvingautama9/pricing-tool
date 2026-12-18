import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import {
  calculateCartonPricing,
  formatRupiah,
  PricingInput,
  OuterLayerMaterial,
  MidLayerMaterial,
  FluteType,
  OUTER_LAYER_OPTIONS,
  MID_LAYER_OPTIONS,
  FLUTE_OPTIONS,
  CustomerDiscountItem,
  resolveCustomerEffectiveMargin,
} from '../utils/pricingEngine';
import { CustomerDiscountPicker } from './CustomerDiscountPicker';
import {
  ExcelSelectCell,
  ExcelNumberCell,
  GridMoveDirection,
} from './ExcelSpreadsheetCells';
import {
  Plus,
  Trash2,
  Copy,
  Download,
  ExternalLink,
  RotateCcw,
  Check,
  Calculator,
  Columns3,
  GripVertical,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
} from 'lucide-react';
import * as XLSX from 'xlsx';

type BatchColumnKey =
  | 'flute'
  | 'layers'
  | 'dimensions'
  | 'disc'
  | 'moq'
  | 'hargaPcs'
  | 'qty'
  | 'totalBerat'
  | 'totalHarga'
  | 'modifier'
  | 'hargaM2'
  | 'beratPcs'
  | 'rpPerKg'
  | 'actions';

type BatchDiscountMode = 'global' | 'custom';

const ORDER_ESTIMATION_COLS: BatchColumnKey[] = ['qty', 'totalBerat', 'totalHarga'];

const BATCH_COLUMNS_META: Array<{ key: BatchColumnKey; label: string }> = [
  { key: 'flute', label: 'Flute' },
  { key: 'layers', label: 'Susunan Layer' },
  { key: 'dimensions', label: 'Dimensi (mm)' },
  { key: 'disc', label: 'Disc' },
  { key: 'moq', label: 'MOQ' },
  { key: 'hargaPcs', label: 'Harga / Pcs' },
  { key: 'qty', label: 'QTY' },
  { key: 'totalBerat', label: 'Total Berat' },
  { key: 'totalHarga', label: 'Total Harga' },
  { key: 'beratPcs', label: 'Berat / Pcs' },
  { key: 'rpPerKg', label: 'Rp / Kg' },
  { key: 'modifier', label: 'Lightweight %' },
  { key: 'hargaM2', label: 'Harga / M²' },
  { key: 'actions', label: 'Aksi' },
];

const BATCH_COLUMN_LABEL_MAP: Record<BatchColumnKey, string> = Object.fromEntries(
  BATCH_COLUMNS_META.map((c) => [c.key, c.label])
) as Record<BatchColumnKey, string>;

const DEFAULT_COLUMN_ORDER: BatchColumnKey[] = BATCH_COLUMNS_META.map((c) => c.key);

const DEFAULT_VISIBLE_COLUMNS: Record<BatchColumnKey, boolean> = {
  flute: true,
  layers: true,
  dimensions: true,
  disc: true,
  moq: true,
  hargaPcs: true,
  qty: true,
  totalBerat: true,
  totalHarga: true,
  beratPcs: true,
  rpPerKg: true,
  modifier: true,
  hargaM2: true,
  actions: true,
};

const STORAGE_KEY_BATCH_ITEMS = 'mypak_batch_items_v2';
const STORAGE_KEY_VISIBLE_COLS = 'mypak_batch_visible_cols_v1';
const STORAGE_KEY_COL_ORDER = 'mypak_batch_col_order_v2';
const STORAGE_KEY_DISCOUNT_MODE = 'mypak_batch_discount_mode_v1';
const STORAGE_KEY_ORDER_ESTIMATION = 'mypak_batch_order_estimation_v1';

type EditableCellColKey =
  | 'flute'
  | 'topLayer'
  | 'flute1Layer'
  | 'midLayer'
  | 'flute2Layer'
  | 'botLayer'
  | 'sheetLengthMm'
  | 'sheetWidthMm'
  | 'disc'
  | 'qty';

function formatWeightKg(kg: number): string {
  return kg.toFixed(4);
}

function formatTon(kg: number): string {
  return `${(kg / 1000).toFixed(2)} ton`;
}

export interface BatchRowItem {
  id: string;
  name: string;
  flute: FluteType;
  topLayer: OuterLayerMaterial;
  flute1Layer?: MidLayerMaterial;
  midLayer: MidLayerMaterial;
  flute2Layer?: MidLayerMaterial;
  botLayer: OuterLayerMaterial;
  sheetLengthMm: number;
  sheetWidthMm: number;
  marginPercent: number;
  quantityPcs?: number;
}

const DEFAULT_INITIAL_ITEMS: BatchRowItem[] = [
  {
    id: 'batch-1',
    name: 'Item 1',
    flute: 'B/F',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
    marginPercent: 0,
  },
  {
    id: 'batch-2',
    name: 'Item 2',
    flute: 'B/F',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
    marginPercent: 0,
  },
  {
    id: 'batch-3',
    name: 'Item 3',
    flute: 'B/F',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    sheetLengthMm: 0,
    sheetWidthMm: 0,
    marginPercent: 0,
  },
];

const DEFAULT_SAMPLE_ITEMS: BatchRowItem[] = [
  {
    id: 'batch-1',
    name: 'Item 1',
    flute: 'B/F',
    topLayer: 'K125',
    midLayer: 'M125',
    botLayer: 'M125',
    sheetLengthMm: 1200,
    sheetWidthMm: 800,
    marginPercent: 0,
    quantityPcs: 1000,
  },
  {
    id: 'batch-2',
    name: 'Item 2',
    flute: 'C/F',
    topLayer: 'K150',
    midLayer: 'M125',
    botLayer: 'K125',
    sheetLengthMm: 1860,
    sheetWidthMm: 1161,
    marginPercent: 0,
    quantityPcs: 500,
  },
  {
    id: 'batch-3',
    name: 'Item 3',
    flute: 'CB/F',
    topLayer: 'K200',
    flute1Layer: 'M125',
    midLayer: 'M125',
    flute2Layer: 'M125',
    botLayer: 'K200',
    sheetLengthMm: 2100,
    sheetWidthMm: 1400,
    marginPercent: 0,
    quantityPcs: 300,
  },
];

interface BatchCalculatorProps {
  onOpenInSingleCalculator: (input: PricingInput, title: string, customerId?: string | null) => void;
  customers?: CustomerDiscountItem[];
  selectedCustomerId?: string | null;
  onSelectCustomer?: (customer: CustomerDiscountItem | null) => void;
  onAddCustomer?: (item: Omit<CustomerDiscountItem, 'id'>) => void;
  onUpdateCustomer?: (item: CustomerDiscountItem) => void;
  onDeleteCustomer?: (id: string) => void;
  onBulkImportCustomers?: (items: CustomerDiscountItem[]) => void;
  activeMarginPercent?: number;
  onChangeMarginPercent?: (margin: number) => void;
  onBatchItemsChange?: (items: BatchRowItem[]) => void;
}

export const BatchCalculator: React.FC<BatchCalculatorProps> = ({
  onOpenInSingleCalculator,
  customers = [],
  selectedCustomerId = null,
  onSelectCustomer,
  onAddCustomer,
  onUpdateCustomer,
  onDeleteCustomer,
  onBulkImportCustomers,
  activeMarginPercent,
  onChangeMarginPercent,
  onBatchItemsChange,
}) => {
  const [items, setItems] = useState<BatchRowItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_BATCH_ITEMS);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_INITIAL_ITEMS;
  });

  const [discountMode, setDiscountMode] = useState<BatchDiscountMode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_DISCOUNT_MODE);
      if (saved === 'custom' || saved === 'global') return saved;
    } catch {
      // ignore
    }
    return 'global';
  });
  const [orderEstimationMode, setOrderEstimationMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STORAGE_KEY_ORDER_ESTIMATION) === 'true';
    } catch {
      // ignore
    }
    return false;
  });
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [visibleColumns, setVisibleColumns] = useState<Record<BatchColumnKey, boolean>>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_VISIBLE_COLS);
      if (saved) {
        const parsed = JSON.parse(saved);
        return { ...DEFAULT_VISIBLE_COLUMNS, ...parsed };
      }
    } catch {
      // ignore
    }
    return DEFAULT_VISIBLE_COLUMNS;
  });
  const [columnOrder, setColumnOrder] = useState<BatchColumnKey[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_COL_ORDER);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter((k): k is BatchColumnKey =>
            DEFAULT_COLUMN_ORDER.includes(k as BatchColumnKey)
          );
          const missing = DEFAULT_COLUMN_ORDER.filter((k) => !valid.includes(k));
          const merged = [...valid];
          for (const m of missing) {
            if (m === 'disc') {
              const dimIdx = merged.indexOf('dimensions');
              if (dimIdx !== -1) {
                merged.splice(dimIdx + 1, 0, 'disc');
                continue;
              }
            }
            if (ORDER_ESTIMATION_COLS.includes(m)) {
              const anchorIdx =
                m === 'qty'
                  ? merged.indexOf('hargaPcs')
                  : m === 'totalBerat'
                  ? merged.indexOf('qty')
                  : merged.indexOf('totalBerat');
              if (anchorIdx !== -1) {
                merged.splice(anchorIdx + 1, 0, m);
                continue;
              }
            }
            merged.push(m);
          }
          return merged;
        }
      }
    } catch {
      // ignore
    }
    return DEFAULT_COLUMN_ORDER;
  });
  const [draggedCol, setDraggedCol] = useState<BatchColumnKey | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    key: BatchColumnKey;
    position: 'before' | 'after';
  } | null>(null);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const columnMenuRef = useRef<HTMLDivElement | null>(null);
  const cellRefsMap = useRef<Map<string, HTMLElement>>(new Map());
  const [globalMarginValue, setGlobalMarginValue] = useState<number>(() =>
    typeof activeMarginPercent === 'number' ? activeMarginPercent : (items[0]?.marginPercent ?? 0)
  );
  const [customMarginInput, setCustomMarginInput] = useState<string>(() =>
    String(typeof activeMarginPercent === 'number' ? activeMarginPercent : (items[0]?.marginPercent ?? 0))
  );
  const [marginAppliedFeedback, setMarginAppliedFeedback] = useState(false);

  // Persist discount mode, order estimation mode, custom column visibility & custom order
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DISCOUNT_MODE, discountMode);
    } catch {
      // ignore
    }
  }, [discountMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_ORDER_ESTIMATION, String(orderEstimationMode));
    } catch {
      // ignore
    }
  }, [orderEstimationMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_VISIBLE_COLS, JSON.stringify(visibleColumns));
    } catch {
      // ignore
    }
  }, [visibleColumns]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_COL_ORDER, JSON.stringify(columnOrder));
    } catch {
      // ignore
    }
  }, [columnOrder]);

  // Close column filter dropdown on outside click or Escape
  useEffect(() => {
    if (!columnMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setColumnMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [columnMenuOpen]);

  const isColumnEnabledByMode = useCallback(
    (k: BatchColumnKey) => {
      if (k === 'disc' && discountMode !== 'custom') return false;
      if (ORDER_ESTIMATION_COLS.includes(k) && !orderEstimationMode) return false;
      return true;
    },
    [discountMode, orderEstimationMode]
  );

  const activeColumnOrder = useMemo(
    () => columnOrder.filter(isColumnEnabledByMode),
    [columnOrder, isColumnEnabledByMode]
  );

  const activeDefaultColumnOrder = useMemo(
    () => DEFAULT_COLUMN_ORDER.filter(isColumnEnabledByMode),
    [isColumnEnabledByMode]
  );

  const toggleOrderEstimationMode = () => {
    setOrderEstimationMode((prev) => {
      const next = !prev;
      if (next) {
        setVisibleColumns((cols) => ({
          ...cols,
          qty: true,
          totalBerat: true,
          totalHarga: true,
        }));
      }
      return next;
    });
  };

  const toggleColumnVisibility = (key: BatchColumnKey) => {
    setVisibleColumns((prev) => {
      const activeCount = activeColumnOrder.filter((k) => prev[k]).length;
      if (prev[key] && activeCount <= 1) return prev; // Keep at least 1 column visible
      return { ...prev, [key]: !prev[key] };
    });
  };

  const reorderColumns = useCallback(
    (sourceKey: BatchColumnKey, targetKey: BatchColumnKey, position: 'before' | 'after') => {
      if (sourceKey === targetKey) return;
      setColumnOrder((prev) => {
        const withoutSource = prev.filter((k) => k !== sourceKey);
        const targetIdx = withoutSource.indexOf(targetKey);
        if (targetIdx === -1) return prev;
        const insertIdx = position === 'before' ? targetIdx : targetIdx + 1;
        const next = [...withoutSource];
        next.splice(insertIdx, 0, sourceKey);
        return next;
      });
    },
    []
  );

  const moveColumnByStep = useCallback(
    (key: BatchColumnKey, delta: -1 | 1) => {
      const idx = activeColumnOrder.indexOf(key);
      if (idx === -1) return;
      const targetIdx = idx + delta;
      if (targetIdx < 0 || targetIdx >= activeColumnOrder.length) return;
      const targetKey = activeColumnOrder[targetIdx];
      reorderColumns(key, targetKey, delta < 0 ? 'before' : 'after');
    },
    [activeColumnOrder, reorderColumns]
  );

  const resetColumnsToDefault = () => {
    setVisibleColumns(DEFAULT_VISIBLE_COLUMNS);
    setColumnOrder(DEFAULT_COLUMN_ORDER);
  };

  const orderedVisibleColumns = useMemo(
    () => activeColumnOrder.filter((key) => visibleColumns[key]),
    [activeColumnOrder, visibleColumns]
  );

  const visibleColCount = orderedVisibleColumns.length;
  const totalActiveColCount = activeColumnOrder.length;

  const isCustomColumnOrder = useMemo(
    () => activeColumnOrder.some((key, idx) => key !== activeDefaultColumnOrder[idx]),
    [activeColumnOrder, activeDefaultColumnOrder]
  );

  // Dynamic logical order of all editable cells reflecting custom column order
  const dynamicEditableColOrder = useMemo<EditableCellColKey[]>(() => {
    const order: EditableCellColKey[] = [];
    for (const colKey of activeColumnOrder) {
      if (colKey === 'flute') order.push('flute');
      else if (colKey === 'layers') {
        order.push('topLayer', 'flute1Layer', 'midLayer', 'flute2Layer', 'botLayer');
      } else if (colKey === 'dimensions') {
        order.push('sheetLengthMm', 'sheetWidthMm');
      } else if (colKey === 'disc') {
        order.push('disc');
      } else if (colKey === 'qty') {
        order.push('qty');
      }
    }
    return order;
  }, [activeColumnOrder]);

  // Helper: get list of visible editable columns for a specific row (respects custom column order)
  const getRowEditableCols = useCallback(
    (item: BatchRowItem): EditableCellColKey[] => {
      const isDw = item.flute === 'CB/F';
      const cols: EditableCellColKey[] = [];
      for (const colKey of orderedVisibleColumns) {
        if (colKey === 'flute') {
          cols.push('flute');
        } else if (colKey === 'layers') {
          cols.push('topLayer');
          if (isDw) cols.push('flute1Layer');
          cols.push('midLayer');
          if (isDw) cols.push('flute2Layer');
          cols.push('botLayer');
        } else if (colKey === 'dimensions') {
          cols.push('sheetLengthMm', 'sheetWidthMm');
        } else if (colKey === 'disc') {
          cols.push('disc');
        } else if (colKey === 'qty') {
          cols.push('qty');
        }
      }
      return cols;
    },
    [orderedVisibleColumns]
  );

  const registerCellRef = useCallback(
    (rowIdx: number, colKey: EditableCellColKey) => (el: HTMLElement | null) => {
      const mapKey = `${rowIdx}:${colKey}`;
      if (el) {
        cellRefsMap.current.set(mapKey, el);
      } else {
        cellRefsMap.current.delete(mapKey);
      }
    },
    []
  );

  const focusGridCell = useCallback((rowIdx: number, colKey: EditableCellColKey) => {
    const el = cellRefsMap.current.get(`${rowIdx}:${colKey}`);
    if (el) {
      el.focus();
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }, []);

  // Excel-like grid navigation handler across rows and columns
  const handleNavigateGrid = useCallback(
    (rowIdx: number, colKey: EditableCellColKey, dir: GridMoveDirection) => {
      const currentRow = items[rowIdx];
      if (!currentRow) return;
      const rowCols = getRowEditableCols(currentRow);
      const colPos = rowCols.indexOf(colKey);
      if (colPos === -1) return;

      if (dir === 'right') {
        if (colPos < rowCols.length - 1) {
          focusGridCell(rowIdx, rowCols[colPos + 1]);
        }
        return;
      }

      if (dir === 'left') {
        if (colPos > 0) {
          focusGridCell(rowIdx, rowCols[colPos - 1]);
        }
        return;
      }

      if (dir === 'next') {
        if (colPos < rowCols.length - 1) {
          focusGridCell(rowIdx, rowCols[colPos + 1]);
        } else if (rowIdx < items.length - 1) {
          const nextCols = getRowEditableCols(items[rowIdx + 1]);
          if (nextCols.length > 0) focusGridCell(rowIdx + 1, nextCols[0]);
        }
        return;
      }

      if (dir === 'prev') {
        if (colPos > 0) {
          focusGridCell(rowIdx, rowCols[colPos - 1]);
        } else if (rowIdx > 0) {
          const prevCols = getRowEditableCols(items[rowIdx - 1]);
          if (prevCols.length > 0) focusGridCell(rowIdx - 1, prevCols[prevCols.length - 1]);
        }
        return;
      }

      if (dir === 'down' || dir === 'up') {
        const targetRowIdx = dir === 'down' ? rowIdx + 1 : rowIdx - 1;
        if (targetRowIdx < 0 || targetRowIdx >= items.length) return;

        const targetRow = items[targetRowIdx];
        const targetCols = getRowEditableCols(targetRow);
        if (targetCols.length === 0) return;

        // Match exact column if present; otherwise snap to nearest logical column (e.g. CB/F -> SW)
        if (targetCols.includes(colKey)) {
          focusGridCell(targetRowIdx, colKey);
        } else {
          const logicalIdx = dynamicEditableColOrder.indexOf(colKey);
          let bestCol = targetCols[0];
          let bestDist = Infinity;
          for (const candidate of targetCols) {
            const dist = Math.abs(dynamicEditableColOrder.indexOf(candidate) - logicalIdx);
            if (dist < bestDist) {
              bestDist = dist;
              bestCol = candidate;
            }
          }
          focusGridCell(targetRowIdx, bestCol);
        }
      }
    },
    [items, getRowEditableCols, focusGridCell, dynamicEditableColOrder]
  );

  const activeCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  // Sync globalMarginValue when Kalkulator Utama margin changes
  useEffect(() => {
    if (typeof activeMarginPercent === 'number' && !activeCustomer) {
      setGlobalMarginValue(activeMarginPercent);
      setCustomMarginInput(String(activeMarginPercent));
    }
  }, [activeMarginPercent, activeCustomer]);

  // Save to LocalStorage whenever items change
  const saveItems = useCallback(
    (newItems: BatchRowItem[]) => {
      setItems(newItems);
      onBatchItemsChange?.(newItems);
      try {
        localStorage.setItem(STORAGE_KEY_BATCH_ITEMS, JSON.stringify(newItems));
      } catch {
        // ignore
      }
    },
    [onBatchItemsChange]
  );

  // Compute live calculations for all rows using the EXACT same logic as Kalkulator Utama
  const calculatedRows = useMemo(() => {
    return items.map((item, index) => {
      const flute1 = item.flute === 'CB/F' ? (item.flute1Layer || 'M125') : undefined;
      const flute2 = item.flute === 'CB/F' ? (item.flute2Layer || 'M125') : undefined;

      const customerResolution =
        discountMode === 'global' && activeCustomer
          ? resolveCustomerEffectiveMargin(activeCustomer, {
              topLayer: item.topLayer,
              flute1Layer: flute1,
              midLayer: item.midLayer,
              flute2Layer: flute2,
              botLayer: item.botLayer,
              flute: item.flute,
            })
          : null;

      const effectiveMargin =
        discountMode === 'custom'
          ? Number.isFinite(item.marginPercent)
            ? item.marginPercent
            : 0
          : customerResolution
          ? customerResolution.effectiveMarginPercent
          : typeof activeMarginPercent === 'number'
          ? activeMarginPercent
          : item.marginPercent || 0;

      const pricingInput: PricingInput = {
        flute: item.flute,
        topLayer: item.topLayer,
        flute1Layer: flute1,
        midLayer: item.midLayer,
        flute2Layer: flute2,
        botLayer: item.botLayer,
        sheetLengthMm: item.sheetLengthMm,
        sheetWidthMm: item.sheetWidthMm,
        marginPercent: effectiveMargin,
        customerSpecial275EfOverrideActive: Boolean(
          customerResolution?.customerSpecial275EfOverrideActive
        ),
        quantityPcs: item.quantityPcs,
      };

      const result = calculateCartonPricing(pricingInput);

      return {
        rowNumber: index + 1,
        item: {
          ...item,
          marginPercent: effectiveMargin,
        },
        pricingInput,
        result,
        customerResolution,
      };
    });
  }, [items, activeCustomer, activeMarginPercent, discountMode]);

  // Aggregate stats (for order estimation Grand Total SUM, WhatsApp & Excel)
  const aggregateStats = useMemo(() => {
    const totalItems = calculatedRows.length;
    let totalPcs = 0;
    let totalTonaseKg = 0;
    let totalOrderRp = 0;
    let sumHargaPcs = 0;
    let countHargaPcs = 0;
    let sumRpPerKg = 0;
    let countRpPerKg = 0;

    calculatedRows.forEach(({ item, result }) => {
      if (!result.success) return;
      const qty = item.quantityPcs && item.quantityPcs > 0 ? item.quantityPcs : 0;
      if (qty > 0) {
        totalPcs += qty;
        if (result.weightResult?.tonaseKg && result.weightResult.tonaseKg > 0) {
          totalTonaseKg += result.weightResult.tonaseKg;
        }
        if (result.totalOrderRp && result.totalOrderRp > 0) {
          totalOrderRp += result.totalOrderRp;
        }
      }
      if (result.hargaPerSheetRp !== undefined) {
        sumHargaPcs += result.hargaPerSheetRp;
        countHargaPcs++;
      }
      if (result.weightResult?.rpPerKg) {
        sumRpPerKg += result.weightResult.rpPerKg;
        countRpPerKg++;
      }
    });

    return {
      totalItems,
      totalPcs,
      totalTonaseKg,
      totalOrderRp,
      avgHargaPcs: countHargaPcs > 0 ? Math.round(sumHargaPcs / countHargaPcs) : 0,
      avgRpPerKg: countRpPerKg > 0 ? Math.round(sumRpPerKg / countRpPerKg) : 0,
    };
  }, [calculatedRows]);

  const invalidRows = useMemo(
    () => calculatedRows.filter(({ result }) => !result.success),
    [calculatedRows]
  );

  // Handler: Add new row & focus its first editable cell immediately
  const handleAddRow = () => {
    const newItem: BatchRowItem = {
      id: `batch-${Date.now()}`,
      name: `Item ${items.length + 1}`,
      flute: 'B/F',
      topLayer: 'K125',
      midLayer: 'M125',
      botLayer: 'M125',
      sheetLengthMm: 0,
      sheetWidthMm: 0,
      marginPercent: discountMode === 'custom' ? 0 : globalMarginValue,
    };
    const nextRowIndex = items.length;
    saveItems([...items, newItem]);
    requestAnimationFrame(() => {
      const nextCols = getRowEditableCols(newItem);
      if (nextCols.length > 0) {
        focusGridCell(nextRowIndex, nextCols[0]);
      }
    });
  };

  // Handler: Apply margin/discount (global synced in Keseluruhan mode, or bulk-fill all rows in Custom mode)
  const handleApplyGlobalMargin = (margin: number) => {
    if (discountMode === 'global') {
      onSelectCustomer?.(null);
      onChangeMarginPercent?.(margin);
    }
    setGlobalMarginValue(margin);
    setCustomMarginInput(margin.toString());
    const updated = items.map((item) => ({
      ...item,
      marginPercent: margin,
    }));
    saveItems(updated);
    setMarginAppliedFeedback(true);
    setTimeout(() => setMarginAppliedFeedback(false), 2500);
  };

  // Handler: Duplicate row
  const handleDuplicateRow = (id: string) => {
    const target = items.find((i) => i.id === id);
    if (!target) return;
    const duplicated: BatchRowItem = {
      ...target,
      id: `batch-${Date.now()}`,
      name: `${target.name} (Copy)`,
    };
    const index = items.findIndex((i) => i.id === id);
    const newItems = [...items];
    newItems.splice(index + 1, 0, duplicated);
    saveItems(newItems);
  };

  // Handler: Delete row
  const handleDeleteRow = (id: string) => {
    if (items.length <= 1) return;
    saveItems(items.filter((i) => i.id !== id));
  };

  // Handler: Update row field
  const handleUpdateField = <K extends keyof BatchRowItem>(
    id: string,
    field: K,
    value: BatchRowItem[K]
  ) => {
    saveItems(
      items.map((i) => {
        if (i.id !== id) return i;
        const updated = { ...i, [field]: value };
        // If switching from CB/F to SW, retain or reset flute layers
        if (field === 'flute' && value !== 'CB/F') {
          updated.flute1Layer = undefined;
          updated.flute2Layer = undefined;
        } else if (field === 'flute' && value === 'CB/F') {
          if (!updated.flute1Layer) updated.flute1Layer = 'M125';
          if (!updated.flute2Layer) updated.flute2Layer = 'M125';
        }
        return updated;
      })
    );
  };

  // Handler: Reset to default sample
  const handleResetSample = () => {
    if (confirm('Kembalikan data ke contoh spek pabrik default? Data saat ini akan diganti.')) {
      saveItems(DEFAULT_SAMPLE_ITEMS);
    }
  };

  // Helper: Get color class for modifier percentage
  const getModifierColorClass = (modPercent: number) => {
    if (modPercent < 0) return 'text-red-700 dark:text-red-400 font-bold';
    if (modPercent > 0) return 'text-emerald-700 dark:text-emerald-400 font-bold';
    return 'text-[#1C1B1A] dark:text-[#F2EFE9] font-bold';
  };

  // Handler: Copy summary for WhatsApp
  const handleCopyWhatsAppSummary = () => {
    const lines = [
      `*REKAPITULASI BATCH HARGA KARTON SHEET (MYPAK)*`,
      `Tanggal: ${new Date().toLocaleDateString('id-ID', { dateStyle: 'long' })}`,
      `Total: ${calculatedRows.length} Item`,
      `----------------------------------------`,
    ];

    calculatedRows.forEach(({ rowNumber, item, result }) => {
      const substance =
        item.flute === 'CB/F'
          ? `${item.topLayer}/${item.flute1Layer || 'M125'}/${item.midLayer}/${item.flute2Layer || 'M125'}/${item.botLayer}`
          : `${item.topLayer}/${item.midLayer}/${item.botLayer}`;

      if (!result.success) {
        lines.push(
          `${rowNumber}. *${item.name}* (${item.flute})`,
          `   • Spek     : ${substance}`,
          `   • Status   : ⚠️ ${result.errorMessage || 'Pricelist tidak ditemukan'}`,
          `----------------------------------------`
        );
        return;
      }

      const modSign = result.totalAdditiveModifierPercent > 0 ? '+' : '';
      const modText = `${modSign}${result.totalAdditiveModifierPercent}%`;

      lines.push(
        `${rowNumber}. *${item.name}* (${item.flute})`,
        `   • Spek     : ${substance}`,
        `   • Dimensi  : ${
          item.sheetLengthMm > 0 && item.sheetWidthMm > 0
            ? `${item.sheetLengthMm} × ${item.sheetWidthMm} mm (${result.areaPerSheetM2 ? result.areaPerSheetM2.toFixed(5) : 0} M²)`
            : '-'
        }`,
        `   • Lightweight : ${modText} (Base: ${formatRupiah(result.basePrice)})`,
        `   • Harga/M² : ${formatRupiah(result.hargaBersihPerM2)}`,
        `   • *Harga/Pcs: ${result.hargaPerSheetRp !== undefined ? formatRupiah(result.hargaPerSheetRp) : '-'}*`,
        result.weightResult
          ? `   • Berat    : ${formatWeightKg(result.weightResult.beratPerPcsKg)} kg | Rp ${result.weightResult.rpPerKg.toLocaleString('id-ID')}/kg`
          : '',
        result.moqResult?.roundedMoq
          ? `   • MOQ      : ${result.moqResult.roundedMoq.toLocaleString('id-ID')}`
          : '',
        `----------------------------------------`
      );
    });

    lines.push(
      `*RINGKASAN ESTIMASI:*`,
      aggregateStats.totalPcs > 0
        ? `• Total Qty Order     : ${aggregateStats.totalPcs.toLocaleString('id-ID')} pcs`
        : '',
      aggregateStats.totalTonaseKg > 0
        ? `• Total Berat Order   : ${formatTon(aggregateStats.totalTonaseKg)}`
        : '',
      aggregateStats.totalOrderRp > 0
        ? `• *Total Harga (exc PPN): ${formatRupiah(aggregateStats.totalOrderRp)}*`
        : '',
      `\n*Dihitung otomatis via MYPAK Pricing Engine*`
    );

    const fullText = lines.filter(Boolean).join('\n');
    navigator.clipboard.writeText(fullText).then(() => {
      setCopiedSummary(true);
      setTimeout(() => setCopiedSummary(false), 2500);
    });
  };

  // Handler: Export to Excel (.xlsx)
  const handleExportExcel = () => {
    const dataForExcel = calculatedRows.map(({ rowNumber, item, result }) => {
      const substance =
        item.flute === 'CB/F'
          ? `${item.topLayer}/${item.flute1Layer || 'M125'}/${item.midLayer}/${item.flute2Layer || 'M125'}/${item.botLayer}`
          : `${item.topLayer}/${item.midLayer}/${item.botLayer}`;

      return {
        No: rowNumber,
        'Nama Item': item.name,
        Flute: item.flute,
        'Susunan Layer (Substance)': substance,
        'Panjang (mm)': item.sheetLengthMm,
        'Lebar (mm)': item.sheetWidthMm,
        'Luas (M²)': result.areaPerSheetM2 ? Number(result.areaPerSheetM2.toFixed(5)) : 0,
        'Lightweight (%)': result.success
          ? `${result.totalAdditiveModifierPercent > 0 ? '+' : ''}${result.totalAdditiveModifierPercent}%`
          : 'Pricelist tidak ditemukan',
        'Base Rp/M²': result.success ? result.basePrice : 0,
        'Harga Bersih M²': result.success ? result.hargaBersihPerM2 : 0,
        'Harga/Pcs (Rp)': result.success ? result.hargaPerSheetRp || 0 : 0,
        'Berat/Pcs (kg)': result.weightResult?.beratPerPcsKg || 0,
        'Rp/Kg': result.weightResult?.rpPerKg || 0,
        'MOQ (pcs)': result.moqResult?.roundedMoq || 0,
        'QTY (pcs)': item.quantityPcs || 0,
        'Total Berat (kg)': item.quantityPcs && item.quantityPcs > 0 ? result.weightResult?.tonaseKg || 0 : 0,
        'Total Harga exc PPN (Rp)': item.quantityPcs && item.quantityPcs > 0 ? result.totalOrderRp || 0 : 0,
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(dataForExcel);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Batch Karton MYPAK');
    XLSX.writeFile(
      workbook,
      `MYPAK_Batch_Pricing_${new Date().toISOString().slice(0, 10)}.xlsx`
    );
  };

  return (
    <div className="space-y-4">
      {/* ========================================================= */}
      {/* 1. Header Toolbar & Excel Spreadsheet Identity           */}
      {/* ========================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-black/8 dark:border-white/10">
        <div>
          <h2 className="text-sm sm:text-base font-display font-bold tracking-tight text-[#1C1B1A] dark:text-[#F2EFE9]">
            Multi-Spec Calculator
          </h2>
        </div>

        {/* Toolbar Action Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 self-start sm:self-auto">
          {/* Copy for WhatsApp */}
          <button
            type="button"
            onClick={handleCopyWhatsAppSummary}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1C1B1A]/6 dark:bg-white/8 hover:bg-[#1C1B1A]/10 dark:hover:bg-white/12 text-[#1C1B1A] dark:text-[#F2EFE9] text-xs font-medium border border-black/8 dark:border-white/10 transition-colors cursor-pointer"
            title="Salin rekap rapih untuk WhatsApp"
          >
            {copiedSummary ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-neutral-500" />
                <span>Salin (WA)</span>
              </>
            )}
          </button>

          {/* Export Excel */}
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#1C1B1A]/6 dark:bg-white/8 hover:bg-[#1C1B1A]/10 dark:hover:bg-white/12 text-[#1C1B1A] dark:text-[#F2EFE9] text-xs font-medium border border-black/8 dark:border-white/10 transition-colors cursor-pointer"
            title="Download file Excel .xlsx"
          >
            <Download className="w-3.5 h-3.5 text-neutral-500" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          {/* Sample Preset Reset */}
          <button
            type="button"
            onClick={handleResetSample}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-neutral-500 hover:text-[#1C1B1A] dark:hover:text-white text-xs transition-colors cursor-pointer"
            title="Reset ke contoh data pabrik"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline text-[11px]">Contoh</span>
          </button>

          {/* Custom Column Visibility, Order Filter & Estimasi Order Mode */}
          <div className="relative" ref={columnMenuRef}>
            <button
              type="button"
              onClick={() => setColumnMenuOpen((prev) => !prev)}
              aria-expanded={columnMenuOpen}
              aria-haspopup="menu"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors cursor-pointer whitespace-nowrap ${
                columnMenuOpen ||
                orderEstimationMode ||
                visibleColCount < totalActiveColCount ||
                isCustomColumnOrder
                  ? 'bg-[#C65D3B]/10 border-[#C65D3B]/35 text-[#C65D3B]'
                  : 'bg-[#1C1B1A]/6 dark:bg-white/8 hover:bg-[#1C1B1A]/10 dark:hover:bg-white/12 text-[#1C1B1A] dark:text-[#F2EFE9] border-black/8 dark:border-white/10'
              }`}
              title="Atur mode estimasi order, tampilkan/sembunyikan, dan urutan kolom"
            >
              <Columns3 className="w-3.5 h-3.5" />
              <span>
                Kolom
                {visibleColCount < totalActiveColCount
                  ? ` (${visibleColCount}/${totalActiveColCount})`
                  : ''}
              </span>
            </button>

            {columnMenuOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full mt-1.5 w-64 rounded-lg bg-[#FFFFFF] dark:bg-[#1E1C1A] border border-black/12 dark:border-white/15 shadow-lg py-1.5 z-50"
              >
                <div className="px-3 py-1.5 flex items-center justify-between border-b border-black/6 dark:border-white/8">
                  <span className="text-[11px] font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
                    Filter &amp; Urutan Kolom
                  </span>
                  {(visibleColCount < totalActiveColCount || isCustomColumnOrder) && (
                    <button
                      type="button"
                      onClick={resetColumnsToDefault}
                      className="text-[11px] font-medium text-[#C65D3B] hover:underline cursor-pointer"
                    >
                      Reset Default
                    </button>
                  )}
                </div>

                {/* Mode Estimasi Order Toggle (Default OFF: QTY, Total Berat, Total Harga + Grand Total SUM) */}
                <div className="px-2.5 py-2 border-b border-black/6 dark:border-white/8">
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={orderEstimationMode}
                    onClick={toggleOrderEstimationMode}
                    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#1C1B1A] dark:text-[#F2EFE9] leading-tight">
                        Estimasi Total Order
                      </div>
                      <div className="text-[10px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        QTY · Total Berat · Total Harga
                      </div>
                    </div>
                    <span
                      className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                        orderEstimationMode
                          ? 'bg-[#C65D3B]'
                          : 'bg-black/15 dark:bg-white/20'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full bg-white shadow-xs transition-transform ${
                          orderEstimationMode ? 'translate-x-3.5' : 'translate-x-0.5'
                        }`}
                      />
                    </span>
                  </button>
                </div>

                <div className="hidden md:block py-1 max-h-80 overflow-y-auto custom-scrollbar">
                  {activeColumnOrder.map((colKey, idx) => {
                    const checked = visibleColumns[colKey];
                    const isLastRemaining = checked && visibleColCount <= 1;
                    return (
                      <div
                        key={colKey}
                        draggable
                        onDragStart={(e) => {
                          setDraggedCol(colKey);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', colKey);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (!draggedCol || draggedCol === colKey) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos = e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
                          setDropTarget({ key: colKey, position: pos });
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedCol && draggedCol !== colKey && dropTarget) {
                            reorderColumns(draggedCol, colKey, dropTarget.position);
                          }
                          setDraggedCol(null);
                          setDropTarget(null);
                        }}
                        onDragEnd={() => {
                          setDraggedCol(null);
                          setDropTarget(null);
                        }}
                        className={`px-2.5 py-1.5 text-xs flex items-center justify-between gap-1.5 hover:bg-black/4 dark:hover:bg-white/6 transition-colors ${
                          draggedCol === colKey ? 'opacity-45' : ''
                        } ${
                          dropTarget?.key === colKey && dropTarget.position === 'before'
                            ? 'border-t-2 border-t-[#C65D3B]'
                            : dropTarget?.key === colKey && dropTarget.position === 'after'
                            ? 'border-b-2 border-b-[#C65D3B]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <GripVertical className="w-3.5 h-3.5 text-neutral-400 shrink-0 cursor-grab active:cursor-grabbing" />
                          <button
                            type="button"
                            role="menuitemcheckbox"
                            aria-checked={checked}
                            disabled={isLastRemaining}
                            onClick={() => toggleColumnVisibility(colKey)}
                            className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <span
                              className={`w-4 h-4 rounded-xs border flex items-center justify-center shrink-0 transition-colors ${
                                checked
                                  ? 'bg-[#C65D3B] border-[#C65D3B] text-white'
                                  : 'border-black/20 dark:border-white/25 bg-transparent'
                              }`}
                            >
                              {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                            </span>
                            <span
                              className={`truncate ${
                                checked
                                  ? 'text-[#1C1B1A] dark:text-[#F2EFE9] font-medium'
                                  : 'text-neutral-400 dark:text-neutral-500'
                              }`}
                            >
                              {BATCH_COLUMN_LABEL_MAP[colKey]}
                            </span>
                          </button>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveColumnByStep(colKey, -1)}
                            title="Geser ke kiri"
                            aria-label={`Geser kolom ${BATCH_COLUMN_LABEL_MAP[colKey]} ke kiri`}
                            className="p-0.5 rounded-xs text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-white hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeColumnOrder.length - 1}
                            onClick={() => moveColumnByStep(colKey, 1)}
                            title="Geser ke kanan"
                            aria-label={`Geser kolom ${BATCH_COLUMN_LABEL_MAP[colKey]} ke kanan`}
                            className="p-0.5 rounded-xs text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-white hover:bg-black/6 dark:hover:bg-white/10 disabled:opacity-25 disabled:cursor-not-allowed cursor-pointer"
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 2. Acuan Diskon (Mode Keseluruhan / Custom Per Baris)     */}
      {/* ========================================================= */}
      <div className="p-2.5 sm:p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-semibold text-[#1C1B1A] dark:text-[#F2EFE9]">
              Acuan Diskon
            </span>

            {/* 2-Mode Switcher: Keseluruhan (default) vs Custom per baris */}
            <div
              role="radiogroup"
              aria-label="Mode hitungan diskon"
              className="inline-flex items-center bg-black/5 dark:bg-white/8 p-0.5 rounded-md border border-black/6 dark:border-white/10 text-[11px] font-medium"
            >
              <button
                type="button"
                role="radio"
                aria-checked={discountMode === 'global'}
                onClick={() => setDiscountMode('global')}
                className={`px-2.5 py-0.5 rounded-xs transition-colors cursor-pointer ${
                  discountMode === 'global'
                    ? 'bg-[#FFFFFF] dark:bg-[#2A2623] text-[#C65D3B] font-semibold shadow-2xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-white'
                }`}
              >
                Keseluruhan
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={discountMode === 'custom'}
                onClick={() => setDiscountMode('custom')}
                className={`px-2.5 py-0.5 rounded-xs transition-colors cursor-pointer ${
                  discountMode === 'custom'
                    ? 'bg-[#FFFFFF] dark:bg-[#2A2623] text-[#C65D3B] font-semibold shadow-2xs'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-white'
                }`}
              >
                Custom
              </button>
            </div>

            {discountMode === 'global' && activeCustomer && (
              <span className="px-2 py-0.5 rounded-xs bg-[#C65D3B]/12 text-[#C65D3B] font-mono text-[10.5px] font-bold">
                {activeCustomer.name} (SW: {activeCustomer.swMarginPercent > 0 ? `+${activeCustomer.swMarginPercent}%` : `${activeCustomer.swMarginPercent}%`} · 275/EF: {activeCustomer.dwMarginPercent > 0 ? `+${activeCustomer.dwMarginPercent}%` : `${activeCustomer.dwMarginPercent}%`})
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {discountMode === 'custom' && (
              <span className="text-[11px] text-neutral-500 dark:text-neutral-400 hidden lg:inline">
                Isi cepat semua:
              </span>
            )}

            {/* Quick Chips (Ringkas: -5%, -2.5%, 0%, +5%, +7.5%) */}
            <div className="flex flex-wrap items-center gap-1 bg-black/4 dark:bg-white/6 p-0.5 rounded-md border border-black/6 dark:border-white/8 text-[11px] font-mono">
              {[-5, -2.5, 0, 5, 7.5].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => handleApplyGlobalMargin(pct)}
                  className={`px-2 py-0.5 rounded-xs transition-colors cursor-pointer ${
                    discountMode === 'global' && !activeCustomer && globalMarginValue === pct
                      ? 'bg-[#C65D3B] text-white font-bold shadow-2xs'
                      : 'text-neutral-600 dark:text-neutral-400 hover:text-[#1C1B1A] dark:hover:text-white'
                  }`}
                >
                  {pct > 0 ? `+${pct}%` : `${pct}%`}
                </button>
              ))}
            </div>

            {/* Custom Input + Button + Customer Picker (Customer Picker shown in Keseluruhan mode) */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex items-center">
                <input
                  type="number"
                  step="0.1"
                  value={customMarginInput}
                  onChange={(e) => setCustomMarginInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const val = parseFloat(customMarginInput.replace(',', '.'));
                      handleApplyGlobalMargin(Number.isFinite(val) ? val : 0);
                    }
                  }}
                  placeholder="0"
                  aria-label="Input persentase diskon"
                  className="w-16 px-2 py-1 text-center text-xs font-mono font-bold rounded-md bg-black/4 dark:bg-white/6 border border-black/10 dark:border-white/12 text-[#1C1B1A] dark:text-[#F2EFE9] focus:border-[#C65D3B] outline-hidden"
                />
                <span className="absolute right-1.5 text-xs font-mono text-neutral-400 pointer-events-none">
                  %
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  const val = parseFloat(customMarginInput.replace(',', '.'));
                  handleApplyGlobalMargin(Number.isFinite(val) ? val : 0);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#C65D3B] hover:bg-[#b04f30] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <span>Terapkan</span>
              </button>

              {discountMode === 'global' &&
                onSelectCustomer &&
                onAddCustomer &&
                onUpdateCustomer &&
                onDeleteCustomer &&
                onBulkImportCustomers && (
                  <CustomerDiscountPicker
                    customers={customers}
                    selectedCustomerId={selectedCustomerId}
                    onSelectCustomer={(cust) => {
                      onSelectCustomer(cust);
                      setMarginAppliedFeedback(true);
                      setTimeout(() => setMarginAppliedFeedback(false), 2500);
                    }}
                    onAddCustomer={onAddCustomer}
                    onUpdateCustomer={onUpdateCustomer}
                    onDeleteCustomer={onDeleteCustomer}
                    onBulkImportCustomers={onBulkImportCustomers}
                  />
                )}
            </div>
          </div>
        </div>
        {marginAppliedFeedback && (
          <div className="mt-2 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
            <Check className="w-3.5 h-3.5" />
            <span>
              {discountMode === 'global' && activeCustomer
                ? `Acuan Customer ${activeCustomer.name} (Proteksi Anti-Double-Count 275/EF) diterapkan ke seluruh ${items.length} item!`
                : `Diskon ${globalMarginValue > 0 ? `+${globalMarginValue}%` : `${globalMarginValue}%`} diterapkan ke seluruh ${items.length} item!`}
            </span>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* 3. ULTRA-WIDE EXCEL-STYLE DESKTOP SPREADSHEET TABLE       */}
      {/* Full arrow navigation + drag-and-drop column reordering   */}
      {/* ========================================================= */}
      {/* Alert Banner when any row has invalid / missing pricelist (e.g. Substance 90 outside pricelist) */}
      {invalidRows.length > 0 && (
        <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-600/30 text-rose-800 dark:text-rose-200 space-y-1.5">
          <div className="flex items-center gap-2 font-display font-bold text-xs text-rose-700 dark:text-rose-400">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Pricelist Tidak Ditemukan ({invalidRows.length} baris)</span>
          </div>
          <div className="space-y-0.5 text-[11px] leading-snug">
            {invalidRows.map(({ rowNumber, result }) => (
              <div key={`inv-${rowNumber}`}>
                <span className="font-mono font-semibold">Baris #{rowNumber}</span> —{' '}
                <span>{result.errorMessage || 'Pricelist tidak ditemukan'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="hidden md:block">
        <div className="rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 shadow-2xs overflow-hidden">
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F4F2EE] dark:bg-[#201D1A] border-b border-black/8 dark:border-white/10 text-[10.5px] font-mono text-neutral-600 dark:text-neutral-300">
                  <th className="py-2.5 px-2 text-center w-9 border-r border-black/6 dark:border-white/6 select-none">
                    #
                  </th>
                  {orderedVisibleColumns.map((colKey, colIdx) => {
                    const isLastCol = colIdx === orderedVisibleColumns.length - 1;
                    const isDragging = draggedCol === colKey;
                    const dropLeft =
                      dropTarget?.key === colKey && dropTarget.position === 'before';
                    const dropRight =
                      dropTarget?.key === colKey && dropTarget.position === 'after';

                    const colHeaderConfig: Record<
                      BatchColumnKey,
                      { label: string; className: string; justify: string }
                    > = {
                      flute: {
                        label: 'Flute',
                        className: 'min-w-[76px] w-[78px] px-1.5 text-center',
                        justify: 'justify-center',
                      },
                      layers: {
                        label: 'Susunan Layer (Substance)',
                        className: 'min-w-[330px] w-[340px] px-2 text-left',
                        justify: 'justify-start',
                      },
                      dimensions: {
                        label: 'Dimensi (mm)',
                        className: 'min-w-[134px] px-2 text-center',
                        justify: 'justify-center',
                      },
                      disc: {
                        label: 'Disc',
                        className: 'min-w-[74px] w-[78px] px-1.5 text-center',
                        justify: 'justify-center',
                      },
                      moq: {
                        label: 'MOQ',
                        className: 'min-w-[64px] px-2 text-center',
                        justify: 'justify-center',
                      },
                      hargaPcs: {
                        label: 'HARGA / PCS',
                        className:
                          'min-w-[116px] px-2.5 text-right bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 font-bold text-[#C65D3B]',
                        justify: 'justify-end',
                      },
                      qty: {
                        label: 'QTY',
                        className: 'min-w-[78px] w-[84px] px-1.5 text-center',
                        justify: 'justify-center',
                      },
                      totalBerat: {
                        label: 'Total Berat',
                        className: 'min-w-[96px] px-2 text-right',
                        justify: 'justify-end',
                      },
                      totalHarga: {
                        label: 'Total Harga',
                        className: 'min-w-[118px] px-2.5 text-right font-bold text-[#1C1B1A] dark:text-[#F2EFE9]',
                        justify: 'justify-end',
                      },
                      modifier: {
                        label: 'Lightweight %',
                        className: 'min-w-[78px] px-2 text-center',
                        justify: 'justify-center',
                      },
                      hargaM2: {
                        label: 'Harga / M²',
                        className: 'min-w-[92px] px-2 text-right',
                        justify: 'justify-end',
                      },
                      beratPcs: {
                        label: 'Berat / Pcs',
                        className: 'min-w-[88px] px-2 text-right',
                        justify: 'justify-end',
                      },
                      rpPerKg: {
                        label: 'Rp / Kg',
                        className: 'min-w-[88px] px-2 text-right',
                        justify: 'justify-end',
                      },
                      actions: {
                        label: 'Aksi',
                        className: 'w-[84px] px-2 text-center',
                        justify: 'justify-center',
                      },
                    };

                    const cfg = colHeaderConfig[colKey];

                    return (
                      <th
                        key={colKey}
                        draggable
                        onDragStart={(e) => {
                          setDraggedCol(colKey);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', colKey);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (!draggedCol || draggedCol === colKey) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pos =
                            e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                          if (
                            dropTarget?.key !== colKey ||
                            dropTarget?.position !== pos
                          ) {
                            setDropTarget({ key: colKey, position: pos });
                          }
                        }}
                        onDragLeave={(e) => {
                          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                            setDropTarget((prev) =>
                              prev?.key === colKey ? null : prev
                            );
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (draggedCol && draggedCol !== colKey) {
                            const rect = e.currentTarget.getBoundingClientRect();
                            const pos =
                              e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
                            reorderColumns(draggedCol, colKey, pos);
                          }
                          setDraggedCol(null);
                          setDropTarget(null);
                        }}
                        onDragEnd={() => {
                          setDraggedCol(null);
                          setDropTarget(null);
                        }}
                        title="Tarik header kolom ke kiri/kanan untuk mengubah posisi kolom"
                        className={`py-2.5 select-none cursor-grab active:cursor-grabbing group/th transition-opacity ${
                          !isLastCol ? 'border-r border-black/6 dark:border-white/6' : ''
                        } ${cfg.className} ${isDragging ? 'opacity-40' : ''} ${
                          dropLeft ? 'shadow-[inset_3px_0_0_0_#C65D3B]' : ''
                        } ${dropRight ? 'shadow-[inset_-3px_0_0_0_#C65D3B]' : ''}`}
                      >
                        <div className={`inline-flex items-center gap-1 ${cfg.justify}`}>
                          <GripVertical className="w-3 h-3 shrink-0 opacity-0 group-hover/th:opacity-55 transition-opacity" />
                          <span>{cfg.label}</span>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-black/6 dark:divide-white/6 font-mono text-[11.5px] tabular-nums">
                {calculatedRows.map(({ rowNumber, item, pricingInput, result }, rowIdx) => {
                  const isDw = item.flute === 'CB/F';
                  const modColorClass = getModifierColorClass(result.totalAdditiveModifierPercent);
                  const modSign = result.totalAdditiveModifierPercent > 0 ? '+' : '';

                  return (
                    <tr
                      key={item.id}
                      className={`transition-colors group ${
                        !result.success
                          ? 'bg-rose-500/6 hover:bg-rose-500/10'
                          : 'hover:bg-[#F8F7F5] dark:hover:bg-[#1A1816]'
                      }`}
                    >
                      {/* Row No (Hover morphs smoothly into animated delete trash button) */}
                      <td className="py-1 px-1 text-center text-neutral-400 border-r border-black/6 dark:border-white/6 font-bold text-[10px] w-[36px]">
                        {items.length > 1 ? (
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(item.id)}
                            aria-label={`Hapus baris ${rowNumber}`}
                            title={`Hapus baris ${rowNumber}`}
                            className="row-delete-trigger group/num relative inline-flex items-center justify-center w-7 h-7 rounded-sm focus-visible:outline-hidden active:scale-90 transition-transform duration-150 cursor-pointer"
                          >
                            <span className="transition-all duration-200 ease-out group-hover/num:opacity-0 group-hover/num:scale-50 group-focus-visible/num:opacity-0 group-focus-visible/num:scale-50 select-none">
                              {rowNumber}
                            </span>
                            <Trash2 className="row-delete-icon absolute w-[17px] h-[17px] text-rose-600 dark:text-rose-400 opacity-0 scale-50 pointer-events-none transition-opacity duration-150" />
                          </button>
                        ) : (
                          <span className="inline-flex items-center justify-center w-7 h-7 select-none">
                            {rowNumber}
                          </span>
                        )}
                      </td>

                      {orderedVisibleColumns.map((colKey, colIdx) => {
                        const borderClass =
                          colIdx < orderedVisibleColumns.length - 1
                            ? 'border-r border-black/6 dark:border-white/6'
                            : '';

                        switch (colKey) {
                          case 'flute':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-1.5 ${borderClass} text-center w-[78px]`}
                              >
                                <ExcelSelectCell
                                  value={item.flute}
                                  options={FLUTE_OPTIONS}
                                  onChange={(val) =>
                                    handleUpdateField(item.id, 'flute', val as FluteType)
                                  }
                                  onNavigate={(dir) => handleNavigateGrid(rowIdx, 'flute', dir)}
                                  registerRef={registerCellRef(rowIdx, 'flute')}
                                  ariaLabel="Pilih tipe flute karton"
                                  title="Flute · ← → ↑ ↓ pindah sel · Ketik B/C/E/CB atau Enter untuk pilih"
                                  className="w-full"
                                />
                              </td>
                            );

                          case 'layers':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 ${borderClass} w-[340px]`}
                              >
                                <div className="flex items-center gap-1 justify-start">
                                  <ExcelSelectCell
                                    value={item.topLayer}
                                    options={OUTER_LAYER_OPTIONS}
                                    onChange={(val) =>
                                      handleUpdateField(
                                        item.id,
                                        'topLayer',
                                        val as OuterLayerMaterial
                                      )
                                    }
                                    onNavigate={(dir) =>
                                      handleNavigateGrid(rowIdx, 'topLayer', dir)
                                    }
                                    registerRef={registerCellRef(rowIdx, 'topLayer')}
                                    ariaLabel="Pilih material Top Liner"
                                    title="Top Layer · Ketik langsung (mis. K150) atau Enter untuk pilih"
                                    className={isDw ? 'w-[60px]' : 'w-[104px]'}
                                  />

                                  {isDw && (
                                    <ExcelSelectCell
                                      value={item.flute1Layer || 'M125'}
                                      options={MID_LAYER_OPTIONS}
                                      onChange={(val) =>
                                        handleUpdateField(
                                          item.id,
                                          'flute1Layer',
                                          val as MidLayerMaterial
                                        )
                                      }
                                      onNavigate={(dir) =>
                                        handleNavigateGrid(rowIdx, 'flute1Layer', dir)
                                      }
                                      registerRef={registerCellRef(rowIdx, 'flute1Layer')}
                                      ariaLabel="Pilih material Flute 1"
                                      title="Flute 1 Layer · Ketik langsung (mis. M125) atau Enter untuk pilih"
                                      accent={true}
                                      className="w-[60px]"
                                    />
                                  )}

                                  <ExcelSelectCell
                                    value={item.midLayer}
                                    options={MID_LAYER_OPTIONS}
                                    onChange={(val) =>
                                      handleUpdateField(
                                        item.id,
                                        'midLayer',
                                        val as MidLayerMaterial
                                      )
                                    }
                                    onNavigate={(dir) =>
                                      handleNavigateGrid(rowIdx, 'midLayer', dir)
                                    }
                                    registerRef={registerCellRef(rowIdx, 'midLayer')}
                                    ariaLabel="Pilih material Middle Layer"
                                    title="Middle Layer · Ketik langsung (mis. M150) atau Enter untuk pilih"
                                    className={isDw ? 'w-[60px]' : 'w-[104px]'}
                                  />

                                  {isDw && (
                                    <ExcelSelectCell
                                      value={item.flute2Layer || 'M125'}
                                      options={MID_LAYER_OPTIONS}
                                      onChange={(val) =>
                                        handleUpdateField(
                                          item.id,
                                          'flute2Layer',
                                          val as MidLayerMaterial
                                        )
                                      }
                                      onNavigate={(dir) =>
                                        handleNavigateGrid(rowIdx, 'flute2Layer', dir)
                                      }
                                      registerRef={registerCellRef(rowIdx, 'flute2Layer')}
                                      ariaLabel="Pilih material Flute 2"
                                      title="Flute 2 Layer · Ketik langsung (mis. M125) atau Enter untuk pilih"
                                      accent={true}
                                      className="w-[60px]"
                                    />
                                  )}

                                  <ExcelSelectCell
                                    value={item.botLayer}
                                    options={OUTER_LAYER_OPTIONS}
                                    onChange={(val) =>
                                      handleUpdateField(
                                        item.id,
                                        'botLayer',
                                        val as OuterLayerMaterial
                                      )
                                    }
                                    onNavigate={(dir) =>
                                      handleNavigateGrid(rowIdx, 'botLayer', dir)
                                    }
                                    registerRef={registerCellRef(rowIdx, 'botLayer')}
                                    ariaLabel="Pilih material Bottom Liner"
                                    title="Bottom Layer · Ketik langsung (mis. K200) atau Enter untuk pilih"
                                    className={isDw ? 'w-[60px]' : 'w-[104px]'}
                                  />
                                </div>
                              </td>
                            );

                          case 'dimensions':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-1.5 ${borderClass} text-center`}
                              >
                                <div className="flex items-center justify-center gap-1">
                                  <ExcelNumberCell
                                    value={item.sheetLengthMm}
                                    onChange={(num) =>
                                      handleUpdateField(item.id, 'sheetLengthMm', num)
                                    }
                                    onNavigate={(dir) =>
                                      handleNavigateGrid(rowIdx, 'sheetLengthMm', dir)
                                    }
                                    registerRef={registerCellRef(rowIdx, 'sheetLengthMm')}
                                    ariaLabel="Panjang sheet dalam milimeter"
                                    placeholder="P"
                                    className="w-[56px]"
                                  />
                                  <span className="text-neutral-400 text-[10px] select-none">
                                    ×
                                  </span>
                                  <ExcelNumberCell
                                    value={item.sheetWidthMm}
                                    onChange={(num) =>
                                      handleUpdateField(item.id, 'sheetWidthMm', num)
                                    }
                                    onNavigate={(dir) =>
                                      handleNavigateGrid(rowIdx, 'sheetWidthMm', dir)
                                    }
                                    registerRef={registerCellRef(rowIdx, 'sheetWidthMm')}
                                    ariaLabel="Lebar sheet dalam milimeter"
                                    placeholder="L"
                                    className="w-[56px]"
                                  />
                                </div>
                              </td>
                            );

                          case 'disc':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-1.5 ${borderClass} text-center`}
                              >
                                <ExcelNumberCell
                                  value={item.marginPercent}
                                  onChange={(num) =>
                                    handleUpdateField(item.id, 'marginPercent', num)
                                  }
                                  onNavigate={(dir) =>
                                    handleNavigateGrid(rowIdx, 'disc', dir)
                                  }
                                  registerRef={registerCellRef(rowIdx, 'disc')}
                                  ariaLabel="Diskon custom baris dalam persen"
                                  placeholder="0%"
                                  allowNegative={true}
                                  allowDecimal={true}
                                  showZero={true}
                                  formatReadyValue={(v) => (v > 0 ? `+${v}%` : `${v}%`)}
                                  valueColorClass={
                                    item.marginPercent < 0
                                      ? 'text-red-700 dark:text-red-400'
                                      : item.marginPercent > 0
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-[#1C1B1A] dark:text-[#F2EFE9]'
                                  }
                                  className="w-[62px]"
                                />
                              </td>
                            );

                          case 'moq':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-center ${borderClass} text-neutral-700 dark:text-neutral-300 font-semibold font-mono text-[11.5px]`}
                              >
                                {result.moqResult?.roundedMoq
                                  ? result.moqResult.roundedMoq.toLocaleString('id-ID')
                                  : '-'}
                              </td>
                            );

                          case 'hargaPcs':
                            return (
                              <td
                                key={colKey}
                                title={!result.success ? result.errorMessage : undefined}
                                className={`py-1.5 px-2.5 text-right ${borderClass} ${
                                  !result.success
                                    ? 'bg-rose-500/10 dark:bg-rose-500/15'
                                    : 'bg-[#C65D3B]/8 dark:bg-[#C65D3B]/15'
                                } whitespace-nowrap`}
                              >
                                {!result.success ? (
                                  <span className="inline-flex items-center gap-1 text-[10.5px] font-sans font-bold text-rose-700 dark:text-rose-400">
                                    <AlertTriangle className="w-3 h-3 shrink-0" />
                                    <span>Pricelist tidak ditemukan</span>
                                  </span>
                                ) : (
                                  <span className="text-xs sm:text-[13px] font-extrabold text-[#C65D3B] tracking-tight">
                                    {result.hargaPerSheetRp !== undefined
                                      ? formatRupiah(result.hargaPerSheetRp)
                                      : '-'}
                                  </span>
                                )}
                              </td>
                            );

                          case 'qty': {
                            const moqVal = result.moqResult?.roundedMoq || 0;
                            const isUnderMoq = Boolean(
                              item.quantityPcs &&
                                item.quantityPcs > 0 &&
                                moqVal > 0 &&
                                item.quantityPcs < moqVal
                            );
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-1.5 ${borderClass} text-center`}
                                title={
                                  isUnderMoq
                                    ? `Qty di bawah MOQ (min. ${moqVal.toLocaleString('id-ID')} pcs)`
                                    : undefined
                                }
                              >
                                <div className="inline-flex flex-col items-center">
                                  <ExcelNumberCell
                                    value={item.quantityPcs || 0}
                                    onChange={(num) =>
                                      handleUpdateField(
                                        item.id,
                                        'quantityPcs',
                                        num > 0 ? num : undefined
                                      )
                                    }
                                    onNavigate={(dir) => handleNavigateGrid(rowIdx, 'qty', dir)}
                                    registerRef={registerCellRef(rowIdx, 'qty')}
                                    ariaLabel="Jumlah order dalam pcs"
                                    placeholder="Qty"
                                    valueColorClass={
                                      isUnderMoq
                                        ? 'text-amber-700 dark:text-amber-400'
                                        : undefined
                                    }
                                    className={`w-[66px] ${
                                      isUnderMoq
                                        ? 'border-amber-500/70 bg-amber-500/10 dark:bg-amber-500/15'
                                        : ''
                                    }`}
                                  />
                                  {isUnderMoq && (
                                    <span className="mt-0.5 text-[9.5px] font-sans font-semibold text-amber-700 dark:text-amber-400 leading-none whitespace-nowrap">
                                      &lt; MOQ
                                    </span>
                                  )}
                                </div>
                              </td>
                            );
                          }

                          case 'totalBerat':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-right ${borderClass} text-neutral-700 dark:text-neutral-300 font-medium whitespace-nowrap`}
                              >
                                {item.quantityPcs &&
                                item.quantityPcs > 0 &&
                                result.weightResult &&
                                result.weightResult.tonaseKg > 0
                                  ? formatTon(result.weightResult.tonaseKg)
                                  : '-'}
                              </td>
                            );

                          case 'totalHarga':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2.5 text-right ${borderClass} font-bold text-[#1C1B1A] dark:text-[#F2EFE9] whitespace-nowrap`}
                              >
                                {item.quantityPcs &&
                                item.quantityPcs > 0 &&
                                result.totalOrderRp !== undefined &&
                                result.totalOrderRp > 0
                                  ? formatRupiah(result.totalOrderRp)
                                  : '-'}
                              </td>
                            );

                          case 'modifier':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-center ${borderClass} whitespace-nowrap`}
                              >
                                {!result.success ? (
                                  <span className="text-neutral-400">-</span>
                                ) : (
                                  <span
                                    className={`px-1 py-0.5 rounded-xs text-[11px] ${modColorClass}`}
                                  >
                                    {modSign}
                                    {result.totalAdditiveModifierPercent}%
                                  </span>
                                )}
                              </td>
                            );

                          case 'hargaM2':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-right ${borderClass} font-medium text-neutral-800 dark:text-neutral-200 whitespace-nowrap`}
                              >
                                {!result.success ? (
                                  <span className="text-rose-600 dark:text-rose-400 font-sans text-[10.5px] font-semibold">
                                    Tidak ditemukan
                                  </span>
                                ) : (
                                  formatRupiah(result.hargaBersihPerM2)
                                )}
                              </td>
                            );

                          case 'beratPcs':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-right ${borderClass} text-neutral-700 dark:text-neutral-300 whitespace-nowrap`}
                              >
                                {result.weightResult && result.weightResult.beratPerPcsKg > 0
                                  ? formatWeightKg(result.weightResult.beratPerPcsKg)
                                  : '-'}
                              </td>
                            );

                          case 'rpPerKg':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-2 text-right ${borderClass} font-semibold text-[#C65D3B] whitespace-nowrap`}
                              >
                                {result.weightResult && result.weightResult.rpPerKg > 0
                                  ? `Rp ${result.weightResult.rpPerKg.toLocaleString('id-ID')}`
                                  : '-'}
                              </td>
                            );

                          case 'actions':
                            return (
                              <td
                                key={colKey}
                                className={`py-1.5 px-1.5 ${borderClass} text-center`}
                              >
                                <div className="flex items-center justify-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenInSingleCalculator(
                                        pricingInput,
                                        item.name,
                                        discountMode === 'custom' ? null : selectedCustomerId
                                      )
                                    }
                                    className="p-1 rounded-xs text-neutral-500 hover:text-[#C65D3B] hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                                    title="Buka rincian lengkap di Kalkulator Utama"
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDuplicateRow(item.id)}
                                    className="p-1 rounded-xs text-neutral-500 hover:text-[#1C1B1A] dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/5 transition-colors cursor-pointer"
                                    title="Duplikat baris ini"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            );
                        }
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Automatic Simple Grand Total SUM directly beneath table rows (only when Estimasi Total Order mode is active) */}
          {orderEstimationMode && (
            <div className="border-t border-black/10 dark:border-white/10 bg-[#FAF9F6] dark:bg-[#1B1917] px-4 py-2.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs">
              <span className="font-semibold text-neutral-600 dark:text-neutral-300">
                Grand Total Order
              </span>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 font-mono tabular-nums">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-sans text-[11px] text-neutral-500 dark:text-neutral-400">
                    Total Berat Order:
                  </span>
                  <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                    {aggregateStats.totalTonaseKg > 0
                      ? formatTon(aggregateStats.totalTonaseKg)
                      : '0.00 ton'}
                  </span>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <span className="font-sans text-[11px] text-neutral-500 dark:text-neutral-400">
                    Total Harga (exc PPN):
                  </span>
                  <span className="font-extrabold text-[13px] text-[#C65D3B]">
                    {aggregateStats.totalOrderRp > 0
                      ? formatRupiah(aggregateStats.totalOrderRp)
                      : 'Rp 0'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ========================================================= */}
      {/* 4. ULTRA-RESPONSIVE MERGED ROW CARDS FOR MOBILE           */}
      {/* (Solusi Khusus Permintaan User: Kolom di-merge kebawah     */}
      {/*  sehingga SEMUA info penting terlihat tanpa geser tabel)  */}
      {/* ========================================================= */}
      <div className="block md:hidden space-y-3">
        <div className="flex items-center justify-between text-[11px] text-neutral-500 px-1">
          <span>Tampilan Kartu Spreadsheet Merged</span>
          <span className="font-mono text-[10px]">{calculatedRows.length} Item</span>
        </div>

        {calculatedRows.map(({ rowNumber, item, pricingInput, result }) => {
          const isDw = item.flute === 'CB/F';
          const modColorClass = getModifierColorClass(result.totalAdditiveModifierPercent);
          const modSign = result.totalAdditiveModifierPercent > 0 ? '+' : '';

          return (
            <div
              key={item.id}
              className="p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#161311] border border-black/8 dark:border-white/10 shadow-2xs space-y-2.5"
            >
              {/* Row Header: No, Name & Flute Selector */}
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-black/6 dark:border-white/6">
                <div className="flex items-center gap-1.5 flex-1 min-w-0">
                  <span className="w-5 h-5 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 text-neutral-600 dark:text-neutral-300 font-mono text-[11px] font-bold flex items-center justify-center shrink-0">
                    {rowNumber}
                  </span>
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => handleUpdateField(item.id, 'name', e.target.value)}
                    className="flex-1 font-sans font-bold text-xs text-[#1C1B1A] dark:text-[#F2EFE9] bg-transparent focus:outline-hidden"
                    placeholder="Nama Item..."
                  />
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <select
                    value={item.flute}
                    onChange={(e) =>
                      handleUpdateField(item.id, 'flute', e.target.value as FluteType)
                    }
                    aria-label="Pilih tipe flute karton"
                    className="px-2 py-0.5 rounded-xs bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border border-[#C65D3B]/30 font-bold text-xs text-[#C65D3B] font-mono cursor-pointer"
                  >
                    {FLUTE_OPTIONS.map((f) => (
                      <option key={f.id} value={f.id} className="dark:bg-[#1C1B1A]">
                        {f.name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={() => handleDuplicateRow(item.id)}
                    className="p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    title="Duplikat"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteRow(item.id)}
                    className="p-1 text-neutral-400 hover:text-rose-600 cursor-pointer"
                    title="Hapus"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Merged Layer Selectors */}
              <div className="space-y-1">
                <div className="text-[10px] text-neutral-500 font-mono flex items-center justify-between">
                  <span>Susunan Kertas (Substance):</span>
                  <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                    {isDw ? '5-Layer Double Wall' : '3-Layer Single Wall'}
                  </span>
                </div>
                <div className="flex items-center gap-0.5">
                  <select
                    value={item.topLayer}
                    onChange={(e) =>
                      handleUpdateField(item.id, 'topLayer', e.target.value as OuterLayerMaterial)
                    }
                    aria-label="Pilih material Top Liner"
                    className="flex-1 min-w-0 px-0.5 py-1 rounded-xs bg-black/4 dark:bg-white/6 border border-black/8 dark:border-white/10 text-[10px] font-mono font-bold text-center text-[#1C1B1A] dark:text-[#F2EFE9]"
                    title="Top Layer"
                  >
                    {OUTER_LAYER_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id} className="dark:bg-[#1C1B1A]">
                        {o.name}
                      </option>
                    ))}
                  </select>

                  {isDw && (
                    <select
                      value={item.flute1Layer || 'M125'}
                      onChange={(e) =>
                        handleUpdateField(
                          item.id,
                          'flute1Layer',
                          e.target.value as MidLayerMaterial
                        )
                      }
                      aria-label="Pilih material Flute 1"
                      className="flex-1 min-w-0 px-0.5 py-1 rounded-xs bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border border-[#C65D3B]/30 text-[10px] font-mono font-bold text-center text-[#C65D3B]"
                      title="Flute 1"
                    >
                      {MID_LAYER_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id} className="dark:bg-[#1C1B1A]">
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={item.midLayer}
                    onChange={(e) =>
                      handleUpdateField(item.id, 'midLayer', e.target.value as MidLayerMaterial)
                    }
                    aria-label="Pilih material Middle Layer"
                    className="flex-1 min-w-0 px-0.5 py-1 rounded-xs bg-black/4 dark:bg-white/6 border border-black/8 dark:border-white/10 text-[10px] font-mono font-bold text-center text-[#1C1B1A] dark:text-[#F2EFE9]"
                    title="Middle Layer"
                  >
                    {MID_LAYER_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id} className="dark:bg-[#1C1B1A]">
                        {m.name}
                      </option>
                    ))}
                  </select>

                  {isDw && (
                    <select
                      value={item.flute2Layer || 'M125'}
                      onChange={(e) =>
                        handleUpdateField(
                          item.id,
                          'flute2Layer',
                          e.target.value as MidLayerMaterial
                        )
                      }
                      aria-label="Pilih material Flute 2"
                      className="flex-1 min-w-0 px-0.5 py-1 rounded-xs bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border border-[#C65D3B]/30 text-[10px] font-mono font-bold text-center text-[#C65D3B]"
                      title="Flute 2"
                    >
                      {MID_LAYER_OPTIONS.map((m) => (
                        <option key={m.id} value={m.id} className="dark:bg-[#1C1B1A]">
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}

                  <select
                    value={item.botLayer}
                    onChange={(e) =>
                      handleUpdateField(item.id, 'botLayer', e.target.value as OuterLayerMaterial)
                    }
                    aria-label="Pilih material Bottom Liner"
                    className="flex-1 min-w-0 px-0.5 py-1 rounded-xs bg-black/4 dark:bg-white/6 border border-black/8 dark:border-white/10 text-[10px] font-mono font-bold text-center text-[#1C1B1A] dark:text-[#F2EFE9]"
                    title="Bottom Layer"
                  >
                    {OUTER_LAYER_OPTIONS.map((o) => (
                      <option key={o.id} value={o.id} className="dark:bg-[#1C1B1A]">
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Merged Dimensions Row */}
              <div className="flex items-center justify-between gap-2 p-2 rounded-md bg-[#F8F7F5] dark:bg-[#1A1816] text-xs font-mono">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-neutral-500">Ukuran (mm):</span>
                  <input
                    type="number"
                    value={item.sheetLengthMm || ''}
                    onChange={(e) =>
                      handleUpdateField(
                        item.id,
                        'sheetLengthMm',
                        Math.max(0, Number(e.target.value))
                      )
                    }
                    aria-label="Panjang sheet dalam milimeter"
                    className="w-16 px-1.5 py-0.5 rounded-xs bg-white dark:bg-[#22201E] border border-black/8 dark:border-white/10 text-center font-bold text-[#1C1B1A] dark:text-[#F2EFE9] text-xs"
                    placeholder="P (mm)"
                  />
                  <span className="text-neutral-400">×</span>
                  <input
                    type="number"
                    value={item.sheetWidthMm || ''}
                    onChange={(e) =>
                      handleUpdateField(
                        item.id,
                        'sheetWidthMm',
                        Math.max(0, Number(e.target.value))
                      )
                    }
                    aria-label="Lebar sheet dalam milimeter"
                    className="w-16 px-1.5 py-0.5 rounded-xs bg-white dark:bg-[#22201E] border border-black/8 dark:border-white/10 text-center font-bold text-[#1C1B1A] dark:text-[#F2EFE9] text-xs"
                    placeholder="L (mm)"
                  />
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-neutral-400 block">Berat/Pcs:</span>
                  <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                    {result.weightResult && result.weightResult.beratPerPcsKg > 0
                      ? formatWeightKg(result.weightResult.beratPerPcsKg)
                      : '-'}
                  </span>
                </div>
              </div>

              {/* Per-Row Disc input on mobile when Custom mode is active */}
              {discountMode === 'custom' && (
                <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-[#F8F7F5] dark:bg-[#1A1816] text-xs font-mono">
                  <span className="text-[10px] text-neutral-500">Disc (%):</span>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step="0.1"
                      value={item.marginPercent}
                      onChange={(e) => {
                        const parsed = parseFloat(e.target.value);
                        handleUpdateField(
                          item.id,
                          'marginPercent',
                          Number.isFinite(parsed) ? parsed : 0
                        );
                      }}
                      aria-label="Diskon custom baris dalam persen"
                      className="w-20 px-2 py-0.5 rounded-xs bg-white dark:bg-[#22201E] border border-black/10 dark:border-white/12 text-center font-bold text-[#1C1B1A] dark:text-[#F2EFE9] text-xs"
                    />
                    <span className="ml-1 text-[10px] text-neutral-400">%</span>
                  </div>
                </div>
              )}

              {/* Merged Prominent Output Box (HARGA/PCS, MODIFIER, RP/KG, MOQ) */}
              {!result.success ? (
                <div className="p-2.5 rounded-md bg-rose-500/10 border border-rose-600/30 space-y-1">
                  <div className="flex items-center gap-1.5 text-rose-700 dark:text-rose-400 font-display font-bold text-xs">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Pricelist Tidak Ditemukan</span>
                  </div>
                  <p className="text-[11px] text-rose-900 dark:text-rose-200 leading-snug">
                    {result.errorMessage || 'Kombinasi tidak terdaftar di database pricelist.'}
                  </p>
                </div>
              ) : (
                <div className="p-2.5 rounded-md bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border border-[#C65D3B]/25 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-[10px] text-neutral-500 font-semibold block">
                        Harga / Pcs
                      </span>
                      <span className="text-base sm:text-lg font-black font-mono text-[#C65D3B] tabular-nums">
                        {result.hargaPerSheetRp !== undefined
                          ? formatRupiah(result.hargaPerSheetRp)
                          : '-'}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] text-neutral-500 block">Lightweight:</span>
                      <span className={`text-xs font-mono ${modColorClass}`}>
                        {modSign}
                        {result.totalAdditiveModifierPercent}%
                      </span>
                    </div>
                  </div>

                  {/* Sub metrics grid */}
                  <div className="grid grid-cols-3 gap-1 pt-1 border-t border-[#C65D3B]/20 text-[10.5px] font-mono tabular-nums">
                    <div>
                      <span className="text-neutral-500 text-[9.5px] block">Harga/M²:</span>
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                        {formatRupiah(result.hargaBersihPerM2)}
                      </span>
                    </div>

                    <div>
                      <span className="text-neutral-500 text-[9.5px] block">Rp / Kg:</span>
                      <span className="font-bold text-[#C65D3B]">
                        {result.weightResult && result.weightResult.rpPerKg > 0
                          ? `Rp ${result.weightResult.rpPerKg.toLocaleString('id-ID')}`
                          : '-'}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-neutral-500 text-[9.5px] block">MOQ:</span>
                      <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                        {result.moqResult?.roundedMoq
                          ? result.moqResult.roundedMoq.toLocaleString('id-ID')
                          : '-'}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Order Estimation (QTY, Total Berat, Total Harga) on mobile when active */}
              {orderEstimationMode && (() => {
                const mobileMoq = result.moqResult?.roundedMoq || 0;
                const mobileUnderMoq = Boolean(
                  item.quantityPcs &&
                    item.quantityPcs > 0 &&
                    mobileMoq > 0 &&
                    item.quantityPcs < mobileMoq
                );
                return (
                  <div className="p-2 rounded-md bg-[#F8F7F5] dark:bg-[#1A1816] border border-black/6 dark:border-white/8 space-y-1.5 text-xs font-mono tabular-nums">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-sans text-neutral-500 block">
                          QTY Order (pcs):
                        </span>
                        {mobileUnderMoq && (
                          <span className="text-[10px] font-sans font-semibold text-amber-700 dark:text-amber-400">
                            Di bawah MOQ (min. {mobileMoq.toLocaleString('id-ID')})
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={item.quantityPcs || ''}
                        onChange={(e) => {
                          const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                          handleUpdateField(item.id, 'quantityPcs', val > 0 ? val : undefined);
                        }}
                        placeholder="Qty"
                        aria-label="Jumlah order dalam pcs"
                        className={`w-24 px-2 py-0.5 rounded-xs border text-center font-bold text-xs ${
                          mobileUnderMoq
                            ? 'bg-amber-500/10 border-amber-500/70 text-amber-800 dark:text-amber-300'
                            : 'bg-white dark:bg-[#22201E] border-black/10 dark:border-white/12 text-[#1C1B1A] dark:text-[#F2EFE9]'
                        }`}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-black/6 dark:border-white/8">
                      <span className="text-neutral-500 font-sans text-[10px]">
                        Total Berat:{' '}
                        <strong className="font-mono text-[#1C1B1A] dark:text-[#F2EFE9]">
                          {item.quantityPcs &&
                          item.quantityPcs > 0 &&
                          result.weightResult &&
                          result.weightResult.tonaseKg > 0
                            ? formatTon(result.weightResult.tonaseKg)
                            : '-'}
                        </strong>
                      </span>
                      <span className="font-bold text-[#C65D3B]">
                        {item.quantityPcs &&
                        item.quantityPcs > 0 &&
                        result.totalOrderRp !== undefined &&
                        result.totalOrderRp > 0
                          ? formatRupiah(result.totalOrderRp)
                          : '-'}
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Row Action Footer */}
              <div className="pt-1 flex items-center justify-end">
                <button
                  type="button"
                  onClick={() =>
                    onOpenInSingleCalculator(
                      pricingInput,
                      item.name,
                      discountMode === 'custom' ? null : selectedCustomerId
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-[#1C1B1A]/8 dark:bg-white/10 hover:bg-[#C65D3B] hover:text-white text-[#1C1B1A] dark:text-[#F2EFE9] text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Calculator className="w-3 h-3" />
                  <span>Buka di Kalkulator</span>
                </button>
              </div>
            </div>
          );
        })}

        {/* Mobile Grand Total Order SUM strip (only when Estimasi Total Order mode is active) */}
        {orderEstimationMode && (
          <div className="px-3 py-2.5 rounded-lg bg-[#FAF9F6] dark:bg-[#1B1917] border border-black/10 dark:border-white/10 space-y-1 text-xs">
            <div className="font-semibold text-neutral-600 dark:text-neutral-300">
              Grand Total Order
            </div>
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[11px] text-neutral-500">Total Berat Order:</span>
              <span className="font-bold text-[#1C1B1A] dark:text-[#F2EFE9]">
                {aggregateStats.totalTonaseKg > 0
                  ? formatTon(aggregateStats.totalTonaseKg)
                  : '0.00 ton'}
              </span>
            </div>
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="font-sans text-[11px] text-neutral-500">Total Harga (exc PPN):</span>
              <span className="font-extrabold text-sm text-[#C65D3B]">
                {aggregateStats.totalOrderRp > 0
                  ? formatRupiah(aggregateStats.totalOrderRp)
                  : 'Rp 0'}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* ========================================================= */}
      {/* 5. Bottom Action & Minimal Keyboard Navigation Guide      */}
      {/* ========================================================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1">
        <p className="hidden md:block text-[11px] text-neutral-500 dark:text-neutral-400">
          Navigasi Excel: ← → ↑ ↓ pindah sel · Ketik langsung untuk isi · Klik 2× / F2 revisi teks · Tarik header kolom untuk geser posisi
        </p>
        <button
          type="button"
          onClick={handleAddRow}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#C65D3B] hover:bg-[#b04f30] text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer self-end sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Tambah Baris Baru</span>
        </button>
      </div>
    </div>
  );
};

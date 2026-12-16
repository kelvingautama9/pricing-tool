import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export type GridMoveDirection = 'left' | 'right' | 'up' | 'down' | 'next' | 'prev';

export interface ExcelSelectOption {
  id: string;
  name: string;
}

interface ExcelSelectCellProps {
  value: string;
  options: ExcelSelectOption[];
  onChange: (val: string) => void;
  onNavigate: (dir: GridMoveDirection) => void;
  registerRef: (el: HTMLElement | null) => void;
  ariaLabel: string;
  title?: string;
  accent?: boolean;
  className?: string;
}

/**
 * Excel / Google Sheets-style Dropdown Cell:
 * - ArrowLeft / ArrowRight / ArrowUp / ArrowDown in Navigation Mode jump immediately to adjacent cells
 * - Space / Enter / F2 / Click opens a non-clipped portal menu where Up/Down + Enter selects
 * - Direct typing (e.g. "k20", "m15", "cb", "c") instantly selects matching option without opening menu
 */
export const ExcelSelectCell: React.FC<ExcelSelectCellProps> = ({
  value,
  options,
  onChange,
  onNavigate,
  registerRef,
  ariaLabel,
  title,
  accent = false,
  className = '',
}) => {
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const typeBufferRef = useRef<string>('');
  const typeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.id === value)
    )
  );
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
    maxHeight: number;
    flipUp: boolean;
  }>({
    top: 0,
    left: 0,
    minWidth: 84,
    maxHeight: 240,
    flipUp: false,
  });

  const setRefs = useCallback(
    (el: HTMLButtonElement | null) => {
      buttonRef.current = el;
      registerRef(el);
    },
    [registerRef]
  );

  const computeMenuPosition = useCallback(() => {
    const el = buttonRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = Math.min(options.length * 30 + 12, 260);
    const viewportMargin = 10;
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - viewportMargin);
    const spaceAbove = Math.max(0, rect.top - viewportMargin);
    const flipUp = spaceBelow < estimatedHeight && spaceAbove > spaceBelow;
    const availableSpace = flipUp ? spaceAbove : spaceBelow;
    const maxHeight = Math.max(96, Math.min(260, availableSpace));

    setMenuPos({
      top: flipUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 96) - 8),
      minWidth: Math.max(rect.width, 86),
      maxHeight,
      flipUp,
    });
  }, [options.length]);

  const scrollOptionIntoView = useCallback((idx: number) => {
    const menu = menuRef.current;
    const item = optionRefs.current[idx];
    if (!menu || !item) return;

    const itemTop = item.offsetTop;
    const itemBottom = itemTop + item.offsetHeight;
    const viewTop = menu.scrollTop;
    const viewBottom = viewTop + menu.clientHeight;

    if (itemTop < viewTop) {
      menu.scrollTop = Math.max(0, itemTop - 4);
    } else if (itemBottom > viewBottom) {
      menu.scrollTop = itemBottom - menu.clientHeight + 4;
    }
  }, []);

  const openMenu = useCallback(() => {
    const idx = Math.max(
      0,
      options.findIndex((o) => o.id === value)
    );
    setHighlightedIdx(idx);
    computeMenuPosition();
    setIsOpen(true);
  }, [options, value, computeMenuPosition]);

  const closeMenu = useCallback((refocus = true) => {
    setIsOpen(false);
    if (refocus) {
      requestAnimationFrame(() => buttonRef.current?.focus());
    }
  }, []);

  const commitOption = useCallback(
    (optionId: string, moveAfter?: GridMoveDirection) => {
      onChange(optionId);
      setIsOpen(false);
      if (moveAfter) {
        requestAnimationFrame(() => onNavigate(moveAfter));
      } else {
        requestAnimationFrame(() => buttonRef.current?.focus());
      }
    },
    [onChange, onNavigate]
  );

  // Auto-scroll highlighted option inside the dropdown container whenever open or index changes
  useEffect(() => {
    if (!isOpen) return;
    const rafId = requestAnimationFrame(() => {
      scrollOptionIntoView(highlightedIdx);
    });
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, highlightedIdx, scrollOptionIntoView]);

  // Close menu on outside click or outer scroll/resize
  useEffect(() => {
    if (!isOpen) return;

    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        buttonRef.current?.contains(target) ||
        menuRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleScrollOrResize = (e: Event) => {
      // Ignore scrolling inside the dropdown listbox itself
      if (
        e.type === 'scroll' &&
        menuRef.current &&
        e.target instanceof Node &&
        menuRef.current.contains(e.target)
      ) {
        return;
      }
      computeMenuPosition();
    };

    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('resize', handleScrollOrResize);
    window.addEventListener('scroll', handleScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, true);
    };
  }, [isOpen, computeMenuPosition]);

  // Cleanup typeahead timer
  useEffect(() => {
    return () => {
      if (typeTimeoutRef.current) clearTimeout(typeTimeoutRef.current);
    };
  }, []);

  const findTypeAheadOptionIndex = useCallback(
    (key: string): number => {
      const nextBuf = (typeBufferRef.current + key).toLowerCase();
      typeBufferRef.current = nextBuf;
      if (typeTimeoutRef.current) clearTimeout(typeTimeoutRef.current);
      typeTimeoutRef.current = setTimeout(() => {
        typeBufferRef.current = '';
      }, 700);

      const normalizedBuf = nextBuf.replace('/', '');
      let matchedIdx = options.findIndex((o) =>
        o.id.toLowerCase().replace('/', '').startsWith(normalizedBuf)
      );
      if (matchedIdx === -1) {
        matchedIdx = options.findIndex((o) =>
          o.name.toLowerCase().replace('/', '').startsWith(normalizedBuf)
        );
      }
      if (matchedIdx === -1) {
        matchedIdx = options.findIndex((o) => o.id.toLowerCase().includes(normalizedBuf));
      }

      if (matchedIdx !== -1) return matchedIdx;

      if (nextBuf.length > 1) {
        const singleChar = key.toLowerCase();
        const fallbackIdx = options.findIndex((o) =>
          o.id.toLowerCase().replace('/', '').startsWith(singleChar)
        );
        if (fallbackIdx !== -1) {
          typeBufferRef.current = singleChar;
          return fallbackIdx;
        }
      }

      return -1;
    },
    [options]
  );

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => Math.min(prev + 1, options.length - 1));
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => Math.max(prev - 1, 0));
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        setHighlightedIdx(0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setHighlightedIdx(Math.max(0, options.length - 1));
        return;
      }
      if (e.key === 'PageDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => Math.min(prev + 5, options.length - 1));
        return;
      }
      if (e.key === 'PageUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => Math.max(prev - 5, 0));
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const opt = options[highlightedIdx];
        if (opt) commitOption(opt.id);
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        const opt = options[highlightedIdx];
        if (opt) commitOption(opt.id, e.shiftKey ? 'prev' : 'next');
        else {
          setIsOpen(false);
          onNavigate(e.shiftKey ? 'prev' : 'next');
        }
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        closeMenu(true);
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setIsOpen(false);
        onNavigate(e.key === 'ArrowLeft' ? 'left' : 'right');
        return;
      }
      // Type-ahead also highlights & scrolls to matching option while dropdown is open
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /[a-zA-Z0-9/]/.test(e.key)) {
        e.preventDefault();
        const matchedIdx = findTypeAheadOptionIndex(e.key);
        if (matchedIdx !== -1) {
          setHighlightedIdx(matchedIdx);
        }
        return;
      }
      return;
    }

    // Navigation Mode (menu closed)
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      onNavigate('right');
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onNavigate('left');
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (e.altKey) {
        openMenu();
      } else {
        onNavigate('down');
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      onNavigate('up');
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      onNavigate(e.shiftKey ? 'prev' : 'next');
      return;
    }
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'F2') {
      e.preventDefault();
      openMenu();
      return;
    }

    // Fast Excel Type-Ahead matching (e.g., "k20" -> K200, "m15" -> M150, "cb" -> CB/F)
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /[a-zA-Z0-9/]/.test(e.key)) {
      e.preventDefault();
      const matchedIdx = findTypeAheadOptionIndex(e.key);
      if (matchedIdx !== -1 && options[matchedIdx]) {
        onChange(options[matchedIdx].id);
      }
    }
  };

  const currentLabel = options.find((o) => o.id === value)?.name || value;

  return (
    <>
      <button
        ref={setRefs}
        type="button"
        role="combobox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        title={title}
        onClick={() => (isOpen ? closeMenu(true) : openMenu())}
        onKeyDown={handleKeyDown}
        className={`relative inline-flex items-center justify-between gap-0.5 px-1.5 py-1 rounded-xs border text-[11px] font-mono font-bold transition-colors cursor-pointer outline-hidden select-none focus-visible:ring-2 focus-visible:ring-[#C65D3B] focus-visible:border-[#C65D3B] focus:ring-2 focus:ring-[#C65D3B] focus:border-[#C65D3B] ${
          accent
            ? 'bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border-[#C65D3B]/35 text-[#C65D3B]'
            : 'bg-black/4 dark:bg-white/6 border-black/10 dark:border-white/12 text-[#1C1B1A] dark:text-[#F2EFE9]'
        } ${isOpen ? 'ring-2 ring-[#C65D3B] border-[#C65D3B]' : ''} ${className}`}
      >
        <span className="truncate flex-1 text-center">{currentLabel}</span>
        <ChevronDown
          className={`w-3 h-3 shrink-0 opacity-60 transition-transform duration-150 ${
            isOpen ? 'rotate-180 opacity-100 text-[#C65D3B]' : ''
          }`}
        />
      </button>

      {isOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            style={{
              position: 'fixed',
              top: menuPos.top,
              left: menuPos.left,
              minWidth: menuPos.minWidth,
              maxHeight: menuPos.maxHeight,
              transform: menuPos.flipUp ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="py-1 rounded-md bg-[#FFFFFF] dark:bg-[#1E1C1A] border border-black/12 dark:border-white/15 shadow-lg overflow-y-auto custom-scrollbar"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.id === value;
              const isHighlighted = idx === highlightedIdx;
              return (
                <button
                  key={opt.id}
                  ref={(el) => {
                    optionRefs.current[idx] = el;
                  }}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseMove={(e) => {
                    const last = lastPointerPosRef.current;
                    if (last && last.x === e.clientX && last.y === e.clientY) return;
                    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
                    if (highlightedIdx !== idx) {
                      setHighlightedIdx(idx);
                    }
                  }}
                  onMouseDown={(e) => {
                    // Prevent button blur before click registers
                    e.preventDefault();
                    commitOption(opt.id);
                  }}
                  className={`w-full px-2.5 py-1.5 text-left text-xs font-mono flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                    isHighlighted
                      ? 'bg-[#C65D3B]/12 dark:bg-[#C65D3B]/25 text-[#C65D3B] font-bold'
                      : isSelected
                      ? 'text-[#C65D3B] font-bold'
                      : 'text-[#1C1B1A] dark:text-[#F2EFE9]'
                  }`}
                >
                  <span>{opt.name}</span>
                  {isSelected && <Check className="w-3 h-3 shrink-0 text-[#C65D3B]" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};

interface ExcelNumberCellProps {
  value: number;
  onChange: (val: number) => void;
  onNavigate: (dir: GridMoveDirection) => void;
  registerRef: (el: HTMLElement | null) => void;
  ariaLabel: string;
  placeholder?: string;
  className?: string;
  allowNegative?: boolean;
  allowDecimal?: boolean;
  showZero?: boolean;
  formatReadyValue?: (val: number) => string;
  valueColorClass?: string;
}

type NumberCellMode = 'ready' | 'quick-entry' | 'edit';

function sanitizeNumericDraft(
  raw: string,
  allowNegative: boolean,
  allowDecimal: boolean
): string {
  const normalized = raw.replace(/,/g, '.');
  let out = '';
  let hasDecimal = false;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (allowNegative && ch === '-' && out.length === 0) {
      out += '-';
    } else if (allowDecimal && ch === '.' && !hasDecimal) {
      hasDecimal = true;
      out += '.';
    }
  }
  return out;
}

function parseNumericDraft(
  raw: string,
  allowNegative: boolean,
  allowDecimal: boolean
): number | null {
  const cleaned = sanitizeNumericDraft(raw, allowNegative, allowDecimal);
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
    return null;
  }
  const num = allowDecimal ? parseFloat(cleaned) : parseInt(cleaned, 10);
  if (!Number.isFinite(num)) return null;
  return allowNegative ? num : Math.max(0, num);
}

/**
 * Authentic 3-State Excel / Google Sheets Numeric Cell:
 * 1. READY (cell selected on Arrow/Tab/1st click):
 *    - ArrowLeft / ArrowRight / ArrowUp / ArrowDown immediately jump to adjacent cells
 *    - Typing any digit (or '-', '.' when enabled) overwrites value & enters QUICK-ENTRY mode
 *    - Double-click, clicking again while already selected, or pressing F2 enters EDIT mode
 * 2. QUICK-ENTRY (typing directly onto a selected cell — like Excel's "Enter" state):
 *    - ArrowLeft / ArrowRight / ArrowUp / ArrowDown commit value & immediately move to adjacent cell
 *    - Clicking inside the input or pressing F2 switches to EDIT mode for character revision
 * 3. EDIT (revising text inside cell — triggered by Double-Click, 2nd click, or F2):
 *    - ArrowLeft / ArrowRight move the text caret character-by-character inside the number!
 *    - Enter commits & moves down 1 row; Tab/Shift+Tab commit & move right/left
 *    - Escape cancels draft and returns to READY mode
 */
export const ExcelNumberCell: React.FC<ExcelNumberCellProps> = ({
  value,
  onChange,
  onNavigate,
  registerRef,
  ariaLabel,
  placeholder,
  className = '',
  allowNegative = false,
  allowDecimal = false,
  showZero = false,
  formatReadyValue,
  valueColorClass,
}) => {
  const toEditableString = useCallback(
    (num: number) => (num === 0 && !showZero ? '' : String(num)),
    [showZero]
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<NumberCellMode>('ready');
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => toEditableString(value));
  const preEditValueRef = useRef<number>(value);
  const wasFocusedBeforeMouseDownRef = useRef<boolean>(false);

  const isWritable = mode === 'quick-entry' || mode === 'edit';

  // Keep draft synced when external value changes while in ready mode
  useEffect(() => {
    if (mode === 'ready') {
      setDraft(toEditableString(value));
    }
  }, [value, mode, toEditableString]);

  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      inputRef.current = el;
      registerRef(el);
    },
    [registerRef]
  );

  const commitDraft = useCallback(
    (raw: string) => {
      const parsed = parseNumericDraft(raw, allowNegative, allowDecimal);
      const num = parsed !== null ? parsed : 0;
      onChange(num);
      setDraft(toEditableString(num));
    },
    [allowNegative, allowDecimal, onChange, toEditableString]
  );

  const startWritableMode = useCallback(
    (nextMode: 'quick-entry' | 'edit', initialDraft?: string, caretAtEnd = true) => {
      preEditValueRef.current = value;
      const resolvedDraft =
        initialDraft !== undefined ? initialDraft : toEditableString(value);
      setDraft(resolvedDraft);
      setMode(nextMode);
      requestAnimationFrame(() => {
        const el = inputRef.current;
        if (!el) return;
        el.focus();
        if (caretAtEnd) {
          const len = resolvedDraft.length;
          try {
            el.setSelectionRange(len, len);
          } catch {
            // ignore
          }
        }
      });
    },
    [value, toEditableString]
  );

  const handleMouseDown = () => {
    wasFocusedBeforeMouseDownRef.current = document.activeElement === inputRef.current;
  };

  const handleClick = () => {
    // 2nd click on an already-focused cell (or clicking while in quick-entry) enters EDIT mode for caret revision
    if (wasFocusedBeforeMouseDownRef.current && mode !== 'edit') {
      preEditValueRef.current = value;
      if (mode === 'ready') {
        setDraft(toEditableString(value));
      }
      setMode('edit');
    }
  };

  const handleDoubleClick = () => {
    if (mode !== 'edit') {
      startWritableMode('edit', undefined, false);
    }
  };

  const handleFocus = () => {
    setIsFocused(true);
  };

  const handleBlur = () => {
    if (mode !== 'ready') {
      commitDraft(draft);
      setMode('ready');
    }
    setIsFocused(false);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (mode === 'ready') return;
    const cleaned = sanitizeNumericDraft(e.target.value, allowNegative, allowDecimal);
    setDraft(cleaned);
    const parsed = parseNumericDraft(cleaned, allowNegative, allowDecimal);
    if (parsed !== null) {
      onChange(parsed);
    } else if (cleaned === '') {
      onChange(0);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (mode === 'ready') {
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        onNavigate('right');
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onNavigate('left');
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        onNavigate('down');
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        onNavigate('up');
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        onNavigate(e.shiftKey ? 'prev' : 'next');
        return;
      }
      if (e.key === 'F2' || e.key === 'Enter') {
        e.preventDefault();
        startWritableMode('edit', undefined, true);
        return;
      }
      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        onChange(0);
        startWritableMode('edit', '', true);
        return;
      }
      // Typing a digit, minus sign (if allowed), or decimal point (if allowed) enters QUICK-ENTRY mode
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (/^[0-9]$/.test(e.key)) {
          e.preventDefault();
          const num = parseInt(e.key, 10);
          onChange(num);
          startWritableMode('quick-entry', e.key, true);
          return;
        }
        if (allowNegative && e.key === '-') {
          e.preventDefault();
          startWritableMode('quick-entry', '-', true);
          return;
        }
        if (allowNegative && e.key === '+') {
          e.preventDefault();
          startWritableMode('quick-entry', '', true);
          return;
        }
        if (allowDecimal && (e.key === '.' || e.key === ',')) {
          e.preventDefault();
          startWritableMode('quick-entry', '0.', true);
          return;
        }
      }
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
      }
      return;
    }

    if (mode === 'quick-entry') {
      // Pressing F2 upgrades to Edit Mode so arrows move inside text
      if (e.key === 'F2') {
        e.preventDefault();
        setMode('edit');
        return;
      }
      // In Excel Quick-Entry mode, Arrow keys commit & jump to adjacent cell immediately!
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowUp'
      ) {
        e.preventDefault();
        commitDraft(draft);
        setMode('ready');
        const dir: GridMoveDirection =
          e.key === 'ArrowRight'
            ? 'right'
            : e.key === 'ArrowLeft'
            ? 'left'
            : e.key === 'ArrowDown'
            ? 'down'
            : 'up';
        requestAnimationFrame(() => onNavigate(dir));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        commitDraft(draft);
        setMode('ready');
        requestAnimationFrame(() => onNavigate('down'));
        return;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        commitDraft(draft);
        setMode('ready');
        requestAnimationFrame(() => onNavigate(e.shiftKey ? 'prev' : 'next'));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        const restored = preEditValueRef.current;
        onChange(restored);
        setDraft(toEditableString(restored));
        setMode('ready');
        return;
      }
      return;
    }

    // EDIT MODE (Revising text inside cell: ArrowLeft / ArrowRight move caret naturally!)
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(draft);
      setMode('ready');
      requestAnimationFrame(() => onNavigate('down'));
      return;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      commitDraft(draft);
      setMode('ready');
      requestAnimationFrame(() => onNavigate(e.shiftKey ? 'prev' : 'next'));
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      commitDraft(draft);
      setMode('ready');
      requestAnimationFrame(() => onNavigate('down'));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      commitDraft(draft);
      setMode('ready');
      requestAnimationFrame(() => onNavigate('up'));
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      const restored = preEditValueRef.current;
      onChange(restored);
      setDraft(toEditableString(restored));
      setMode('ready');
      return;
    }
  };

  const readyDisplayValue = formatReadyValue
    ? formatReadyValue(value)
    : toEditableString(value);

  return (
    <input
      ref={setRefs}
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={isWritable ? draft : readyDisplayValue}
      readOnly={!isWritable}
      onChange={handleChange}
      onMouseDown={handleMouseDown}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      aria-label={ariaLabel}
      placeholder={placeholder}
      title={
        mode === 'edit'
          ? 'Mode Revisi: ← → geser kursor teks · Enter simpan · Esc selesai'
          : mode === 'quick-entry'
          ? 'Mode Input Cepat: ← → ↑ ↓ simpan & pindah sel · F2 / Klik untuk revisi teks'
          : 'Mode Sel: ← → ↑ ↓ pindah sel · Ketik langsung / Klik 2× / F2 untuk revisi'
      }
      className={`px-1.5 py-1 text-center rounded-xs border text-[11px] font-mono font-bold tabular-nums outline-hidden transition-colors ${
        mode === 'edit'
          ? 'bg-white dark:bg-[#1E1C1A] border-[#C65D3B] ring-2 ring-[#C65D3B]/45 text-[#1C1B1A] dark:text-[#F2EFE9] cursor-text caret-[#C65D3B]'
          : mode === 'quick-entry'
          ? 'bg-white dark:bg-[#1E1C1A] border-[#C65D3B] ring-2 ring-[#C65D3B]/75 text-[#1C1B1A] dark:text-[#F2EFE9] cursor-text caret-[#C65D3B]'
          : isFocused
          ? 'bg-[#C65D3B]/10 dark:bg-[#C65D3B]/20 border-[#C65D3B] ring-2 ring-[#C65D3B] text-[#1C1B1A] dark:text-[#F2EFE9] cursor-cell caret-transparent select-none'
          : `bg-black/4 dark:bg-white/6 border-black/8 dark:border-white/10 ${
              valueColorClass || 'text-[#1C1B1A] dark:text-[#F2EFE9]'
            } hover:border-black/20 dark:hover:border-white/20 cursor-cell caret-transparent`
      } ${className}`}
    />
  );
};

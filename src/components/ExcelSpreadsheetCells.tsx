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
  const typeBufferRef = useRef<string>('');
  const typeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(() =>
    Math.max(
      0,
      options.findIndex((o) => o.id === value)
    )
  );
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; minWidth: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    minWidth: 84,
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
    const spaceBelow = window.innerHeight - rect.bottom;
    const flipUp = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    setMenuPos({
      top: flipUp ? rect.top - 4 : rect.bottom + 4,
      left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 96) - 8),
      minWidth: Math.max(rect.width, 86),
      flipUp,
    });
  }, [options.length]);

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

  // Close menu on outside click or scroll/resize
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

    const handleScrollOrResize = () => {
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isOpen) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev + 1) % options.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) => (prev - 1 + options.length) % options.length);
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
      const nextBuf = (typeBufferRef.current + e.key).toLowerCase();
      typeBufferRef.current = nextBuf;
      if (typeTimeoutRef.current) clearTimeout(typeTimeoutRef.current);
      typeTimeoutRef.current = setTimeout(() => {
        typeBufferRef.current = '';
      }, 700);

      // Prefer exact prefix match on normalized code (without slash)
      const normalizedBuf = nextBuf.replace('/', '');
      const matched =
        options.find((o) => o.id.toLowerCase().replace('/', '').startsWith(normalizedBuf)) ||
        options.find((o) => o.name.toLowerCase().replace('/', '').startsWith(normalizedBuf)) ||
        options.find((o) => o.id.toLowerCase().includes(normalizedBuf));

      if (matched) {
        onChange(matched.id);
      } else if (nextBuf.length > 1) {
        // Retry with just the latest character in case user started typing a new code quickly
        const singleChar = e.key.toLowerCase();
        const fallback = options.find((o) =>
          o.id.toLowerCase().replace('/', '').startsWith(singleChar)
        );
        if (fallback) {
          typeBufferRef.current = singleChar;
          onChange(fallback.id);
        }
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
              transform: menuPos.flipUp ? 'translateY(-100%)' : undefined,
              zIndex: 9999,
            }}
            className="py-1 rounded-md bg-[#FFFFFF] dark:bg-[#1E1C1A] border border-black/12 dark:border-white/15 shadow-lg max-h-60 overflow-y-auto custom-scrollbar"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.id === value;
              const isHighlighted = idx === highlightedIdx;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIdx(idx)}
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
}

type NumberCellMode = 'ready' | 'quick-entry' | 'edit';

/**
 * Authentic 3-State Excel / Google Sheets Numeric Cell:
 * 1. READY (cell selected on Arrow/Tab/1st click):
 *    - ArrowLeft / ArrowRight / ArrowUp / ArrowDown immediately jump to adjacent cells
 *    - Typing any digit (0-9) overwrites value & enters QUICK-ENTRY mode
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
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<NumberCellMode>('ready');
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(value ? String(value) : '');
  const preEditValueRef = useRef<number>(value);
  const wasFocusedBeforeMouseDownRef = useRef<boolean>(false);

  const isWritable = mode === 'quick-entry' || mode === 'edit';

  // Keep draft synced when external value changes while in ready mode
  useEffect(() => {
    if (mode === 'ready') {
      setDraft(value ? String(value) : '');
    }
  }, [value, mode]);

  const setRefs = useCallback(
    (el: HTMLInputElement | null) => {
      inputRef.current = el;
      registerRef(el);
    },
    [registerRef]
  );

  const commitDraft = useCallback(
    (raw: string) => {
      const cleaned = raw.replace(/[^\d]/g, '');
      const num = cleaned ? Math.max(0, parseInt(cleaned, 10)) : 0;
      onChange(num);
      setDraft(num ? String(num) : '');
    },
    [onChange]
  );

  const startWritableMode = useCallback(
    (nextMode: 'quick-entry' | 'edit', initialDraft?: string, caretAtEnd = true) => {
      preEditValueRef.current = value;
      const resolvedDraft =
        initialDraft !== undefined ? initialDraft : value ? String(value) : '';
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
    [value]
  );

  const handleMouseDown = () => {
    wasFocusedBeforeMouseDownRef.current = document.activeElement === inputRef.current;
  };

  const handleClick = () => {
    // 2nd click on an already-focused cell (or clicking while in quick-entry) enters EDIT mode for caret revision
    if (wasFocusedBeforeMouseDownRef.current && mode !== 'edit') {
      preEditValueRef.current = value;
      if (mode === 'ready') {
        setDraft(value ? String(value) : '');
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
    const digitsOnly = e.target.value.replace(/[^\d]/g, '');
    setDraft(digitsOnly);
    const num = digitsOnly ? Math.max(0, parseInt(digitsOnly, 10)) : 0;
    onChange(num);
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
      // Typing a digit overwrites cell and enters QUICK-ENTRY mode (like Excel)
      if (/^[0-9]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        const num = parseInt(e.key, 10);
        onChange(num);
        startWritableMode('quick-entry', e.key, true);
        return;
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
        setDraft(restored ? String(restored) : '');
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
      setDraft(restored ? String(restored) : '');
      setMode('ready');
      return;
    }
  };

  return (
    <input
      ref={setRefs}
      type="text"
      inputMode="numeric"
      value={isWritable ? draft : value ? String(value) : ''}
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
          : 'bg-black/4 dark:bg-white/6 border-black/8 dark:border-white/10 text-[#1C1B1A] dark:text-[#F2EFE9] hover:border-black/20 dark:hover:border-white/20 cursor-cell caret-transparent'
      } ${className}`}
    />
  );
};

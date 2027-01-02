import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  badge?: string | number;
  tag?: string;
  keywords?: string;
}

interface CustomSelectProps<T extends string = string> {
  value: T;
  options: SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  icon?: ReactNode;
  className?: string;
  style?: CSSProperties;
  menuMinWidth?: number;
  menuAlign?: 'start' | 'end';
  menuHeader?: ReactNode;
  searchable?: boolean;
  searchPlaceholder?: string;
  highlightWhenSet?: boolean;
  disabled?: boolean;
}

export function CustomSelect<T extends string = string>({
  value,
  options,
  onChange,
  placeholder = '请选择…',
  icon,
  className = '',
  style,
  menuMinWidth,
  menuAlign = 'start',
  menuHeader,
  searchable,
  searchPlaceholder = '搜索选项…',
  highlightWhenSet = false,
  disabled = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    placement: 'bottom' | 'top';
    maxHeight: number;
    maxListHeight: number;
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const showSearch = searchable ?? options.length >= 9;

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.tag && opt.tag.toLowerCase().includes(q)) ||
        (opt.keywords && opt.keywords.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.max(rect.width, menuMinWidth ?? 180);
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const placement: 'bottom' | 'top' = spaceBelow < 220 && spaceAbove > spaceBelow ? 'top' : 'bottom';
    const availHeight = placement === 'bottom' ? spaceBelow : spaceAbove;
    const maxListHeight = Math.max(140, Math.min(310, availHeight - (showSearch ? 56 : 16)));
    const left = menuAlign === 'end' ? rect.right - width : rect.left;
    const clampedLeft = Math.max(10, Math.min(left, vw - width - 10));

    setCoords({
      top: placement === 'bottom' ? rect.bottom + 6 : undefined,
      bottom: placement === 'top' ? vh - rect.top + 6 : undefined,
      left: clampedLeft,
      width,
      placement,
      maxHeight: availHeight,
      maxListHeight,
    });
  }, [menuAlign, menuMinWidth, showSearch]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }

    const idx = options.findIndex((o) => o.value === value);
    setHighlightedIdx(idx >= 0 ? idx : 0);

    if (showSearch) {
      const t = window.setTimeout(() => searchInputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open, options, value, showSearch]);

  useEffect(() => {
    if (!open) return;

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      setOpen(false);
    };

    const onResize = () => updatePosition();
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      updatePosition();
    };

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightedIdx((prev) =>
          filteredOptions.length === 0 ? 0 : (prev + 1) % filteredOptions.length,
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightedIdx((prev) =>
          filteredOptions.length === 0
            ? 0
            : (prev - 1 + filteredOptions.length) % filteredOptions.length,
        );
      } else if (e.key === 'Enter') {
        const picked = filteredOptions[highlightedIdx];
        if (picked) {
          e.preventDefault();
          onChange(picked.value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filteredOptions, highlightedIdx, onChange]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const item = listRef.current.children[highlightedIdx] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [highlightedIdx, open]);

  const isActiveHighlight = highlightWhenSet && Boolean(value);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        className={`cselect-trigger ${open ? 'open' : ''} ${isActiveHighlight ? 'has-value' : ''} ${className}`}
        style={style}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
      >
        {icon && <span className="cselect-icon">{icon}</span>}
        <span className="cselect-label">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        {selectedOption?.badge !== undefined && isActiveHighlight && (
          <span className="cselect-trigger-badge mono">{selectedOption.badge}</span>
        )}
        <ChevronDown size={14} className={`cselect-chevron ${open ? 'open' : ''}`} />
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                role="listbox"
                className={`cselect-menu placement-${coords.placement}`}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  bottom: coords.bottom,
                  left: coords.left,
                  width: coords.width,
                  maxHeight: menuHeader ? coords.maxHeight : undefined,
                  transformOrigin: coords.placement === 'bottom' ? 'top center' : 'bottom center',
                }}
                initial={{
                  opacity: 0,
                  y: coords.placement === 'bottom' ? -6 : 6,
                  scale: 0.97,
                }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{
                  opacity: 0,
                  y: coords.placement === 'bottom' ? -4 : 4,
                  scale: 0.97,
                }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {menuHeader}
                {showSearch && (
                  <div className="cselect-search-wrap">
                    <Search size={13} className="cselect-search-icon" />
                    <input
                      ref={searchInputRef}
                      type="text"
                      className="cselect-search-input"
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setHighlightedIdx(0);
                      }}
                      placeholder={searchPlaceholder}
                    />
                    {query && (
                      <button
                        type="button"
                        className="cselect-search-clear"
                        onClick={() => {
                          setQuery('');
                          setHighlightedIdx(0);
                          searchInputRef.current?.focus();
                        }}
                        aria-label="清空搜索"
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                )}

                <div
                  ref={listRef}
                  className="cselect-list"
                  style={{ maxHeight: coords.maxListHeight }}
                >
                  {filteredOptions.length === 0 ? (
                    <div className="cselect-empty">没有匹配项</div>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === highlightedIdx;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          className={`cselect-option ${isSelected ? 'selected' : ''} ${isHighlighted ? 'highlighted' : ''}`}
                          onMouseEnter={() => setHighlightedIdx(idx)}
                          onClick={() => {
                            onChange(opt.value);
                            setOpen(false);
                          }}
                        >
                          <span className="cselect-option-main">
                            <span className="cselect-option-label">{opt.label}</span>
                            {opt.tag && <span className="cselect-option-tag">{opt.tag}</span>}
                          </span>
                          <span className="cselect-option-right">
                            {opt.badge !== undefined && (
                              <span className="cselect-option-badge mono">{opt.badge}</span>
                            )}
                            <span className="cselect-option-check">
                              {isSelected && <Check size={14} strokeWidth={2.5} />}
                            </span>
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

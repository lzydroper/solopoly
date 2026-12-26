import { useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly countText?: string;
  readonly icon?: ReactNode;
  readonly hasUnseen?: boolean;
  readonly disabled?: boolean;
  readonly title?: string;
}

export interface SegmentedControlProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onChange: (value: T) => void;
  readonly ariaLabel: string;
  readonly role?: 'tablist' | 'radiogroup';
  readonly size?: 'sm' | 'md';
  readonly fullWidth?: boolean;
  readonly scrollable?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}

/**
 * Apple / macOS 风格分段控制器：
 * - 槽底轻凹，选中态抬升微影胶囊
 * - 未读红点采用右上角 absolute 定位，消除清除已读时的横向布局跳动
 * - 完整支持 WAI-ARIA 方向键（ArrowLeft/ArrowRight/Home/End）与 roving tabIndex
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  role = 'tablist',
  size = 'md',
  fullWidth = false,
  scrollable = false,
  disabled = false,
  className = '',
}: SegmentedControlProps<T>) {
  const itemRole = role === 'radiogroup' ? 'radio' : 'tab';
  const heightClass =
    size === 'sm' ? 'min-h-[34px] px-2.5 text-caption' : 'min-h-[40px] px-3.5 text-caption';
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (ev: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    if (disabled) return;
    const enabledIndices = options
      .map((opt, idx) => (!opt.disabled ? idx : -1))
      .filter((idx) => idx >= 0);
    if (enabledIndices.length <= 1) return;

    const pos = enabledIndices.indexOf(currentIndex);
    let targetIndex: number | null = null;
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') {
      targetIndex = enabledIndices[(pos + 1) % enabledIndices.length]!;
    } else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') {
      targetIndex = enabledIndices[(pos - 1 + enabledIndices.length) % enabledIndices.length]!;
    } else if (ev.key === 'Home') {
      targetIndex = enabledIndices[0]!;
    } else if (ev.key === 'End') {
      targetIndex = enabledIndices[enabledIndices.length - 1]!;
    }

    if (targetIndex !== null) {
      ev.preventDefault();
      const targetOpt = options[targetIndex];
      if (targetOpt && targetOpt.value !== value) {
        onChange(targetOpt.value);
      }
      buttonRefs.current[targetIndex]?.focus();
    }
  };

  return (
    <div
      role={role}
      aria-label={ariaLabel}
      style={{
        backgroundColor: 'var(--segment-track-bg)',
        borderColor: 'var(--segment-track-border)',
      }}
      className={`inline-flex items-center gap-1 rounded-xl border p-1 ${
        fullWidth ? 'flex w-full' : ''
      } ${scrollable ? 'atlas-scrollbar max-w-full overflow-x-auto' : ''} ${className}`}
    >
      {options.map((opt, index) => {
        const selected = opt.value === value;
        const itemDisabled = disabled || opt.disabled;
        const ariaSelectionProps =
          itemRole === 'radio'
            ? { 'aria-checked': selected }
            : { 'aria-selected': selected };

        return (
          <button
            key={opt.value}
            ref={(el) => {
              buttonRefs.current[index] = el;
            }}
            type="button"
            role={itemRole}
            tabIndex={selected ? 0 : -1}
            data-segmented-selected={selected ? 'true' : undefined}
            {...ariaSelectionProps}
            disabled={itemDisabled}
            title={opt.title}
            onKeyDown={(ev) => handleKeyDown(ev, index)}
            onClick={() => {
              if (!itemDisabled && opt.value !== value) {
                onChange(opt.value);
              }
            }}
            className={`atlas-focus-ring relative inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
              fullWidth ? 'flex-1' : ''
            } ${heightClass} ${
              selected
                ? 'bg-primary text-ink-primary shadow-(--shadow-tooltip)'
                : 'text-ink-secondary hover:bg-surface-cloud/55 hover:text-ink-primary'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
            {opt.countText && (
              <span
                className={`font-numeric rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none ${
                  selected
                    ? 'bg-surface-parchment/85 text-primary-deep'
                    : 'bg-surface-cloud/80 text-ink-secondary'
                }`}
              >
                {opt.countText}
              </span>
            )}
            {opt.hasUnseen && (
              <span
                aria-label="有新收录条目"
                className="pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full bg-danger ring-1 ring-surface-parchment"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

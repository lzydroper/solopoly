import { useCallback, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import {
  computeHoldProgress,
  IRREVERSIBLE_HOLD_MS,
  PRIMARY_DEBOUNCE_MS,
  shouldAllowDebouncedClick,
} from '../hudPolicies.ts';

export type AtlasButtonVariant = 'primary' | 'secondary' | 'danger';
export { IRREVERSIBLE_HOLD_MS, PRIMARY_DEBOUNCE_MS };

export interface AtlasButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  readonly variant?: AtlasButtonVariant;
  readonly onClick?: () => void;
  /** primary 变体防连点间隔（默认 250ms） */
  readonly debounceMs?: number;
  /** danger 变体不可逆操作长按确认时长（如 800ms）；不传则单击触发 */
  readonly holdToConfirmMs?: number;
  readonly holdHint?: string;
  readonly children: ReactNode;
}

/**
 * 标准羊皮纸三类按钮原语（DESIGN.md atlas-button-primary / secondary / danger）：
 * - primary: 250ms 防连点、鎏金底 + 深墨字（WCAG AA 5.2:1）
 * - secondary: 象牙云雾底 + 黄铜描边
 * - danger: 朱红底 + 反白字；支持 800ms 长按自左向右填充深墨进度条防误触
 */
export function AtlasButton({
  variant = 'primary',
  onClick,
  debounceMs = PRIMARY_DEBOUNCE_MS,
  holdToConfirmMs,
  holdHint,
  disabled = false,
  className = '',
  style,
  type = 'button',
  children,
  ...rest
}: AtlasButtonProps) {
  const [holdProgress, setHoldProgress] = useState(0);
  const lastClickRef = useRef<number>(0);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const holdTriggeredRef = useRef(false);

  const isHoldMode = typeof holdToConfirmMs === 'number' && holdToConfirmMs > 0;

  const cancelHold = useCallback(() => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    holdStartRef.current = null;
    setHoldProgress(0);
  }, []);

  useEffect(() => {
    if (disabled || !isHoldMode) {
      cancelHold();
    }
  }, [cancelHold, disabled, isHoldMode]);

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) {
        cancelAnimationFrame(holdRafRef.current);
      }
    };
  }, []);

  const triggerClick = () => {
    if (disabled || !onClick) return;
    if (variant === 'primary' && debounceMs > 0) {
      const now = Date.now();
      if (!shouldAllowDebouncedClick(lastClickRef.current, now, debounceMs)) {
        return;
      }
      lastClickRef.current = now;
    }
    onClick();
  };

  const startHold = () => {
    if (disabled || !isHoldMode || !holdToConfirmMs) return;
    cancelHold();
    holdTriggeredRef.current = false;
    holdStartRef.current = performance.now();

    const step = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const { progress, confirmed } = computeHoldProgress(elapsed, holdToConfirmMs);
      setHoldProgress(progress);
      if (confirmed) {
        holdTriggeredRef.current = true;
        cancelHold();
        onClick?.();
        return;
      }
      holdRafRef.current = requestAnimationFrame(step);
    };
    holdRafRef.current = requestAnimationFrame(step);
  };

  const hasCustomHorizontalPadding = /(?:^|\s)(?:px|p)-/.test(className);
  const paddingClass = hasCustomHorizontalPadding ? '' : 'px-4';

  const variantClasses =
    variant === 'danger'
      ? 'border-danger bg-danger text-ink-inverse enabled:hover:brightness-90'
      : variant === 'secondary'
        ? 'border-border-bronze bg-surface-cloud text-ink-primary enabled:hover:bg-surface-parchment-alt'
        : 'border-border-bronze bg-primary text-ink-primary enabled:hover:bg-primary-hover';

  return (
    <button
      {...rest}
      type={type}
      disabled={disabled}
      onClick={() => {
        if (isHoldMode) {
          if (holdTriggeredRef.current) {
            holdTriggeredRef.current = false;
          }
          return;
        }
        triggerClick();
      }}
      onPointerDown={(e) => {
        if (isHoldMode && !disabled && (e.pointerType !== 'mouse' || e.button === 0)) {
          if (typeof window !== 'undefined') {
            window.getSelection?.()?.removeAllRanges();
          }
          e.currentTarget.setPointerCapture?.(e.pointerId);
          startHold();
        }
        rest.onPointerDown?.(e);
      }}
      onContextMenu={(e) => {
        if (isHoldMode) {
          e.preventDefault();
        }
        rest.onContextMenu?.(e);
      }}
      onDragStart={(e) => {
        if (isHoldMode) {
          e.preventDefault();
        }
        rest.onDragStart?.(e);
      }}
      onPointerUp={(e) => {
        if (isHoldMode) {
          cancelHold();
        }
        rest.onPointerUp?.(e);
      }}
      onPointerCancel={(e) => {
        if (isHoldMode) {
          cancelHold();
        }
        rest.onPointerCancel?.(e);
      }}
      onPointerLeave={(e) => {
        if (isHoldMode) {
          cancelHold();
        }
        rest.onPointerLeave?.(e);
      }}
      onBlur={(e) => {
        if (isHoldMode) {
          cancelHold();
        }
        rest.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (isHoldMode && (e.key === ' ' || e.key === 'Enter') && !e.repeat && !disabled) {
          e.preventDefault();
          startHold();
        }
        rest.onKeyDown?.(e);
      }}
      onKeyUp={(e) => {
        if (isHoldMode && (e.key === ' ' || e.key === 'Enter')) {
          cancelHold();
        }
        rest.onKeyUp?.(e);
      }}
      aria-description={holdHint}
      style={
        isHoldMode
          ? {
              userSelect: 'none',
              WebkitUserSelect: 'none',
              WebkitTouchCallout: 'none',
              touchAction: 'none',
              ...style,
            }
          : style
      }
      className={`atlas-focus-ring relative inline-flex min-h-[44px] min-w-[44px] cursor-pointer select-none items-center justify-center overflow-hidden rounded-md border ${paddingClass} text-label transition-transform active:translate-y-px disabled:cursor-not-allowed disabled:border-border-hairline disabled:bg-surface-parchment-deep disabled:text-ink-muted disabled:opacity-45 ${isHoldMode ? 'touch-none [-webkit-touch-callout:none] [-webkit-user-select:none]' : ''} ${variantClasses} ${className}`}
    >
      {isHoldMode && holdProgress > 0 && (
        <span
          aria-hidden="true"
          style={{ width: `${Math.round(holdProgress * 100)}%` }}
          className="pointer-events-none absolute inset-y-0 left-0 bg-scrim-ink/55"
        />
      )}
      <span className="pointer-events-none relative z-10 inline-flex select-none items-center justify-center gap-1 whitespace-nowrap">
        {children}
        {isHoldMode && !disabled && (
          <span
            aria-hidden="true"
            className="shrink-0 whitespace-nowrap rounded border border-current/25 bg-black/15 px-1 py-0.5 text-[10px] font-medium leading-none opacity-85"
          >
            长按
          </span>
        )}
      </span>
    </button>
  );
}

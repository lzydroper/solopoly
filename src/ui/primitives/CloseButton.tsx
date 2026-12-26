import type { ButtonHTMLAttributes } from 'react';

export interface CloseButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  readonly ariaLabel?: string;
  readonly size?: 'sm' | 'md';
  /** 可选文字标签（如决策弹窗的「收起」），不传则显示统一精致 × 图标钮 */
  readonly label?: string;
}

/**
 * 全站唯一关闭 / 收起按钮原语（Apple / macOS 克制柔和圆角样式）。
 */
export function CloseButton({
  ariaLabel = '关闭',
  size = 'md',
  label,
  className = '',
  type = 'button',
  ...rest
}: CloseButtonProps) {
  const sizeClass = label
    ? size === 'sm'
      ? 'h-8 px-2.5 text-caption'
      : 'h-9 px-3 text-caption'
    : size === 'sm'
      ? 'h-7 w-7'
      : 'h-9 w-9';

  return (
    <button
      {...rest}
      type={type}
      aria-label={ariaLabel}
      className={`atlas-focus-ring inline-flex shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-border-hairline/75 bg-surface-cloud/85 font-medium text-ink-secondary transition-colors hover:border-border-bronze/75 hover:bg-surface-parchment-alt hover:text-ink-primary active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${className}`}
    >
      {label ? (
        <span className="whitespace-nowrap">{label}</span>
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          width={size === 'sm' ? 12 : 14}
          height={size === 'sm' ? 12 : 14}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
        >
          <path d="M4 4l8 8M12 4l-8 8" />
        </svg>
      )}
    </button>
  );
}

import { memo } from 'react';
import { getAtlasSvgMarkup, type AtlasIconId } from '../../assets/svg/index.ts';

export interface AtlasIconProps {
  readonly id: AtlasIconId;
  readonly size?: number;
  readonly label?: string;
  readonly className?: string;
}

/**
 * 统一手绘矢量 SVG 图标组件（零外部 CDN、零原生系统 Emoji）。
 * 所有 SVG 均来自编译期静态打包的 src/assets/svg/*.svg（2px #3A2B1F 复古墨线 + 水彩填色）。
 * 使用 React.memo 避免高频状态刷新时重复解析并重建内联 SVG DOM。
 */
export const AtlasIcon = memo(function AtlasIcon({
  id,
  size = 20,
  label,
  className = '',
}: AtlasIconProps) {
  const markup = getAtlasSvgMarkup(id);

  return (
    <span
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ width: size, height: size }}
      className={`inline-flex shrink-0 items-center justify-center [&>svg]:h-full [&>svg]:w-full ${className}`}
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
});

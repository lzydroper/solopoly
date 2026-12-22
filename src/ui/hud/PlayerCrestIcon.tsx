import { getPlayerColorCss, getPlayerCrestId } from '../../config/aiProfiles.ts';
import type { PlayerId } from '../../types/ids.ts';

interface PlayerCrestIconProps {
  readonly playerId: PlayerId;
  readonly size?: number;
  readonly className?: string;
}

const INK_STROKE = '#3A2B1F';

/**
 * 6 位玩家色盲安全手绘矢量纹章（统一 2px 复古墨线 #3A2B1F，零原生系统 Emoji）。
 * 形态映射：人类=八角罗盘、赤焰=锯齿火焰、星穹=环状星盘、翡翠=菱形切面、深渊=尖耳狐面、沧澜=船锚双钩。
 */
export function PlayerCrestIcon({
  playerId,
  size = 20,
  className = '',
}: PlayerCrestIconProps) {
  const crest = getPlayerCrestId(playerId);
  const fill = getPlayerColorCss(playerId);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {crest === 'compass' && (
        <>
          <circle cx="12" cy="12" r="9.5" fill={fill} stroke={INK_STROKE} strokeWidth="2" />
          <polygon
            points="12,4.5 14.4,9.6 19.5,12 14.4,14.4 12,19.5 9.6,14.4 4.5,12 9.6,9.6"
            fill="#FFFDF7"
            stroke={INK_STROKE}
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
        </>
      )}
      {crest === 'flame' && (
        <path
          d="M12.5 2.5C14.8 6 18.5 8.2 18.5 13.3C18.5 17.5 15.6 20.8 12 20.8C8.4 20.8 5.5 17.5 5.5 13.5C5.5 10.6 7.1 8.4 8.7 6.8C8.8 9.2 10.1 10.3 10.6 10.3C10.5 7.4 11.1 4.6 12.5 2.5Z"
          fill={fill}
          stroke={INK_STROKE}
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      {crest === 'astrolabe' && (
        <>
          <circle cx="12" cy="12" r="8.8" fill={fill} stroke={INK_STROKE} strokeWidth="2" />
          <ellipse cx="12" cy="12" rx="8.8" ry="3.8" stroke="#FFFDF7" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="2.6" fill="#FFFDF7" stroke={INK_STROKE} strokeWidth="1.5" />
        </>
      )}
      {crest === 'gem' && (
        <>
          <polygon
            points="12,2.8 20.2,10.5 12,21.2 3.8,10.5"
            fill={fill}
            stroke={INK_STROKE}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <polyline
            points="3.8,10.5 12,12.2 20.2,10.5"
            stroke="#FFFDF7"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <line x1="12" y1="2.8" x2="12" y2="21.2" stroke="#FFFDF7" strokeWidth="1.4" />
        </>
      )}
      {crest === 'fox' && (
        <>
          <polygon
            points="4.2,4.5 9.5,8.8 14.5,8.8 19.8,4.5 18.6,14.2 12,20.5 5.4,14.2"
            fill={fill}
            stroke={INK_STROKE}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="9.2" cy="13.2" r="1.3" fill="#FFFDF7" />
          <circle cx="14.8" cy="13.2" r="1.3" fill="#FFFDF7" />
        </>
      )}
      {crest === 'anchor' && (
        <>
          <circle cx="12" cy="6.2" r="2.6" fill={fill} stroke={INK_STROKE} strokeWidth="2" />
          <line
            x1="12"
            y1="8.8"
            x2="12"
            y2="19.8"
            stroke={INK_STROKE}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="7.5"
            y1="11.5"
            x2="16.5"
            y2="11.5"
            stroke={INK_STROKE}
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M5.2 15.2C6.4 18.6 9.1 20.2 12 20.2C14.9 20.2 17.6 18.6 18.8 15.2"
            stroke={fill}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          <path
            d="M5.2 15.2C6.4 18.6 9.1 20.2 12 20.2C14.9 20.2 17.6 18.6 18.8 15.2"
            stroke={INK_STROKE}
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      )}
    </svg>
  );
}

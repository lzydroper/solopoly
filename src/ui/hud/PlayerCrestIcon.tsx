import { getPlayerCrestIconId } from '../../assets/svg/index.ts';
import type { PlayerId } from '../../types/ids.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';

interface PlayerCrestIconProps {
  readonly playerId: PlayerId;
  readonly playerOrder?: readonly PlayerId[];
  readonly size?: number;
  readonly className?: string;
}

/**
 * 6 位玩家色盲安全手绘矢量纹章（委托统一 AtlasIcon 资产管线，2px #3A2B1F 墨线，零原生系统 Emoji）。
 * 形态映射：人类=八角罗盘、赤焰=锯齿火焰、星穹=环状星盘、翡翠=菱形切面、深渊=尖耳狐面、沧澜=船锚双钩。
 */
export function PlayerCrestIcon({
  playerId,
  playerOrder,
  size = 20,
  className = '',
}: PlayerCrestIconProps) {
  return (
    <AtlasIcon
      id={getPlayerCrestIconId(playerId, playerOrder)}
      size={size}
      className={className}
    />
  );
}

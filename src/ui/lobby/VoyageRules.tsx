import {
  COMMISSION_COST, COMMISSION_CRYSTAL, COMMISSION_TIMBER, CONTEST_PERIOD, CONTEST_REWARD,
  HUNT_REWARD, HUNT_THRESHOLD, TIDE_DURATION, TIDE_PERIOD, VOYAGE_MODES, VOYAGE_NAMES, type VoyageMode,
} from '../../config/voyage.ts';
import { SegmentedControl } from '../primitives/SegmentedControl.tsx';

const modes = VOYAGE_MODES.map(value => ({ value, label: VOYAGE_NAMES[value] }));

export function VoyageRules({ value = 'classic', disabled, onChange }: {
  value?: VoyageMode;
  disabled?: boolean;
  onChange: (mode: VoyageMode) => void;
}) {
  return (
    <div className="space-y-1.5 text-caption text-ink-secondary">
      <span className="font-bold">航海规则</span>
      <SegmentedControl<VoyageMode>
        ariaLabel="航海规则" role="radiogroup" fullWidth size="sm"
        disabled={disabled} value={value} onChange={onChange} options={modes}
      />
      {value !== 'classic' && (
        <div className="space-y-1 leading-relaxed">
          <p>每 {TIDE_PERIOD[value]} 轮开通潮汐航线，持续 {TIDE_DURATION} 轮。{value === 'storm' && '天气加速轮换。'}
            每 {CONTEST_PERIOD} 轮末持有指定未抵押地块得 {CONTEST_REWARD} 建材。</p>
          <p>只带委托指定的两枚印章回港，可用 {COMMISSION_COST} 金币换 {COMMISSION_TIMBER} 建材或 {COMMISSION_CRYSTAL} 秘晶。点击印章查看目标和更改奖励。</p>
          <p>双胜利模式下，强买达到金币目标 {HUNT_THRESHOLD * 100}% 的首富领地得 {HUNT_REWARD} 建材，每轮全场限一次。</p>
        </div>
      )}
    </div>
  );
}

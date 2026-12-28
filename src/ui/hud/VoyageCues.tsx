import { useEffect, useState, type CSSProperties } from 'react';
import { getStampIconId } from '../../assets/svg/index.ts';
import { OUTER_ISLAND_IDS, VAULT_LEVEL_NAMES } from '../../config/entities.ts';
import type { DomainEvent } from '../../engine/events.ts';
import { runtimeBus } from '../../runtime/eventBus.ts';
import { useGameStore } from '../../state/gameStore.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { voyageDialogue } from './voyageDialogue.ts';

const faces = [
  { x: 0, y: 0, dots: [4] },
  { x: 0, y: 90, dots: [0, 8] },
  { x: 90, y: 0, dots: [0, 4, 8] },
  { x: -90, y: 0, dots: [0, 2, 6, 8] },
  { x: 0, y: -90, dots: [0, 2, 4, 6, 8] },
  { x: 0, y: 180, dots: [0, 2, 3, 5, 6, 8] },
] as const;

// 仅表现层翻滚，最终朝向严格取引擎点数。相对两面点数和为七。
function Die({ value, opponent = false, right = false }: { value: number; opponent?: boolean; right?: boolean }) {
  const face = faces[value - 1];
  if (!face) return null;
  const vars = {
    '--die-x': -face.x + 'deg',
    '--die-y': -face.y + 'deg',
    '--die-entry': right ? '38px' : '-38px',
    '--die-spin': right ? '-270deg' : '270deg',
  } as CSSProperties;
  return (
    <span className="voyage-die" role="img" aria-label={value + ' 点'} style={vars} data-opponent={opponent}>
      <span className="voyage-cube">
        {faces.map(({ x, y, dots }, i) => (
          <svg key={i} viewBox="0 0 36 36" aria-hidden="true" className="voyage-face"
            style={{ transform: `rotateX(${x}deg) rotateY(${y}deg) translateZ(17.8px)` }}>
            {dots.map(k => (
              <circle key={k} cx={9 + k % 3 * 9} cy={9 + Math.floor(k / 3) * 9}
                r={i === 0 ? 5.5 : 3.3} fill={i === 0 ? '#b72022' : '#202b42'} />
            ))}
          </svg>
        ))}
      </span>
    </span>
  );
}

type Cue = Extract<DomainEvent, {
  type: 'dice:rolled' | 'robot:duelResolved' | 'vault:promoted' | 'harbor:settled' | 'property:evolved';
}>;

function Vault({ level }: { level: number }) {
  return (
    <span className="voyage-vault flex items-center justify-center gap-1.5 text-primary-deep">
      <AtlasIcon id="badge_vault" size={23} />
      宝库晋升 · {VAULT_LEVEL_NAMES[level]}
    </span>
  );
}

function CueContent({ cue }: { cue: Cue }) {
  switch (cue.type) {
    case 'dice:rolled':
      return <>
        {cue.values.map((v, i) => <Die key={i} value={v} right={i === 1} />)}
        {cue.values.length > 1 && <span className="voyage-result">{cue.total} 步</span>}
      </>;
    case 'robot:duelResolved':
      return (
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center gap-3">
            <Die value={cue.challengerRoll} />
            <AtlasIcon id="item_rps_robot" size={28} />
            <Die value={cue.robotRoll} opponent right />
          </div>
          <span className="voyage-result text-caption">
            {cue.challengerRoll === cue.robotRoll && '平点判负 · '}
            {cue.won ? '击破机器人' : cue.reversed ? '挑战失败 · 折返' : '挑战失败'}
            {cue.penaltyGold > 0 && ' · −' + cue.penaltyGold + ' 金币'}
          </span>
        </div>
      );
    case 'property:evolved':
      return <>{cue.branch === 'fortress' ? '要塞落成' : '奇观落成'} · Lv.4</>;
    case 'vault:promoted':
      return <Vault level={cue.toLevel} />;
    case 'harbor:settled':
      return (
        <div className="flex flex-col items-center gap-1.5">
          {cue.stamps === 5 && (
            <div aria-label="五岛印章" className="flex gap-1">
              {OUTER_ISLAND_IDS.map((id, i) => (
                <span key={id} className="voyage-seal flex items-center justify-center rounded-full border border-primary bg-surface-cloud p-1"
                  style={{ animationDelay: i * 58 + 'ms' }}>
                  <AtlasIcon id={getStampIconId(id)} size={26} />
                </span>
              ))}
            </div>
          )}
          <span className="text-title">
            {cue.stamps === 5 ? '满印归航' : cue.commission ? '委托交付' : cue.stamps + ' 章回港'}
          </span>
          <span className="font-numeric-badge flex flex-wrap items-center justify-center gap-2">
            <AtlasIcon id="badge_gold" size={17} />+{cue.goldEarned.toLocaleString('en-US')}
            {cue.timberEarned > 0 && <><AtlasIcon id="badge_timber" size={16} />+{cue.timberEarned}</>}
            {cue.crystalEarned > 0 && <><AtlasIcon id="badge_crystal" size={16} />+{cue.crystalEarned}</>}
          </span>
          {cue.newVaultLevel && <Vault level={cue.newVaultLevel} />}
        </div>
      );
  }
}

export function VoyageCues() {
  const [frame, setFrame] = useState<{ cue: Cue; sequence: number } | null>(null);
  const crisis = useGameStore(s =>
    s.gameState.turn >= s.config.balance.pressureModes[s.gameState.options.pressureMode].crisisStartTurn,
  );
  useEffect(() => {
    let timer: number | undefined;
    let lastLine = -10;
    let sequence = 0;
    let current: Cue | null = null;
    const clear = () => {
      window.clearTimeout(timer);
      current = null;
      setFrame(null);
    };
    const offReset = runtimeBus.on('board:reset', () => { lastLine = -10; clear(); });
    const off = runtimeBus.on('board:cue', ev => {
      const { gameState } = useGameStore.getState();
      const line = voyageDialogue(gameState, ev, lastLine);
      if (line) {
        lastLine = gameState.turn;
        runtimeBus.emit('board:signal', line);
      }
      if (ev.type !== 'dice:rolled' && ev.type !== 'robot:duelResolved' && ev.type !== 'vault:promoted' &&
          ev.type !== 'property:evolved' && !(ev.type === 'harbor:settled' && (ev.stamps >= 3 || ev.commission))) return;
      // 晋升与同一次回港合并展示，避免 500ms 后覆盖刚盖完的五枚印章。
      if (ev.type === 'vault:promoted' && current?.type === 'harbor:settled' &&
          ev.playerId === current.playerId && ev.toLevel === current.newVaultLevel) return;
      window.clearTimeout(timer);
      current = ev;
      setFrame({ cue: ev, sequence: ++sequence });
      timer = window.setTimeout(clear, ev.type === 'dice:rolled' ? 500 : ev.type === 'harbor:settled' ? 1650 : 1150);
    });
    return () => { off(); offReset(); window.clearTimeout(timer); };
  }, []);
  return <>
    {crisis && <div aria-hidden="true" className="voyage-crisis pointer-events-none fixed inset-0 z-10" />}
    {frame && (
      <div className="pointer-events-none fixed inset-x-0 top-[24%] z-20 flex justify-center" role="status">
        <div key={frame.sequence} data-voyage-cue={frame.cue.type}
          className="atlas-glass-panel flex max-w-[92vw] items-center gap-2 rounded-2xl border border-primary px-4 py-2 font-bold text-primary-deep">
          <CueContent cue={frame.cue} />
        </div>
      </div>
    )}
  </>;
}

import { useMemo, useState } from 'react';
import type { GameState } from '../../engine/state.ts';
import { AtlasIcon } from '../primitives/AtlasIcon.tsx';
import { saveVoyageTicket } from './saveVoyageTicket.ts';
import { voyageReport } from './voyageReport.ts';

interface TicketProps {
  state: GameState;
  viewer: string;
  result: string;
}

export function VoyageTicket({ state, viewer, result }: TicketProps) {
  const report = useMemo(() => voyageReport(state, viewer, result), [state, viewer, result]);
  const [picked, pick] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const { rows, seats, moments, peak } = report;
  const index = Math.min(picked ?? rows.length - 1, rows.length - 1);
  const selected = rows[index]!;
  const x = (i: number) => 6 + i * 288 / Math.max(1, rows.length - 1);
  const y = (cash: number) => 86 - 78 * Math.max(0, cash) / peak;
  const exportTicket = async () => {
    setFailed(false);
    try {
      await saveVoyageTicket(report);
    } catch {
      setFailed(true);
    }
  };
  return (
    <section aria-label="航海纪念票" className="mt-4 rounded-2xl border border-dashed border-primary bg-surface-parchment p-3 text-caption text-ink-primary">
      <div className="flex items-center justify-center gap-2 font-semibold tracking-widest text-primary-deep">
        <AtlasIcon id="relic_junction_compass" size={22} />航海纪念票
      </div>
      <h3 className="mt-1 break-all text-title font-bold">{report.name} · {report.title}</h3>
      <p className="mt-1 break-all text-ink-secondary">{report.map} · {report.rules}</p>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {report.stats.map(([label, amount]) => (
          <div className="rounded-lg bg-surface-cloud py-1" key={label}>
            <p className="text-[11px] text-ink-secondary">{label}</p>
            <strong className="font-numeric-badge">{amount.toLocaleString('en-US')}</strong>
          </div>
        ))}
      </div>
      {report.expanded && (
        <p className="mt-2">交付委托 {report.orders} · 守住争夺地 {report.contests} · 完成悬赏 {report.hunts}</p>
      )}
      <div className="mt-3 rounded-xl bg-surface-cloud p-2 text-left">
        <div className="flex justify-between gap-2">
          <strong>金币走势 · 第 {selected.turn} 轮</strong>
          <span className="text-ink-secondary">峰值 {peak.toLocaleString('en-US')}</span>
        </div>
        <svg viewBox="0 0 300 94" role="img" aria-label="各席位每轮金币余额" className="mt-2 w-full rounded-lg bg-[#fff4d9]">
          {[8, 47, 86].map(v => <path key={v} d={`M6 ${v}h288`} stroke="#493017" opacity=".15" />)}
          {moments.map(m => {
            const i = rows.findIndex(row => row.turn === m.turn);
            return i < 0 ? null : <path key={m.caption} d={`M${x(i)} 5v84`} stroke="#a86a17" strokeDasharray="3 3" />;
          })}
          <path d={`M${x(index)} 4v86`} stroke="#403426" />
          {seats.map(({ id, color }, j) => (
            <g key={id} stroke={color}>
              <polyline points={rows.map((row, i) => x(i) + ',' + y(row.cash[j] ?? 0)).join(' ')}
                strokeWidth={id === viewer ? 3 : 1.6} fill="none" strokeLinejoin="round" />
              <circle cx={x(index)} cy={y(selected.cash[j] ?? 0)} r="3" fill="white" />
            </g>
          ))}
        </svg>
        {rows.length > 1 && (
          <input type="range" min={0} max={rows.length - 1} value={index} aria-label="回看轮次"
            aria-valuetext={'第 ' + selected.turn + ' 轮'}
            onChange={ev => pick(Number(ev.target.value))} className="h-11 w-full accent-primary" />
        )}
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {seats.map(({ id, color, name }, j) => (
            <span key={id} className="break-all border-l-4 pl-1" style={{ borderColor: color }}>
              {name} {selected.cash[j]?.toLocaleString('en-US')}
            </span>
          ))}
        </div>
      </div>
      {moments.length > 0 && (
        <div className="mt-3 text-left">
          <strong>本局名场面</strong>
          {moments.map(m => {
            const i = rows.findIndex(row => row.turn === m.turn);
            return (
              <button key={m.caption} type="button" disabled={i < 0} aria-pressed={index === i}
                onClick={() => pick(i)}
                className="atlas-focus-ring mt-1 block min-h-11 w-full cursor-pointer rounded-lg border border-border-hairline px-2 py-1 text-left aria-pressed:border-primary disabled:cursor-default">
                <span className="font-bold text-primary-deep">第 {m.turn} 轮 · {m.caption}</span>
                <span className="block break-all">{m.detail}</span>
              </button>
            );
          })}
        </div>
      )}
      {rows[0]!.turn > 1 && <p className="mt-2 text-ink-secondary">曲线从第 {rows[0]!.turn} 轮起，仅显示已记录的数据。</p>}
      <button type="button" onClick={exportTicket}
        className="atlas-focus-ring mt-3 min-h-11 w-full cursor-pointer rounded-xl border border-border-bronze bg-surface-cloud font-bold text-primary-deep">
        保存纪念票图片
      </button>
      {failed && <p role="alert">图片保存失败，可以截屏保留本局战绩。</p>}
    </section>
  );
}

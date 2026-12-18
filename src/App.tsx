import { BGM_PLAYLIST } from './config/bgmPlaylist.ts';
import { DEFAULT_BALANCE_CONFIG } from './config/balance.ts';
import { APP_COPY } from './config/copyTemplates.ts';

export function App() {
  const defaultGoal = DEFAULT_BALANCE_CONFIG.defaultCashGoal;
  const startingCash = DEFAULT_BALANCE_CONFIG.humanStartingResources.cash;

  return (
    <main className="safe-pad-top safe-pad-bottom flex h-full w-full items-center justify-center bg-surface-sky px-4 text-ink-primary">
      <section className="w-full max-w-lg rounded-xl border border-border-bronze bg-surface-parchment p-6 shadow-(--shadow-modal)">
        <div className="border-b border-border-hairline pb-4">
          <h1 className="text-display text-ink-primary">{APP_COPY.gameTitle}</h1>
          <p className="mt-1 text-title text-primary-deep">{APP_COPY.gameSubtitle}</p>
        </div>

        <p className="mt-4 text-body text-ink-secondary">{APP_COPY.scaffoldReadyNote}</p>

        <dl className="mt-5 grid grid-cols-3 gap-3 rounded-lg border border-border-hairline bg-surface-cloud p-4">
          <div>
            <dt className="text-caption text-ink-muted">初始资金</dt>
            <dd className="font-numeric-hud mt-1 text-ink-primary">{startingCash.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">默认目标</dt>
            <dd className="font-numeric-hud mt-1 text-primary-deep">{defaultGoal.toLocaleString('en-US')}</dd>
          </div>
          <div>
            <dt className="text-caption text-ink-muted">BGM 曲目</dt>
            <dd className="font-numeric-hud mt-1 text-crystal">{BGM_PLAYLIST.length}</dd>
          </div>
        </dl>

        <div className="mt-5 flex flex-wrap gap-2">
          {BGM_PLAYLIST.map((track) => (
            <span
              key={track.id}
              className="rounded-full border border-border-hairline bg-surface-parchment-alt px-3 py-1 text-caption text-ink-secondary"
            >
              {track.title}
            </span>
          ))}
        </div>
      </section>
    </main>
  );
}

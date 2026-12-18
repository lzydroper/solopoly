import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '../../utils/logger.ts';

interface Props {
  readonly children: ReactNode;
}

interface State {
  readonly hasError: boolean;
  readonly message: string;
}

/**
 * 顶层致命异常兜底边界（禁止将业务拒绝 throw 到此处）。
 */
export class AppErrorBoundary extends Component<Props, State> {
  override state: State = {
    hasError: false,
    message: '',
  };

  static getDerivedStateFromError(error: unknown): State {
    const raw =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : error !== null && error !== undefined
            ? String(error)
            : '';
    const message = raw.trim() || '未知渲染错误';
    return {
      hasError: true,
      message,
    };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error('ui', 'Uncaught render error in AppErrorBoundary', {
      message: error.message,
      componentStack: info.componentStack,
    });
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  override render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <main className="safe-pad-top safe-pad-bottom safe-pad-left safe-pad-right flex h-full w-full items-center justify-center overflow-y-auto bg-surface-sky p-4 text-ink-primary">
        <section className="w-full max-w-md rounded-xl border border-border-bronze bg-surface-parchment p-6 shadow-(--shadow-modal)">
          <h1 className="text-heading text-danger">航海图渲染中断</h1>
          <p className="mt-3 text-body text-ink-secondary">
            检测到未捕获的界面异常，请刷新页面以重新载入航海日志。
          </p>
          <p className="mt-2 max-h-40 overflow-y-auto break-words rounded-md border border-border-hairline bg-surface-cloud px-3 py-2 text-caption text-ink-muted">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="atlas-focus-ring mt-5 min-h-[44px] w-full cursor-pointer rounded-md border border-border-bronze bg-primary px-5 text-label text-ink-primary transition-colors hover:bg-primary-hover"
          >
            重新载入
          </button>
        </section>
      </main>
    );
  }
}

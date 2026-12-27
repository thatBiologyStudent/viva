import type { ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { href } from '../../route';

export function Page({ title, back, actions, children, narrow, footer }: { title: ReactNode; back?: string[]; actions?: ReactNode; children: ReactNode; narrow?: boolean; footer?: ReactNode }) {
  const width = narrow ? 'max-w-3xl' : 'max-w-4xl';
  const bar = narrow ? 'bar-3xl' : 'bar-4xl';
  return (
    <div className="flex h-dvh flex-col pt-[env(safe-area-inset-top)]">
      <header data-tauri-drag-region="deep" className="bar shrink-0 border-b border-line bg-paper select-none">
        <div className={`mx-auto bar-inner flex min-h-14 items-center gap-1 ${bar} ${width}`}>
          {back && (
            <a href={href(back)} aria-label="Back" className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted hover:bg-raised hover:text-ink">
              <ArrowLeft size={22} />
            </a>
          )}
          <h1 className={`min-w-0 flex-1 truncate text-lg ${back ? '' : 'pl-2'}`}>{title}</h1>
          {actions}
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto">
        <div className={`mx-auto px-4 py-6 ${width}`}>{children}</div>
      </main>
      {footer && (
        <footer className="shrink-0 border-t border-line bg-paper pb-[env(safe-area-inset-bottom)]">
          <div className={`mx-auto flex flex-wrap items-center justify-end gap-2 px-4 py-3 ${width}`}>{footer}</div>
        </footer>
      )}
    </div>
  );
}

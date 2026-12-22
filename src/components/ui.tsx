import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { cx } from '@/lib/utils';
import type { QuestionStatus } from '@/types';

export function Card({ className, children, as: As = 'section', ...rest }: { className?: string; children: ReactNode; as?: 'section' | 'div' | 'article' } & Record<string, unknown>) {
  return <As className={cx('glass p-4 sm:p-5', className)} {...rest}>{children}</As>;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-accent-on-bg">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export type Tone = 'accent' | 'success' | 'danger' | 'warning' | 'violet' | 'cyan';
const ORB: Record<Tone, string> = { accent: '', success: 'icon-orb-success', danger: 'icon-orb-danger', warning: 'icon-orb-warning', violet: 'icon-orb-violet', cyan: 'icon-orb-cyan' };

/** Gradient, softly glowing icon container. */
export function IconOrb({ tone = 'accent', small = false, children, className }: { tone?: Tone; small?: boolean; children: ReactNode; className?: string }) {
  return <div className={cx('icon-orb', ORB[tone], small && 'icon-orb-sm', className)} aria-hidden>{children}</div>;
}

export function Stat({ label, value, hint, icon, tone = 'accent' }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode; tone?: Tone }) {
  return (
    <div className="glass glass-interactive flex items-start gap-3 p-4">
      {icon && <IconOrb tone={tone}>{icon}</IconOrb>}
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-muted">{label}</div>
        <div className="mt-0.5 truncate font-display text-[1.35rem] font-extrabold tracking-tight">{value}</div>
        {hint && <div className="mt-0.5 text-xs text-faint">{hint}</div>}
      </div>
    </div>
  );
}

export function ProgressBar({ value, label, className }: { value: number; label?: string; className?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cx('progress', className)} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <span style={{ width: `${v}%` }} />
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon?: ReactNode; title: ReactNode; body?: ReactNode; action?: ReactNode }) {
  return (
    <div className="glass-soft flex flex-col items-center gap-2 px-6 py-10 text-center">
      {icon && <div className="mb-1 text-accent" aria-hidden>{icon}</div>}
      <div className="font-semibold">{title}</div>
      {body && <div className="max-w-md text-sm text-muted">{body}</div>}
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

export function KyleAvatar({ size = 40, className, ring = true }: { size?: number; className?: string; ring?: boolean }) {
  const src = size > 160 ? '/himmel/himmel-640.webp' : size > 64 ? '/himmel/himmel-256.webp' : '/himmel/himmel-128.webp';
  return (
    <img
      src={src}
      width={size}
      height={size}
      alt="HIMMEL, your AI study companion"
      className={cx('himmel-disc shrink-0 rounded-full object-cover', ring && 'ring-2 ring-accent/50 shadow-[var(--shadow-glow)]', className)}
      style={{ width: size, height: size, aspectRatio: '1 / 1' }}
      decoding="async"
    />
  );
}

export function StatusBadge({ status }: { status: QuestionStatus }) {
  const map: Record<QuestionStatus, { cls: string; label: string }> = {
    VERIFIED: { cls: 'chip-success', label: 'Human-verified' },
    AI_GENERATED: { cls: '', label: 'AI-authored · cross-checked' },
    REVIEW_REQUIRED: { cls: 'chip-warning', label: 'Review required' },
    DRAFT: { cls: 'chip-muted', label: 'Draft' },
    REJECTED: { cls: 'chip-danger', label: 'Rejected' },
  };
  const m = map[status];
  return <span className={cx('chip', m.cls)}>{m.label}</span>;
}

/* ---------- Dialog ---------- */

export function Dialog({ open, onClose, title, children, footer, size = 'md', dismissible = true }: {
  open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg'; dismissible?: boolean;
}) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);
  // Callers pass a new onClose on every render (each letter typed in a form). Only opening and
  // closing may move the focus, so the effect below reads it from here instead of depending on it.
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    lastFocus.current = document.activeElement;
    const t = setTimeout(() => {
      const p = panelRef.current;
      if (p?.contains(document.activeElement)) return;
      (p?.querySelector<HTMLElement>('[data-autofocus]') ?? p?.querySelector<HTMLElement>('button, [href], input, select, textarea'))?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && dismissible) close.current();
      if (e.key === 'Tab' && panelRef.current) {
        const f = panelRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])');
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      (lastFocus.current as HTMLElement | null)?.focus?.();
    };
  }, [open, dismissible]);

  const width = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-3xl' }[size];
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={dismissible ? onClose : undefined} aria-hidden />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cx('glass-strong relative flex max-h-[92dvh] w-full flex-col rounded-b-none sm:rounded-b-[1.25rem]', width)}
            initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }} transition={{ duration: 0.2 }}
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
              <h2 id={titleId} className="section-title">{title}</h2>
              {dismissible && (
                <button className="btn btn-ghost btn-icon -mr-2" onClick={onClose} aria-label="Close dialog"><X size={18} /></button>
              )}
            </div>
            <div className="overflow-y-auto px-5 py-4">{children}</div>
            {footer && <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export function useConfirm() {
  const [state, setState] = useState<{ title: string; body: ReactNode; confirmLabel: string; danger: boolean; resolve: (v: boolean) => void } | null>(null);
  const confirm = useCallback((opts: { title: string; body: ReactNode; confirmLabel?: string; danger?: boolean }) =>
    new Promise<boolean>((resolve) => setState({ confirmLabel: 'Confirm', danger: false, ...opts, resolve })), []);
  const close = (v: boolean) => { state?.resolve(v); setState(null); };
  const node = (
    <Dialog open={!!state} onClose={() => close(false)} title={state?.title ?? ''} size="sm"
      footer={<>
        <button className="btn" onClick={() => close(false)}>Cancel</button>
        <button className={cx('btn', state?.danger ? 'btn-danger' : 'btn-primary')} onClick={() => close(true)} data-autofocus>{state?.confirmLabel}</button>
      </>}>
      <div className="text-sm text-muted">{state?.body}</div>
    </Dialog>
  );
  return { confirm, confirmNode: node };
}

/* ---------- Toasts ---------- */

type ToastTone = 'info' | 'success' | 'error';
interface Toast { id: number; message: ReactNode; tone: ToastTone }
const ToastCtx = createContext<(message: ReactNode, tone?: ToastTone) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: ReactNode, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 4000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-[90] flex flex-col items-center gap-2 px-3 md:bottom-6" role="status" aria-live="polite">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div key={t.id} data-testid="toast" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
              className="glass-strong pointer-events-auto flex max-w-md items-start gap-2 px-4 py-3 text-sm">
              {t.tone === 'success' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-success" /> : t.tone === 'error' ? <AlertTriangle size={18} className="mt-0.5 shrink-0 text-danger" /> : <Info size={18} className="mt-0.5 shrink-0 text-accent" />}
              <div>{t.message}</div>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

/* ---------- Tabs ---------- */

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: ReactNode }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="glass-soft scrollbar-thin mb-4 flex gap-1 overflow-x-auto p-1">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx('btn btn-sm shrink-0 border-transparent', value === t.id ? 'nav-active text-white' : 'btn-ghost text-muted')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/**
 * A whole-number box that lets the number be cleared and retyped. What is typed is kept as typed
 * until it is a valid number; an empty box goes back to the last value when it is left.
 */
export function NumberField({ value, onChange, min, max, className = 'input', ...rest }: { value: number; onChange: (n: number) => void; min: number; max: number } &
  Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'min' | 'max' | 'type'>) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input {...rest} type="number" inputMode="numeric" min={min} max={max} className={className} value={draft ?? value}
      onChange={(e) => {
        const n = Math.floor(Number(e.target.value));
        if (e.target.value === '' || !Number.isFinite(n) || n < min) { setDraft(e.target.value); return; }
        const v = Math.min(max, n);
        setDraft(String(v));
        onChange(v);
      }}
      onBlur={() => { if (draft) { const n = Math.floor(Number(draft)); if (Number.isFinite(n) && n < min) onChange(min); } setDraft(null); }} />
  );
}

export function Toggle({ checked, onChange, label, description, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: ReactNode; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4 py-2">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-semibold">{label}</label>
        {description && <div className="text-xs text-muted">{description}</div>}
      </div>
      <button id={id} role="switch" aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)}
        className={cx('relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-50', checked ? 'nav-active border-transparent' : 'border-line-strong bg-[var(--border-strong)]')}>
        <span className={cx('absolute top-0.5 h-5.5 w-5.5 rounded-full bg-white shadow transition-all', checked ? 'left-[1.45rem]' : 'left-0.5')} style={{ width: '1.375rem', height: '1.375rem' }} />
      </button>
    </div>
  );
}

export function Spinner({ size = 18, label = 'Loading' }: { size?: number; label?: string }) {
  return (
    <span role="status" aria-label={label} className="inline-block animate-spin rounded-full border-2 border-current border-t-transparent" style={{ width: size, height: size }} />
  );
}

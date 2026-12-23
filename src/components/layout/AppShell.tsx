import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Menu, Moon, Sun, Monitor, WifiOff, Wifi } from 'lucide-react';
import { NAV, MOBILE_PRIMARY, type NavItem } from './nav';
import { useApp } from '@/state/AppState';
import { Dialog, KyleAvatar } from '@/components/ui';
import { TUTOR_MODE_LABEL, useKyleStatus } from '@/ai/status';
import { APP } from '@/db/defaults';
import { cx } from '@/lib/utils';
import { useAppViewport } from '@/lib/viewport';
import type { ThemePref } from '@/types';
import { kyleSpeech } from '@/kyle/speech/controller';
import { GREETING_SOURCE } from '@/components/WelcomeGreeting';
import { useKyleSpeechSettings } from '@/kyle/speech/useKyleSpeech';

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <img src="/icons/icon-96.png" srcSet="/icons/icon-96.png 1x, /icons/icon-144.png 1.5x, /icons/icon-192.png 2x" alt="" width={40} height={40} className="h-10 w-10 shrink-0 drop-shadow-[0_6px_16px_rgba(99,102,241,0.6)]" />
      {!compact && (
        <div className="min-w-0 leading-tight">
          <div className="font-display text-[1.1rem] font-extrabold tracking-tight text-gradient">{APP.name}</div>
          <div className="truncate text-[0.7rem] font-medium text-muted">{APP.subtitle}</div>
        </div>
      )}
    </div>
  );
}

/** Luminous active-item pill; `layoutId` makes it glide between items in the same navigation. */
function ActivePill({ layoutId, className }: { layoutId?: string; className?: string }) {
  return (
    <motion.span
      layoutId={layoutId}
      className={cx('nav-active absolute inset-0 -z-10', className ?? 'rounded-xl')}
      transition={{ type: 'spring', stiffness: 520, damping: 42 }}
      aria-hidden
    />
  );
}

function SideLink({ item, onNavigate, indicator }: { item: NavItem; onNavigate?: () => void; indicator?: string }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      onClick={onNavigate}
      data-tour={item.tour}
      className={({ isActive }) => cx(
        'group relative isolate flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-200',
        isActive ? 'font-semibold text-white' : 'text-muted hover:bg-hover hover:text-ink',
      )}
    >
      {({ isActive }) => (
        <>
          {isActive && <ActivePill layoutId={indicator} />}
          <Icon size={18} aria-hidden className={cx('shrink-0 transition-transform duration-200', !isActive && 'group-hover:scale-110')} />
          <span className="truncate">{item.label}</span>
        </>
      )}
    </NavLink>
  );
}

function ThemeToggle() {
  const { settings, updateSettings } = useApp();
  const order: ThemePref[] = ['system', 'dark', 'light'];
  const next = order[(order.indexOf(settings.theme) + 1) % order.length];
  const Icon = settings.theme === 'dark' ? Moon : settings.theme === 'light' ? Sun : Monitor;
  return (
    <button className="btn btn-ghost btn-icon" onClick={() => updateSettings({ theme: next })} aria-label={`Theme: ${settings.theme}. Switch to ${next}`} title={`Theme: ${settings.theme}`} data-tour="theme-toggle">
      <Icon size={18} />
    </button>
  );
}

export function KyleStatusChip({ compact = false }: { compact?: boolean }) {
  const st = useKyleStatus();
  const { settings } = useApp();
  const tone = st.mode.startsWith('online') ? 'chip-success' : st.mode === 'offline-local' ? '' : st.mode === 'idle' ? 'chip-muted' : 'chip-warning';
  const label = st.mode === 'idle' ? (settings.aiMode === 'local-only' ? 'HIMMEL · Local AI Only' : 'HIMMEL · Auto Hybrid') : TUTOR_MODE_LABEL[st.mode];
  return (
    <span className={cx('chip', tone)} title={st.detail ?? label} aria-live="polite" data-testid="kyle-status-chip">
      <span className={cx('h-1.5 w-1.5 rounded-full bg-current', st.mode === 'switching' && 'animate-pulse')} aria-hidden />
      {compact ? label.replace(/^HIMMEL\s*·?\s*/, '') : label}
    </span>
  );
}

function OnlineChip() {
  const { online } = useApp();
  return online ? (
    <span className="chip chip-muted hidden sm:inline-flex"><span className="h-1.5 w-1.5 rounded-full bg-success shadow-[0_0_8px_var(--success)]" aria-hidden /><Wifi size={12} aria-hidden /> Online</span>
  ) : (
    <span className="chip chip-warning"><WifiOff size={12} aria-hidden /> Offline</span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { profile } = useApp();
  const location = useLocation();
  const groups: { id: NavItem['group']; label: string }[] = [
    { id: 'main', label: 'Study' },
    { id: 'tools', label: 'Tools' },
    { id: 'system', label: 'You' },
  ];
  const current = NAV.find((n) => (n.to === '/' ? location.pathname === '/' : location.pathname.startsWith(n.to)));
  const inExam = location.pathname.startsWith('/exams/take/');
  // HIMMEL's chat is a full-screen page: the top bar and the phone navigation step aside (the
  // chat's own header has HIMMEL's status and a Back button), and return on every other page.
  const chat = location.pathname.startsWith('/himmel');
  useAppViewport();
  useKyleSpeechSettings();
  // On short laptop screens the sidebar scrolls: keep the current page's link in view.
  useEffect(() => { document.querySelector('aside nav [aria-current="page"]')?.scrollIntoView({ block: 'nearest' }); }, [location.pathname]);
  // HIMMEL never talks over an exam, and speech does not follow the user to another page. The
  // welcome closes itself on a page change, except when that same tap was the one that started it.
  useEffect(() => { if (kyleSpeech.getSnapshot().sourceId !== GREETING_SOURCE) kyleSpeech.stop(); }, [location.pathname]);

  return (
    <div className="min-h-dvh">
      <a href="#main" className="sr-only-focusable btn btn-primary fixed left-3 top-3 z-[100]">Skip to content</a>

      {/* Desktop sidebar (>=1024px) */}
      <aside className="glass fixed inset-y-3 left-3 z-40 hidden w-64 flex-col rounded-[1.6rem] p-3 lg:flex" aria-label="Sidebar">
        <div className="px-2 pb-4 pt-2"><Brand /></div>
        <nav className="scrollbar-thin -mx-1 flex-1 overflow-y-auto px-1" aria-label="Primary">
          {groups.map((g) => (
            <div key={g.id} className="mb-3">
              <div className="px-3 pb-1 text-[0.68rem] font-bold uppercase tracking-wider text-faint">{g.label}</div>
              <div className="flex flex-col gap-0.5">{NAV.filter((n) => n.group === g.id).map((n) => <SideLink key={n.to} item={n} indicator="sidebar-active" />)}</div>
            </div>
          ))}
        </nav>
        <NavLink to="/settings" className="glass-soft glass-interactive mt-2 flex items-center gap-3 p-2.5">
          <KyleAvatar size={36} ring={false} />
          <div className="min-w-0 text-xs">
            <div className="truncate font-semibold">{profile.nickname || profile.fullName}</div>
            <div className="truncate text-muted">Future RPm · with HIMMEL</div>
          </div>
        </NavLink>
      </aside>

      {/* Tablet rail (768–1023px) */}
      <nav className="glass app-rail scrollbar-thin fixed inset-y-3 left-3 z-40 hidden w-[5.25rem] flex-col items-center gap-1 rounded-[1.6rem] py-3 md:flex lg:hidden" aria-label="Primary">
        <div className="app-rail__brand mb-2"><Brand compact /></div>
        {NAV.filter((n) => n.group === 'main').map((n) => {
          const Icon = n.icon;
          return (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} data-tour={n.tour}
              className={({ isActive }) => cx('relative isolate flex w-[4.25rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[0.68rem] font-semibold transition-colors duration-200', isActive ? 'text-white' : 'text-muted hover:bg-hover hover:text-ink')}>
              {({ isActive }) => (<>{isActive && <ActivePill layoutId="rail-active" />}<Icon size={20} aria-hidden />{n.short}</>)}
            </NavLink>
          );
        })}
        <button className="mt-auto flex w-[4.25rem] flex-col items-center gap-1 rounded-xl px-1 py-2 text-[0.68rem] font-semibold text-muted transition-colors hover:bg-hover hover:text-ink" onClick={() => setMoreOpen(true)} data-tour="nav-more">
          <Menu size={20} aria-hidden />More
        </button>
      </nav>

      <div className="md:pl-[6.25rem] lg:pl-[17.5rem]">
        {/* Top bar */}
        {!chat && <header className="app-top-bar safe-top sticky top-0 z-30 px-3 pt-3 sm:px-5 lg:pr-6" data-testid="app-top-bar">
          <div className="glass flex min-h-14 items-center justify-between gap-2 rounded-[1.25rem] px-3 py-2 sm:px-4">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="md:hidden"><Brand compact /></div>
              <div className="min-w-0 truncate font-display text-[0.95rem] font-bold tracking-tight">{current?.label ?? APP.name}</div>
            </div>
            <div className="flex items-center gap-1.5">
              <OnlineChip />
              <span className="hidden sm:inline-flex" data-tour="kyle-status"><KyleStatusChip /></span>
              <span className="inline-flex sm:hidden"><KyleStatusChip compact /></span>
              <ThemeToggle />
            </div>
          </div>
        </header>}

        <main id="main" className={cx('w-full', !chat && 'mx-auto max-w-[1400px] px-3 pb-28 pt-4 sm:px-5 md:pb-10 lg:pr-6')} data-chat={chat || undefined} tabIndex={-1}>
          {children}
        </main>
      </div>

      {/* Mobile bottom nav (<768px) */}
      {!inExam && !chat && (
        <nav className="mobile-bottom-nav glass-strong safe-bottom fixed inset-x-2 bottom-2 z-40 flex items-stretch justify-around rounded-[1.5rem] px-1 pt-1 md:hidden" aria-label="Primary">
          {NAV.filter((n) => MOBILE_PRIMARY.includes(n.to)).map((n) => {
            const Icon = n.icon;
            return (
              <NavLink key={n.to} to={n.to} end={n.to === '/'} data-tour={n.tour}
                className={({ isActive }) => cx('flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[0.68rem] font-semibold transition-colors', isActive ? 'text-accent' : 'text-muted')}>
                {({ isActive }) => (<><span className={cx('relative isolate grid h-7 w-11 place-items-center rounded-full transition-colors', isActive && 'text-white')}>{isActive && <ActivePill layoutId="bottom-active" className="rounded-full" />}<Icon size={19} aria-hidden /></span>{n.short}</>)}
              </NavLink>
            );
          })}
          <button className="flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[0.68rem] font-semibold text-muted" onClick={() => setMoreOpen(true)} data-tour="nav-more" aria-haspopup="dialog">
            <span className="grid h-7 w-11 place-items-center rounded-full"><Menu size={19} aria-hidden /></span>More
          </button>
        </nav>
      )}

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="All sections">
        <div className="mb-3 sm:hidden"><KyleStatusChip /></div>
        <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
          {NAV.map((n) => <SideLink key={n.to} item={n} onNavigate={() => setMoreOpen(false)} />)}
        </div>
      </Dialog>
    </div>
  );
}

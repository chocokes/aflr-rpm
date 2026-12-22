import { NavLink } from 'react-router-dom';
import { cx } from '@/lib/utils';

const PAGES = [{ to: '/analytics', label: 'Overview' }, { to: '/weakness', label: 'Weakness Analysis' }, { to: '/achievements', label: 'Achievements' }];

/** Moves between the pages about one's own results. */
export function StatsNav() {
  return (
    <nav aria-label="Statistics" className="glass-soft scrollbar-thin mb-4 flex gap-1 overflow-x-auto p-1">
      {PAGES.map((p) => <NavLink key={p.to} to={p.to} className={({ isActive }) => cx('btn btn-sm shrink-0 border-transparent max-sm:min-h-11 max-sm:flex-1 max-sm:px-2 max-sm:text-[0.8rem]', isActive ? 'nav-active text-white' : 'btn-ghost text-muted')}>{p.label}</NavLink>)}
    </nav>
  );
}

import {
  Award, BarChart3, BookOpen, Bot, CalendarDays, ClipboardCheck, FileText, Gauge, HelpCircle, Layers,
  NotebookPen, Settings, ShieldCheck, Target, Upload, type LucideIcon,
} from 'lucide-react';

export interface NavItem { to: string; label: string; short?: string; icon: LucideIcon; tour?: string; group: 'main' | 'tools' | 'system' }

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', short: 'Home', icon: Gauge, tour: 'nav-dashboard', group: 'main' },
  { to: '/subjects', label: 'Subjects & Lessons', short: 'Study', icon: BookOpen, tour: 'nav-subjects', group: 'main' },
  { to: '/exams', label: 'Examinations', short: 'Exams', icon: ClipboardCheck, tour: 'nav-exams', group: 'main' },
  { to: '/flashcards', label: 'Smart Flashcards', short: 'Cards', icon: Layers, tour: 'nav-flashcards', group: 'main' },
  { to: '/himmel', label: 'Ask HIMMEL', short: 'HIMMEL', icon: Bot, tour: 'nav-kyle', group: 'main' },
  { to: '/planner', label: 'My Study Planner', short: 'Plan', icon: CalendarDays, tour: 'nav-planner', group: 'tools' },
  { to: '/analytics', label: 'Statistics', short: 'Stats', icon: BarChart3, tour: 'nav-analytics', group: 'tools' },
  { to: '/weakness', label: 'Weakness Analysis', short: 'Weak', icon: Target, group: 'tools' },
  { to: '/achievements', label: 'Achievements', short: 'Awards', icon: Award, group: 'tools' },
  { to: '/notes', label: 'Notes & Bookmarks', short: 'Notes', icon: NotebookPen, group: 'tools' },
  { to: '/import', label: 'Reviewer Import', short: 'Import', icon: Upload, tour: 'nav-import', group: 'tools' },
  { to: '/reports', label: 'PDF Reports', short: 'Reports', icon: FileText, group: 'tools' },
  { to: '/review', label: 'Content Review', short: 'Review', icon: ShieldCheck, group: 'system' },
  { to: '/settings', label: 'Profile & Settings', short: 'Settings', icon: Settings, tour: 'nav-settings', group: 'system' },
  { to: '/help', label: 'Help & Install', short: 'Help', icon: HelpCircle, group: 'system' },
];

export const MOBILE_PRIMARY = ['/', '/subjects', '/exams', '/himmel'];

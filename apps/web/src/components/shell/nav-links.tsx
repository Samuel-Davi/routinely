'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '@/components/ui/icon';
import { cn } from '@/lib/cn';

// Destinations are named for what they contain, not generic umbrellas.
// The phone tab bar holds at most five: Histórico lives in the sidebar and in Ajustes there.
export const DESTINATIONS: readonly {
  href: string;
  label: string;
  icon: IconName;
  phone?: false;
}[] = [
  { href: '/', label: 'Semana', icon: 'calendar' },
  { href: '/tarefas', label: 'Tarefas', icon: 'checklist' },
  { href: '/foco', label: 'Foco', icon: 'focus' },
  { href: '/compromissos', label: 'Compromissos', icon: 'repeat' },
  { href: '/historico', label: 'Histórico', icon: 'history', phone: false },
  { href: '/preferencias', label: 'Ajustes', icon: 'settings' },
];

const isCurrent = (pathname: string, href: string) =>
  href === '/' ? pathname === '/' : pathname.startsWith(href);

/** Icon + label rows for the desktop sidebar. */
export function SidebarLinks() {
  const pathname = usePathname();
  return (
    <ul className="flex flex-col gap-0.5">
      {DESTINATIONS.map(({ href, label, icon }) => {
        const current = isCurrent(pathname, href);
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'pressable flex h-11 items-center gap-3 rounded-control px-3 text-body font-medium',
                current
                  ? 'bg-accent-soft text-accent-text'
                  : 'text-on-shell-secondary hover:bg-fill hover:text-on-shell',
              )}
            >
              <Icon name={icon} size={20} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Icon + label tabs for the phone tab bar. */
export function TabBarLinks() {
  const pathname = usePathname();
  return (
    <ul className="mx-auto flex h-(--tabbar-height) max-w-lg items-stretch justify-around px-1">
      {DESTINATIONS.filter((item) => item.phone !== false).map(({ href, label, icon }) => {
        const current = isCurrent(pathname, href);
        return (
          <li key={href} className="flex-1">
            <Link
              href={href}
              aria-current={current ? 'page' : undefined}
              className={cn(
                'pressable flex h-full flex-col items-center justify-center gap-0.5 text-caption font-medium tracking-[0.01em]',
                current ? 'text-accent-text' : 'text-label-secondary',
              )}
            >
              <Icon name={icon} size={22} />
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

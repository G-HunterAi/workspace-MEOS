'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  Building2,
  Wallet,
  BookOpen,
  BarChart3,
  Settings,
  Bot,
  Users,
  ListTodo,
  Scale,
  Radio,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const mainNav = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { label: 'Entities', href: '/dashboard/entities', icon: Building2 },
  { label: 'Accounts', href: '/dashboard/accounts', icon: Wallet },
  { label: 'Journal', href: '/dashboard/journal', icon: BookOpen },
  { label: 'Reports', href: '/dashboard/reports', icon: BarChart3 },
];

const agentNav = [
  { label: 'Fleet', href: '/dashboard/agents', icon: Users },
  { label: 'Tasks', href: '/dashboard/agents/tasks', icon: ListTodo },
  { label: 'Decisions', href: '/dashboard/agents/decisions', icon: Scale },
  { label: 'War Room', href: '/dashboard/agents/warroom', icon: Radio },
];

const bottomNav = [
  { label: 'Settings', href: '/dashboard/settings', icon: Settings },
];

export function Sidebar() {
  const pathname = usePathname();

  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    return pathname.startsWith(href);
  };

  const isAgentsSection = pathname.startsWith('/dashboard/agents');

  return (
    <aside className="flex h-screen w-[260px] flex-col border-r border-border bg-card">
      {/* Logo */}
      <div className="flex h-14 items-center gap-2 border-b border-border px-4">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground text-sm font-bold">
          M
        </div>
        <span className="text-base font-semibold tracking-tight">Multi-Entity OS</span>
      </div>

      {/* Main navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <div className="space-y-1">
          {mainNav.map((item) => {
            const Icon = item.icon;
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                  active
                    ? 'bg-muted font-medium text-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </div>

        {/* Agents Section */}
        <div className="mt-6">
          <div
            className={cn(
              'mb-1 flex items-center gap-2 px-3 py-1 text-xs font-semibold uppercase tracking-wider',
              isAgentsSection ? 'text-violet-600' : 'text-muted-foreground'
            )}
          >
            <Bot className="h-3.5 w-3.5" />
            Agents
          </div>
          <div className="space-y-1">
            {agentNav.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                    active
                      ? 'bg-violet-50 font-medium text-violet-700'
                      : 'text-muted-foreground hover:bg-violet-50/50 hover:text-violet-600'
                  )}
                >
                  <Icon className={cn('h-4 w-4 shrink-0', active && 'text-violet-600')} />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </div>
      </nav>

      {/* Bottom nav */}
      <div className="border-t border-border px-3 py-3">
        {bottomNav.map((item) => {
          const Icon = item.icon;
          const active = isActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors',
                active
                  ? 'bg-muted font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {item.label}
            </Link>
          );
        })}
      </div>
    </aside>
  );
}

import { Outlet, NavLink } from 'react-router-dom';
import { Activity, Keyboard, LayoutDashboard, ShieldCheck, User, UserPlus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

const navigation = [
  { name: 'Огляд', href: '/dashboard', icon: LayoutDashboard },
  { name: 'Реєстрація профілю', href: '/enrollment', icon: UserPlus },
  { name: 'Перевірка', href: '/verification', icon: ShieldCheck },
  { name: 'Безперервна перевірка', href: '/continuous-auth', icon: Activity },
  { name: 'Профіль', href: '/profile', icon: User },
];

export function Layout() {
  const { user, isLoading, retry } = useAuth();
  const isGuest = user?.email.endsWith('@guest.invalid');

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="flex flex-col border-b bg-card lg:sticky lg:top-0 lg:h-screen lg:border-b-0 lg:border-r">
        <div className="flex items-center justify-between gap-3 px-4 py-4 lg:px-5">
          <NavLink to="/dashboard" className="flex items-center gap-2 font-semibold tracking-tight">
            <Keyboard aria-hidden="true" className="h-8 w-8 rounded-lg bg-primary/10 p-1.5 text-primary" />
            KeystrokeAuth
          </NavLink>
        </div>
        <nav aria-label="Головна навігація" className="flex gap-1 overflow-x-auto px-4 pb-3 lg:flex-1 lg:flex-col lg:pt-2">
          {navigation.map(({ name, href, icon: Icon }) => (
            <NavLink key={href} to={href} className={({ isActive }) => cn(
              'flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors',
              isActive ? 'bg-primary/10 text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
            )}>
              <Icon aria-hidden="true" className="h-4 w-4" />
              {name}
            </NavLink>
          ))}
        </nav>
        {user && <div className="hidden items-center gap-3 border-t p-4 lg:flex">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{isGuest ? 'Гостьовий сеанс' : user.username}</p>
            {!isGuest && <p className="truncate text-xs text-muted-foreground">{user.email}</p>}
          </div>
        </div>}
      </aside>
      <main className="min-w-0">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {user ? <Outlet /> : isLoading ? (
            <p role="status" className="text-muted-foreground">Завантажуємо дані…</p>
          ) : (
            <div role="alert" className="space-y-3">
              <p>Не вдалося підключитися до сервера.</p>
              <Button variant="outline" onClick={retry}>Спробувати ще раз</Button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

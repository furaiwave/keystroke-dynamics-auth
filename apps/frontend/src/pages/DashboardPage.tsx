import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  ShieldCheck,
  UserPlus,
  Activity,
  TrendingUp,
  AlertTriangle,
  CheckCircle,
  HelpCircle,
  User,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatScore } from '@/lib/utils';
import { PageHeader } from '@/components/PageHeader';
import { ErrorState } from '@/components/States';
import { AttemptRow } from '@/components/AttemptRow';
import type { AuthAttempt } from '@keystroke-auth/shared';

export function DashboardPage() {
  const { data: stats, isLoading: statsLoading, isError, refetch } = useQuery({
    queryKey: ['userStats'],
    queryFn: () => api.getStats(),
  });

  const { data: history, isLoading: historyLoading, isError: historyError, refetch: refetchHistory } = useQuery({
    queryKey: ['authHistory'],
    queryFn: () => api.getAuthHistory({ page: 1, limit: 10 }),
  });

  const profile = stats?.profile;

  if (isError) return <ErrorState message="Не вдалося завантажити огляд." onRetry={() => void refetch()} />;

  if (statsLoading) {
    return (
      <div className="space-y-6">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Card key={i}><CardContent className="h-20 animate-pulse" /></Card>
          ))}
        </div>
        <Card><CardContent className="h-64 animate-pulse" /></Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Огляд" description="Статистика автентифікації за ритмом набору" />

      {/* Stats cards */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Усього спроб</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats?.totalAttempts || 0}</div>
            <p className="text-xs text-muted-foreground">
              {stats?.totalAttempts ? `${formatScore(stats.successRate)} успішних спроб` : 'Немає даних'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Успішні спроби</CardTitle>
            <CheckCircle className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-600">{stats?.successfulAttempts || 0}</div>
            <p className="text-xs text-muted-foreground">Пройдені перевірки</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Середня оцінка</CardTitle>
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{formatScore(stats?.avgScore || 0)}</div>
            <p className="text-xs text-muted-foreground">Загальна схожість</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Якість профілю</CardTitle>
            <UserPlus className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {profile ? formatScore(profile.qualityScore) : '—'}
            </div>
            <p className="text-xs text-muted-foreground">
              {profile ? `${profile.sampleCount} зразків` : 'Профіль відсутній'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Quick actions & profile status */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Швидкі дії
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {profile ? (
              <>
                <QuickAction to="/verification" icon={ShieldCheck} label="Підтвердити особу" />
                <QuickAction to="/continuous-auth" icon={Activity} label="Почати безперервну перевірку" />
                <QuickAction to="/profile" icon={User} label="Переглянути профіль" />
              </>
            ) : (
              <>
                <QuickAction to="/enrollment" icon={UserPlus} label="Зареєструвати профіль" />
                <p className="text-sm text-muted-foreground">
                  Перевірка стане доступною після реєстрації профілю.
                </p>
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5" />
              Стан профілю
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {profile ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Оцінка якості</span>
                    <Badge variant="secondary">{formatScore(profile.qualityScore)}</Badge>
                  </div>
                  <Progress value={profile.qualityScore * 100} className="h-2" />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Зразки (потрібно щонайменше 10)</span>
                    <Badge variant="secondary">{profile.sampleCount}</Badge>
                  </div>
                  <Progress value={Math.min(100, (profile.sampleCount / 10) * 100)} className="h-2" />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm">Версія</span>
                  <Badge variant="secondary">{profile.version}</Badge>
                </div>
              </>
            ) : (
              <div className="py-4 text-center">
                <AlertTriangle className="mx-auto mb-3 h-12 w-12 text-muted-foreground/50" />
                <p className="text-sm text-muted-foreground">Профіль набору ще не створено</p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent activity */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Останні спроби автентифікації
          </CardTitle>
        </CardHeader>
        <CardContent>
          {historyLoading ? (
            <div className="space-y-3">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-12 animate-pulse rounded bg-muted" />
              ))}
            </div>
          ) : historyError ? (
            <ErrorState message="Не вдалося завантажити історію." onRetry={() => void refetchHistory()} />
          ) : !history?.items.length ? (
            <div className="py-8 text-center">
              <HelpCircle className="mx-auto mb-3 h-12 w-12 text-muted-foreground/50" />
              <p className="text-sm text-muted-foreground">Спроб автентифікації ще немає</p>
            </div>
          ) : (
            <div className="space-y-3">
              {history.items.map((attempt: AuthAttempt) => <AttemptRow key={attempt.id} attempt={attempt} />)}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function QuickAction({ to, icon: Icon, label }: { to: string; icon: typeof Activity; label: string }) {
  return (
    <Button asChild variant="outline" className="w-full justify-start">
      <Link to={to}>
        <Icon className="mr-2 h-4 w-4" />
        {label}
      </Link>
    </Button>
  );
}

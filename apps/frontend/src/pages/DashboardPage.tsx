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
  HelpCircle
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn, formatScore, getScoreColor, getDecisionColor, decisionLabels, stageLabels } from '@/lib/utils';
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

  if (isError) return <div role="alert" className="space-y-3">
    <p>Не вдалося завантажити огляд.</p>
    <Button variant="outline" onClick={() => void refetch()}>Спробувати ще раз</Button>
  </div>;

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
      {/* Welcome header */}
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Огляд</h1>
        <p className="text-muted-foreground">
          Статистика автентифікації за ритмом набору
        </p>
      </div>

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

      {/* Quick actions & Recent activity */}
      <div className="grid gap-4 md:grid-cols-3">
        {/* Quick actions */}
        <Card className="md:col-span-1">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Швидкі дії
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Link to={profile ? "/profile" : "/enrollment"}>
              <Button variant="outline" className="w-full justify-start">
                <UserPlus className="h-4 w-4 mr-2" />
                {profile ? 'Загальна схожість' : 'Зареєструвати профіль'}
              </Button>
            </Link>
            <Link to="/verification">
              <Button variant="outline" className="w-full justify-start" disabled={!profile}>
                <ShieldCheck className="h-4 w-4 mr-2" />
                Підтвердити особу
              </Button>
            </Link>
            <Link to="/continuous-auth">
              <Button variant="outline" className="w-full justify-start" disabled={!profile}>
                <Activity className="h-4 w-4 mr-2" />
                Почати безперервну перевірку
              </Button>
            </Link>
            {profile && (
              <Link to="/profile">
                <Button variant="outline" className="w-full justify-start">
                  <Activity className="h-4 w-4 mr-2" />
                  Переглянути профіль
                </Button>
              </Link>
            )}
          </CardContent>
        </Card>

        {/* Profile status */}
        <Card className="md:col-span-1">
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
                    <Badge variant="success">{formatScore(profile.qualityScore)}</Badge>
                  </div>
                  <Progress value={profile.qualityScore * 100} className="h-2" />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Зразки</span>
                    <Badge variant="secondary">{profile.sampleCount}</Badge>
                  </div>
                  <Progress value={Math.min(100, (profile.sampleCount / 20) * 100)} className="h-2" />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm">Версія</span>
                    <Badge variant="outline">{profile.version}</Badge>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-center py-4">
                <AlertTriangle className="h-12 w-12 text-muted-foreground/50 mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">Профіль набору ще не створено</p>
                <Link to="/enrollment">
                  <Button className="mt-3 w-full" size="sm">
                    Зареєструвати профіль
                  </Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Activity */}
        <Card className="md:col-span-2">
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
                  <div key={i} className="h-12 animate-pulse bg-muted rounded" />
                ))}
              </div>
            ) : historyError ? (
              <div role="alert" className="space-y-3">
                <p>Не вдалося завантажити історію.</p>
                <Button variant="outline" onClick={() => void refetchHistory()}>Спробувати ще раз</Button>
              </div>
            ) : !history?.items.length ? (
              <div className="text-center py-8">
                <HelpCircle className="h-12 w-12 text-muted-foreground/50 mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">Спроб автентифікації ще немає</p>
              </div>
            ) : (
              <div className="space-y-3">
                {history?.items.map((attempt: AuthAttempt) => (
                  <div
                    key={attempt.id}
                    className={cn(
                      'flex items-center justify-between p-3 rounded-lg border',
                      getDecisionColor(attempt.decision)
                    )}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={cn(
                          'h-2 w-2 rounded-full',
                          attempt.success ? 'bg-green-500' : 'bg-red-500'
                        )}
                      />
                      <div>
                        <p className="text-sm font-medium capitalize">{stageLabels[attempt.stage] ?? 'Перевірка'}</p>
                        <p className="text-xs text-muted-foreground">
                          {new Date(attempt.timestamp).toLocaleString('uk-UA')}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className={cn('text-sm font-medium', getScoreColor(attempt.score))}>
                        {formatScore(attempt.score)}
                      </span>
                      <Badge variant={attempt.success ? 'success' : 'destructive'}>
                        {decisionLabels[attempt.decision] ?? 'Невідомий результат'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

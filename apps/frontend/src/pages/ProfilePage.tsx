import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { 
  ShieldCheck, 
  TrendingUp, 
  Activity,
  AlertTriangle,
  CheckCircle,
  Trash2,
  User,
  RefreshCw,
  Settings,
  XCircle
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatScore, getScoreColor } from '@/lib/utils';
import { PageHeader } from '@/components/PageHeader';
import { ErrorState, LoadingState, NoProfile } from '@/components/States';
import { AttemptRow } from '@/components/AttemptRow';
import type { AuthAttempt } from '@keystroke-auth/shared';

export function ProfilePage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState('overview');

  const { data: profile, isLoading, isError, refetch } = useQuery({
    queryKey: ['keystrokeProfile'],
    queryFn: () => api.getProfile(),
  });

  const { data: history, isLoading: historyLoading, isError: historyError, refetch: refetchHistory } = useQuery({
    queryKey: ['authHistory', 1, 50],
    queryFn: () => api.getAuthHistory({ page: 1, limit: 50 }),
    enabled: activeTab === 'history',
  });

  const deleteProfileMutation = useMutation({
    mutationFn: () => api.deleteProfile(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['keystrokeProfile'] });
      queryClient.invalidateQueries({ queryKey: ['userStats'] });
      queryClient.invalidateQueries({ queryKey: ['enrollmentSession'] });
      toast.success('Профіль видалено');
    },
    onError: () => toast.error('Не вдалося видалити профіль'),
  });

  if (isLoading) return <LoadingState>Завантажуємо профіль набору…</LoadingState>;
  if (isError) return <ErrorState message="Не вдалося завантажити профіль набору." onRetry={() => void refetch()} />;
  if (!profile) {
    return <NoProfile icon={ShieldCheck} description="Створіть профіль набору, щоб увімкнути автентифікацію за ритмом набору." />;
  }

  const keyRows = [...profile.statistics.holdTimes]
    .sort((a, b) => b.count - a.count)
    .map(hold => ({ hold, flight: flightAfterKey(profile.statistics.flightTimes, hold.key) }));

  return (
    <div className="w-full space-y-6">
      <PageHeader title="Профіль і аналітика" description="Переглядайте статистику та керуйте профілем набору" />

      {/* Profile overview */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <User className="h-5 w-5" />
            Огляд профілю
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard 
              title="Оцінка якості" 
              value={formatScore(profile.qualityScore)} 
              icon={<CheckCircle className="h-5 w-5" />}
              color={getScoreColor(profile.qualityScore)}
              progress={profile.qualityScore}
            />
            <StatCard 
              title="Зразки" 
              value={profile.sampleCount.toString()} 
              icon={<Activity className="h-5 w-5" />}
              color="text-blue-600"
              progress={Math.min(1, profile.sampleCount / 10)}
            />
            <StatCard 
              title="Версія" 
              value={profile.version.toString()} 
              icon={<Settings className="h-5 w-5" />}
              color="text-purple-600"
            />
            <StatCard 
              title="Швидкість набору" 
              value={`${profile.statistics.typingSpeed.toFixed(0)} симв./хв`} 
              icon={<TrendingUp className="h-5 w-5" />}
              color="text-green-600"
            />
          </div>

          <Separator />

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <DetailCard 
              title="Стабільність" 
              value={formatScore(profile.statistics.consistency)}
              description="Стабільність ритму"
              progress={profile.statistics.consistency}
            />
            <DetailCard 
              title="Середній час утримання" 
              value={`${profile.statistics.holdTimes.reduce((a: number, b: { mean: number }) => a + b.mean, 0) / profile.statistics.holdTimes.length | 0} мс`}
              description="Тривалість натискання клавіші"
            />
            <DetailCard 
              title="Середній інтервал між клавішами" 
              value={`${profile.statistics.flightTimes.reduce((a: number, b: { mean: number }) => a + b.mean, 0) / profile.statistics.flightTimes.length | 0} мс`}
              description="Час від відпускання до наступного натискання"
            />
            <DetailCard 
              title="Створено" 
              value={new Date(profile.createdAt).toLocaleDateString('uk-UA', { dateStyle: 'medium' })}
              description="Дата створення профілю"
            />
          </div>

          <div className="flex gap-3 pt-4">
            <Button variant="outline" onClick={() => queryClient.invalidateQueries({ queryKey: ['keystrokeProfile'] })}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Оновити
            </Button>
            <Button variant="destructive" onClick={() => {
              if (confirm('Видалити профіль набору? Після цього потрібно буде створити його знову.')) {
                deleteProfileMutation.mutate();
              }
            }} disabled={deleteProfileMutation.isPending}>
              <Trash2 className="h-4 w-4 mr-2" />
              Видалити профіль
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Tabs for detailed views */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="overview">Огляд</TabsTrigger>
          <TabsTrigger value="statistics">Статистика</TabsTrigger>
          <TabsTrigger value="history">Історія автентифікації</TabsTrigger>
          <TabsTrigger value="keys">Дані про клавіші</TabsTrigger>
        </TabsList>

        <TabsContent value="overview">
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle>Стан профілю</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <HealthMetric 
                  label="Кількість зразків" 
                  value={profile.sampleCount} 
                  target={10} 
                  unit="зразків"
                  status={profile.sampleCount >= 10 ? 'good' : profile.sampleCount >= 5 ? 'warning' : 'poor'}
                />
                <HealthMetric 
                  label="Стабільність" 
                  value={profile.statistics.consistency} 
                  target={0.7} 
                  unit=""
                  format="percent"
                  status={profile.statistics.consistency >= 0.7 ? 'good' : profile.statistics.consistency >= 0.5 ? 'warning' : 'poor'}
                />
                <HealthMetric 
                  label="Швидкість набору" 
                  value={profile.statistics.typingSpeed} 
                  target={150} 
                  unit="симв./хв"
                  status={profile.statistics.typingSpeed >= 150 ? 'good' : profile.statistics.typingSpeed >= 80 ? 'warning' : 'poor'}
                />
                <HealthMetric 
                  label="Оцінка якості" 
                  value={profile.qualityScore} 
                  target={0.8} 
                  unit=""
                  format="percent"
                  status={profile.qualityScore >= 0.8 ? 'good' : profile.qualityScore >= 0.6 ? 'warning' : 'poor'}
                />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="statistics">
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Статистика часу утримання</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {[...profile.statistics.holdTimes]
                    .sort((a: { count: number }, b: { count: number }) => b.count - a.count)
                    .slice(0, 20)
                    .map((stat: { key: string; mean: number; stdDev: number; count: number }) => (
                      <StatRow key={stat.key} label={stat.key} mean={stat.mean} stdDev={stat.stdDev} count={stat.count} />
                    ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Інтервали між клавішами в парах</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {[...profile.statistics.flightTimes]
                    .sort((a: { count: number }, b: { count: number }) => b.count - a.count)
                    .slice(0, 20)
                    .map((stat: { digraph: string; mean: number; stdDev: number; count: number }) => (
                      <StatRow key={stat.digraph} label={stat.digraph} mean={stat.mean} stdDev={stat.stdDev} count={stat.count} />
                    ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Інтервали між натисканнями в парах</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {[...profile.statistics.pressPressTimes]
                    .sort((a: { count: number }, b: { count: number }) => b.count - a.count)
                    .slice(0, 20)
                    .map((stat: { digraph: string; mean: number; stdDev: number; count: number }) => (
                      <StatRow key={stat.digraph} label={stat.digraph} mean={stat.mean} stdDev={stat.stdDev} count={stat.count} />
                    ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Інтервали між відпусканнями в парах</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2 max-h-96 overflow-y-auto">
                  {[...profile.statistics.releaseReleaseTimes]
                    .sort((a: { count: number }, b: { count: number }) => b.count - a.count)
                    .slice(0, 20)
                    .map((stat: { digraph: string; mean: number; stdDev: number; count: number }) => (
                      <StatRow key={stat.digraph} label={stat.digraph} mean={stat.mean} stdDev={stat.stdDev} count={stat.count} />
                    ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="history">
          <Card>
            <CardHeader>
              <CardTitle>Історія автентифікації</CardTitle>
            </CardHeader>
            <CardContent>
              {historyLoading ? (
                <p role="status">Завантажуємо історію…</p>
              ) : historyError ? (
                <div role="alert" className="space-y-3">
                  <p>Не вдалося завантажити історію.</p>
                  <Button variant="outline" onClick={() => void refetchHistory()}>Спробувати ще раз</Button>
                </div>
              ) : !history?.items.length ? (
                <div className="text-center py-8 text-muted-foreground">
                  Спроб автентифікації ще немає
                </div>
              ) : (
                <div className="space-y-2">
                  {history.items.map((attempt: AuthAttempt) => <AttemptRow key={attempt.id} attempt={attempt} />)}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="keys">
          <Card>
            <CardHeader>
              <CardTitle>Статистика за клавішами</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-left text-muted-foreground">
                      <th className="pb-2">Клавіша</th>
                      <th className="pb-2 text-right">Середнє утримання</th>
                      <th className="pb-2 text-right">Відхилення утримання</th>
                      <th className="pb-2 text-right">Середній інтервал</th>
                      <th className="pb-2 text-right">Відхилення інтервалу</th>
                      <th className="pb-2 text-right">Кількість</th>
                    </tr>
                  </thead>
                  <tbody>
                    {keyRows.map(({ hold, flight }) => (
                      <tr key={hold.key} className="border-b">
                        <td className="py-2 font-mono font-medium">{keyLabel(hold.key)}</td>
                        <td className="py-2 text-right">{hold.mean.toFixed(1)} мс</td>
                        <td className="py-2 text-right">{hold.stdDev.toFixed(1)} мс</td>
                        <td className="py-2 text-right">{flight ? `${flight.mean.toFixed(1)} мс` : '—'}</td>
                        <td className="py-2 text-right">{flight ? `${flight.stdDev.toFixed(1)} мс` : '—'}</td>
                        <td className="py-2 text-right">{hold.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function StatCard({ 
  title, 
  value, 
  icon, 
  color, 
  progress 
}: { 
  title: string; 
  value: string; 
  icon: React.ReactNode; 
  color: string;
  progress?: number;
}) {
  return (
    <div className="p-4 rounded-lg bg-muted/50">
      <div className="flex items-center gap-2 mb-2">
        <span className={cn('text-lg', color)}>{icon}</span>
        <span className="text-sm text-muted-foreground">{title}</span>
      </div>
      <p className="text-2xl font-bold">{value}</p>
      {progress !== undefined && (
        <Progress value={progress * 100} className="h-1.5 mt-2" />
      )}
    </div>
  );
}

function DetailCard({ 
  title, 
  value, 
  description, 
  progress 
}: { 
  title: string; 
  value: string; 
  description: string;
  progress?: number;
}) {
  return (
    <div className="p-4 rounded-lg bg-muted/50">
      <p className="text-sm text-muted-foreground">{title}</p>
      <p className="text-xl font-bold">{value}</p>
      <p className="text-xs text-muted-foreground">{description}</p>
      {progress !== undefined && (
        <Progress value={progress * 100} className="h-1.5 mt-2" />
      )}
    </div>
  );
}

function HealthMetric({ 
  label, 
  value, 
  target, 
  unit, 
  format = 'number',
  status 
}: { 
  label: string; 
  value: number; 
  target: number; 
  unit: string;
  format?: 'number' | 'percent';
  status: 'good' | 'warning' | 'poor';
}) {
  const progress = Math.min(1, value / target);
  const statusColors = {
    good: 'text-green-600',
    warning: 'text-yellow-600',
    poor: 'text-red-600',
  };
  const statusIcons = {
    good: CheckCircle,
    warning: AlertTriangle,
    poor: XCircle,
  };
  const StatusIcon = statusIcons[status];

  return (
    <div className="p-4 rounded-lg bg-muted/50">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium">{label}</span>
        <StatusIcon className={cn('h-4 w-4', statusColors[status])} />
      </div>
      <div className="flex items-baseline gap-2 mb-2">
        <span className="text-2xl font-bold">
          {format === 'percent' ? formatScore(value) : `${Math.round(value)}${unit ? ' ' + unit : ''}`}
        </span>
        <span className="text-sm text-muted-foreground">ціль: {format === 'percent' ? `${target * 100}%` : `${target} ${unit}`}</span>
      </div>
      <Progress value={progress * 100} className="h-2" />
      <p className="text-xs text-muted-foreground mt-1">
        {progress >= 1 ? 'Ціль досягнута' : `${((1 - progress) * 100).toFixed(0)}% до цілі`}
      </p>
    </div>
  );
}

function StatRow({ label, mean, stdDev, count }: { label: string; mean: number; stdDev: number; count: number }) {
  return (
    <div className="flex items-center justify-between p-2 rounded bg-muted/50 text-sm">
      <span className="font-mono font-medium">{keyLabel(label)}</span>
      <div className="flex items-center gap-4 text-right">
        <span>{mean.toFixed(1)} мс</span>
        <span className="text-muted-foreground">±{stdDev.toFixed(1)}</span>
        <Badge variant="outline" className="text-xs">{count}</Badge>
      </div>
    </div>
  );
}

function keyLabel(keys: string) {
  return keys === ' ' ? 'Пробіл' : keys.replace(/ /g, '␣');
}

/** Flight time after a key, averaged over every digraph that starts with it. */
function flightAfterKey(
  digraphs: { digraph: string; mean: number; stdDev: number; count: number }[],
  key: string,
) {
  const after = digraphs.filter(({ digraph }) =>
    (digraph.startsWith('Backspace') ? 'Backspace' : digraph[0]) === key);
  const count = after.reduce((sum, item) => sum + item.count, 0);
  if (!count) return null;
  const average = (value: (item: (typeof after)[number]) => number) =>
    after.reduce((sum, item) => sum + value(item) * item.count, 0) / count;
  return { mean: average(item => item.mean), stdDev: average(item => item.stdDev) };
}

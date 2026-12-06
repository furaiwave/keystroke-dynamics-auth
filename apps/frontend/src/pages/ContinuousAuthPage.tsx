import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useKeystrokeRecorder } from '@/hooks/useKeystrokeRecorder';
import { useContinuousAuth } from '@/hooks/useContinuousAuth';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { 
  Activity, 
  Shield, 
  AlertTriangle, 
  Play,
  Pause,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatScore, getScoreColor, getDecisionColor, decisionLabels, sessionStatusLabels } from '@/lib/utils';
import type { VerificationResult, ContinuousAuthConfig } from '@keystroke-auth/shared';

const CHALLENGE_TEXTS = [
  'the quick brown fox jumps over the lazy dog',
  'pack my box with five dozen liquor jugs',
  'how vexingly quick daft zebras jump',
  'bright vixens jump; dozy fowl quack',
];

export function ContinuousAuthPage() {
  const [selectedText, setSelectedText] = useState(CHALLENGE_TEXTS[0]);
  const [config, setConfig] = useState<ContinuousAuthConfig>({
    verificationInterval: 30000,
    minSequencesForDecision: 3,
    riskThreshold: 0.7,
    challengeThreshold: 0.4,
    sessionTimeout: 30 * 60 * 1000,
    maxRiskBeforeLockout: 0.9,
  });
  
  const { data: profile, isLoading, isError, refetch } = useQuery({
    queryKey: ['keystrokeProfile'],
    queryFn: () => api.getProfile(),
  });

  const continuousAuth = useContinuousAuth();
  const { alerts, verificationHistory } = continuousAuth;
  const history = verificationHistory.slice(-50).reverse();

  const sendSequence = useMutation({
    mutationFn: continuousAuth.sendKeystrokes,
    onError: (error) => toast.error(error.message),
  });

  const recorder = useKeystrokeRecorder({
    targetText: selectedText,
    onSequenceComplete: sendSequence.mutate,
  });

  const { reset } = recorder;
  useEffect(() => { reset(); }, [continuousAuth.sessionId, reset]);

  const startSessionMutation = useMutation({
    mutationFn: continuousAuth.startSession,
    onSuccess: () => {
      toast.success('Безперервну перевірку розпочато');
    },
    onError: (error) => toast.error(error.message),
  });

  const stopSessionMutation = useMutation({
    mutationFn: continuousAuth.stopSession,
    onSuccess: () => {
      toast.success('Безперервну перевірку зупинено');
    },
    onError: (error) => toast.error(error.message),
  });

  if (isLoading) return <p role="status" className="text-muted-foreground">Завантажуємо профіль набору…</p>;
  if (isError) return <div role="alert" className="space-y-3">
    <p>Не вдалося завантажити профіль набору.</p>
    <Button variant="outline" onClick={() => void refetch()}>Спробувати ще раз</Button>
  </div>;

  if (!profile) {
    return (
      <div className="max-w-2xl mx-auto text-center py-12">
        <Shield className="h-16 w-16 text-muted-foreground/50 mx-auto mb-4" />
        <h1 className="text-2xl font-bold">Профіль набору відсутній</h1>
        <p className="text-muted-foreground mt-2 mb-6">
          Створіть профіль набору, щоб почати безперервну перевірку.
        </p>
        <Button asChild size="lg">
          <a href="/enrollment">Зареєструвати профіль</a>
        </Button>
      </div>
    );
  }

  const riskColor = continuousAuth.riskScore >= 0.7 ? 'text-red-600' : 
    continuousAuth.riskScore >= 0.4 ? 'text-yellow-600' : 'text-green-600';
  const riskBg = continuousAuth.riskScore >= 0.7 ? 'bg-red-100' : 
    continuousAuth.riskScore >= 0.4 ? 'bg-yellow-100' : 'bg-green-100';

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Безперервна перевірка</h1>
          <p className="text-muted-foreground">
            Перевіряйте особу за ритмом набору в реальному часі
          </p>
        </div>
        <Badge variant={continuousAuth.isConnected ? 'success' : 'destructive'} className="text-sm">
          {continuousAuth.isConnected ? 'Підключено' : 'Відключено'}
        </Badge>
      </div>

      {/* Session controls */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            Керування сеансом
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {!continuousAuth.sessionId ? (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="risk-threshold">Поріг ризику</Label>
                  <Input
                    type="number"
                    id="risk-threshold"
                    value={config.riskThreshold}
                    onChange={(e) => setConfig(prev => ({ ...prev, riskThreshold: Number(e.target.value) }))}
                    min="0.1"
                    max={config.maxRiskBeforeLockout}
                    step="0.05"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="session-timeout">Час бездіяльності (хв)</Label>
                  <Input
                    type="number"
                    id="session-timeout"
                    value={config.sessionTimeout / 60000}
                    onChange={(e) => setConfig(prev => ({ ...prev, sessionTimeout: Number(e.target.value) * 60000 }))}
                    min="5"
                    max="120"
                    step="5"
                  />
                </div>
              </div>
              <Button onClick={() => startSessionMutation.mutate(config)} className="w-full" size="lg" disabled={startSessionMutation.isPending || !continuousAuth.isConnected}>
                <Play className="h-4 w-4 mr-2" />
                {startSessionMutation.isPending ? 'Запускаємо…' : 'Почати безперервну перевірку'}
              </Button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Оцінка ризику */}
              <div className={cn('p-6 rounded-lg text-center', riskBg)}>
                <div className="flex items-center justify-center gap-2 mb-2">
                  <TrendingUp className={cn('h-6 w-6', riskColor)} />
                  <span className="text-sm font-medium text-muted-foreground">Оцінка ризику</span>
                </div>
                <div className="text-5xl font-bold" style={{ color: riskColor }}>
                  {(continuousAuth.riskScore * 100).toFixed(1)}%
                </div>
                <Progress value={continuousAuth.riskScore * 100} className="h-3 mt-4 max-w-md mx-auto" />
                <p className="text-sm text-muted-foreground mt-2">
                  Стан: <span className="font-medium">{continuousAuth.status ? sessionStatusLabels[continuousAuth.status] : 'Невідомий'}</span>
                </p>
              </div>

              {/* Session Info */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard title="Ідентифікатор сеансу" value={continuousAuth.sessionId?.slice(0, 8) + '...'} icon={<Activity className="h-4 w-4" />} />
                <StatCard title="Перевірки" value={history.length.toString()} icon={<Shield className="h-4 w-4" />} />
                <StatCard title="Сповіщення" value={alerts.length.toString()} icon={<AlertTriangle className="h-4 w-4" />} />
                <StatCard title="Стан сеансу" value={continuousAuth.sessionId ? 'Активний' : 'Неактивний'} icon={<Zap className="h-4 w-4" />} />
              </div>

              {/* Controls */}
              <div className="flex gap-3">
                <Button variant="destructive" onClick={() => stopSessionMutation.mutate()} disabled={stopSessionMutation.isPending || !continuousAuth.isConnected}>
                  <Pause className="h-4 w-4 mr-2" />
                  {stopSessionMutation.isPending ? 'Зупиняємо…' : 'Зупинити сеанс'}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Challenge selection */}
      {continuousAuth.sessionId && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-5 w-5" />
              Текст завдання
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid gap-2 sm:grid-cols-2">
              {CHALLENGE_TEXTS.map((text, index) => (
                <Button
                  key={index}
                  variant={selectedText === text ? 'default' : 'outline'}
                  className="w-full justify-start text-left"
                  onClick={() => setSelectedText(text)}
                  disabled={recorder.isRecording}
                >
                  <code lang="en" className="text-sm font-mono truncate block">{text}</code>
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Manual Typing Test */}
      {continuousAuth.sessionId && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Ручна перевірка
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="p-6 bg-muted/30 rounded-lg">
              <code lang="en" className="text-xl font-mono tracking-wide break-all">
                {selectedText}
              </code>
            </div>

            <div className="space-y-2">
              <Input
                ref={recorder.inputRef}
                value={recorder.typedText}
                onChange={() => {}}
                onKeyDown={recorder.handleKeyDown}
                onKeyUp={recorder.handleKeyUp}
                placeholder={recorder.isRecording ? 'Введіть текст…' : 'Натисніть «Почати набір»'}
                disabled={!recorder.isRecording}
                className="keystroke-input text-lg"
                autoComplete="off"
                spellCheck={false}
              />

              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Progress value={recorder.progress} className="flex-1 h-2" />
                <span>{recorder.progress.toFixed(0)}%</span>
              </div>

              <div className="flex gap-3">
                {!recorder.isRecording ? (
                  <Button onClick={() => recorder.startRecording()} className="flex-1" size="lg" disabled={sendSequence.isPending || !continuousAuth.isConnected || continuousAuth.status !== 'active'}>
                    <Activity className="h-4 w-4 mr-2" />
                    Почати набір
                  </Button>
                ) : (
                  <Button onClick={() => recorder.stopRecording()} className="flex-1" size="lg" disabled={recorder.typedText !== selectedText || sendSequence.isPending || !continuousAuth.isConnected || continuousAuth.status !== 'active'}>
                    <Shield className="h-4 w-4 mr-2" />
                    Надіслати на перевірку
                  </Button>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Verification history */}
      {continuousAuth.sessionId && (
        <Tabs defaultValue="history" className="space-y-4">
          <TabsList>
            <TabsTrigger value="history">Історія перевірок ({history.length})</TabsTrigger>
            <TabsTrigger value="alerts">Сповіщення ({alerts.length})</TabsTrigger>
          </TabsList>

          <TabsContent value="history">
            <Card>
              <CardContent className="pt-0">
                {history.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    Перевірок ще немає. Почніть набирати текст.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-96 overflow-y-auto">
                    {history.map((v, index) => (
                      <VerificationRow key={index} verification={v} index={index} historyLength={history.length} />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="alerts">
            <Card>
              <CardContent className="pt-0">
                {alerts.length === 0 ? (
                  <div className="text-center py-8 text-muted-foreground">
                    Сповіщень немає.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {alerts.map((alert, index) => (
                      <AlertRow key={index} alert={alert} />
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function StatCard({ title, value, icon }: { title: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="p-4 rounded-lg bg-muted/50 text-center">
      <div className="flex items-center justify-center gap-2 mb-1">
        <span className="text-muted-foreground">{icon}</span>
        <span className="text-sm text-muted-foreground">{title}</span>
      </div>
      <p className="text-lg font-bold truncate">{value}</p>
    </div>
  );
}

function VerificationRow({ verification, index, historyLength }: { verification: VerificationResult; index: number; historyLength: number }) {
  return (
    <div className={cn('flex items-center justify-between p-3 rounded-lg border', getDecisionColor(verification.decision))}>
      <div className="flex items-center gap-3">
        <Badge variant="outline" className="w-8 text-center">{historyLength - index}</Badge>
        <div className="flex items-center gap-2">
          <div className={cn('h-2 w-2 rounded-full', verification.decision === 'accept' ? 'bg-green-500' : 
            verification.decision === 'challenge' ? 'bg-yellow-500' : 'bg-red-500')} />
          <span className="text-sm font-medium capitalize">{decisionLabels[verification.decision] ?? 'Невідомий результат'}</span>
        </div>
      </div>
      <div className="flex items-center gap-4 text-sm">
        <span className={cn('font-medium', getScoreColor(verification.score))}>
          {formatScore(verification.score)}
        </span>
        <span className="text-muted-foreground">
          {new Date(verification.timestamp).toLocaleTimeString('uk-UA')}
        </span>
        <span className="text-muted-foreground">Ризик: +{(verification.riskContribution * 100).toFixed(1)}%</span>
      </div>
    </div>
  );
}

function AlertRow({ alert }: { alert: { level: 'warning' | 'critical'; message: string; actionRequired: boolean } }) {
  const risk = /^Risk score elevated: (\d+)%$/.exec(alert.message)?.[1];
  return (
    <div className={cn('p-3 rounded-lg border flex items-center justify-between gap-3', 
      alert.level === 'critical' ? 'border-red-500 bg-red-50' : 'border-yellow-500 bg-yellow-50')}>
    <div className="flex items-center gap-3">
      <div className={cn('h-2 w-2 rounded-full', alert.level === 'critical' ? 'bg-red-500' : 'bg-yellow-500')} />
      <div>
        <p className="font-medium">{alert.level === 'critical' ? 'Критичне сповіщення' : 'Попередження'}</p>
        <p className="text-sm text-muted-foreground">{risk ? `Підвищений ризик: ${risk}%` : 'Підвищений ризик у поточному сеансі.'}</p>
      </div>
    </div>
    {alert.actionRequired && (
      <Badge variant="destructive">Потрібна дія</Badge>
    )}
  </div>
  );
}
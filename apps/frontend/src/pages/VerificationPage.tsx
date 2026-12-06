import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useKeystrokeRecorder } from '@/hooks/useKeystrokeRecorder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { 
  CheckCircle, 
  XCircle, 
  Loader2,
  Keyboard,
  Shield,
  Eye,
  EyeOff,
  RefreshCw,
  Trash2,
  AlertCircle
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatScore, getScoreColor, getDecisionColor, decisionLabels } from '@/lib/utils';
import type { AnomalyFlag, AuthResponse, KeystrokeSequence } from '@keystroke-auth/shared';

const anomalyLabels: Record<AnomalyFlag['type'], string> = {
  timing_deviation: 'Нетипова тривалість натискання',
  speed_change: 'Зміна швидкості набору',
  pattern_mismatch: 'Ритм набору відрізняється від профілю',
  insufficient_data: 'Недостатньо даних для перевірки',
  replay_suspected: 'Підозра на повторне відтворення набору',
};

function formatAnomaly(flag: AnomalyFlag): string {
  const description = flag.description;
  if (description.startsWith('Hold time anomaly for ')) {
    return description
      .replace('Hold time anomaly for ', 'Нетипова тривалість натискання клавіші ')
      .replace(/(\d)ms/g, '$1 мс')
      .replace('(expected ', '(очікуване значення ');
  }
  if (description.startsWith('Typing speed deviation: ')) {
    return description.replace('Typing speed deviation: ', 'Відхилення швидкості набору: ')
      .replace(/CPM/g, 'симв./хв').replace(' vs profile ', ', у профілі ').replace('ratio: ', 'співвідношення: ');
  }
  if (description.startsWith('Rhythm pattern mismatch: ')) {
    return description.replace('Rhythm pattern mismatch: ', 'Ритм набору відрізняється від профілю: ')
      .replace(' vs profile ', ', у профілі ');
  }
  const sampleCount = /^Profile has only (\d+) samples/.exec(description)?.[1];
  if (sampleCount) return `У профілі мало зразків: ${sampleCount}. Рекомендовано щонайменше 10.`;
  return anomalyLabels[flag.type] ?? 'Аномалія набору';
}

const VERIFICATION_TEXTS = [
  'the quick brown fox jumps over the lazy dog',
  'pack my box with five dozen liquor jugs',
  'how vexingly quick daft zebras jump',
  'bright vixens jump; dozy fowl quack',
  'quick wafting zephyrs vex bold jim',
];

export function VerificationPage() {
  const queryClient = useQueryClient();
  const [selectedText, setSelectedText] = useState(VERIFICATION_TEXTS[0]);
  const [showPassword, setShowPassword] = useState(false);
  const [lastResult, setLastResult] = useState<AuthResponse | null>(null);
  const [isVerifying, setIsVerifying] = useState(false);

  const { data: profile, isLoading, isError, refetch } = useQuery({
    queryKey: ['keystrokeProfile'],
    queryFn: () => api.getProfile(),
  });

  const verifyMutation = useMutation({
    mutationFn: (sequence: KeystrokeSequence) => 
      api.verifySequence({ sequence, stage: 'verification', challengeText: selectedText }),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ['userStats'] });
      void queryClient.invalidateQueries({ queryKey: ['authHistory'] });
      setLastResult(result);
      setIsVerifying(false);
      if (result.success) {
        toast.success(`Перевірку пройдено. Оцінка ${formatScore(result.score)}`);
      } else {
        toast.error(decisionLabels[result.decision] ?? 'Перевірку не пройдено');
      }
    },
    onError: () => {
      setIsVerifying(false);
      toast.error('Не вдалося виконати перевірку');
    },
  });

  const recorder = useKeystrokeRecorder({
    targetText: selectedText,
    onSequenceComplete: (sequence) => {
      if (!isVerifying) {
        setIsVerifying(true);
        verifyMutation.mutate(sequence);
      }
    },
  });

  const deleteProfileMutation = useMutation({
    mutationFn: () => api.deleteProfile(),
    onSuccess: () => {
      recorder.reset();
      setLastResult(null);
      void queryClient.invalidateQueries({ queryKey: ['keystrokeProfile'] });
      void queryClient.invalidateQueries({ queryKey: ['userStats'] });
      void queryClient.invalidateQueries({ queryKey: ['enrollmentSession'] });
      toast.success('Профіль видалено');
    },
    onError: () => toast.error('Не вдалося видалити профіль'),
  });

  const handleVerify = () => {
    if (recorder.typedText !== selectedText) {
      toast.warning('Введіть повний текст завдання перед перевіркою');
      return;
    }
    recorder.stopRecording();
  };

  const handleRetry = () => {
    recorder.reset();
    setLastResult(null);
  };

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
          Створіть профіль набору, щоб підтвердити особу.
        </p>
        <Button asChild size="lg">
          <a href="/enrollment">Зареєструвати профіль</a>
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Підтвердження особи</h1>
        <p className="text-muted-foreground">
          Введіть текст завдання, щоб підтвердити особу за ритмом набору.
        </p>
      </div>

      {/* Profile Info */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Ваш профіль</CardTitle>
            <CardDescription>
              Якість: <span className={getScoreColor(profile.qualityScore)}>{formatScore(profile.qualityScore)}</span>
              · Зразки: {profile.sampleCount}
              · Швидкість: {profile.statistics.typingSpeed.toFixed(0)} симв./хв
            </CardDescription>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" aria-label="Оновити профіль" onClick={() => void refetch()}>
              <RefreshCw className="h-4 w-4" />
            </Button>
            <Button variant="destructive" size="sm" aria-label="Видалити профіль"
              disabled={deleteProfileMutation.isPending || isVerifying} onClick={() => {
              if (confirm('Видалити профіль набору? Після цього потрібно буде створити його знову.')) {
                deleteProfileMutation.mutate();
              }
            }}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
      </Card>

      {/* Challenge Selection */}
      <Card>
        <CardHeader>
          <CardTitle>Виберіть текст завдання</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {VERIFICATION_TEXTS.map((text, index) => (
              <Button
                key={index}
                variant={selectedText === text ? 'default' : 'outline'}
                className="w-full justify-start text-left"
                onClick={() => setSelectedText(text)}
                disabled={recorder.isRecording || isVerifying}
              >
                <code lang="en" className="text-sm font-mono truncate block">{text}</code>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Typing Area */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Keyboard className="h-5 w-5" />
            Введіть текст завдання
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-6 bg-muted/30 rounded-lg">
            <code lang="en" className="text-xl font-mono tracking-wide break-all">
              {selectedText}
            </code>
          </div>

          <div className="space-y-2">
            <Label htmlFor="verification-input">Поле для введення</Label>
            <div className="relative">
              <Input
                id="verification-input"
                ref={recorder.inputRef}
                value={recorder.typedText}
                onChange={() => {}}
                onKeyDown={recorder.handleKeyDown}
                onKeyUp={recorder.handleKeyUp}
                placeholder={recorder.isRecording ? 'Введіть текст…' : 'Натисніть «Почати набір»'}
                disabled={!recorder.isRecording || isVerifying || !!lastResult}
                className="keystroke-input text-lg pr-10"
                autoComplete="off"
                spellCheck={false}
                type={showPassword ? 'text' : 'password'}
              />
              <Button
                variant="ghost"
                size="icon"
                className="absolute right-2 top-1/2 -translate-y-1/2"
                aria-label={showPassword ? 'Приховати введений текст' : 'Показати введений текст'}
                onClick={() => setShowPassword(!showPassword)}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </Button>
            </div>

            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Progress value={recorder.progress} className="flex-1 h-2" />
              <span>{recorder.progress.toFixed(0)}%</span>
            </div>

            <div className="flex gap-3">
              {!recorder.isRecording && !lastResult ? (
                <Button onClick={() => recorder.startRecording()} disabled={isVerifying} className="flex-1" size="lg">
                  <Keyboard className="h-4 w-4 mr-2" />
                  Почати набір
                </Button>
              ) : recorder.isRecording && !lastResult ? (
                <Button onClick={handleVerify} className="flex-1" size="lg" variant="default">
                  <Shield className="h-4 w-4 mr-2" />
                  Підтвердити особу
                </Button>
              ) : lastResult ? (
                <>
                  <Button onClick={handleRetry} className="flex-1" size="lg" variant="outline">
                    <RefreshCw className="h-4 w-4 mr-2" />
                    Спробувати ще раз
                  </Button>
                </>
              ) : null}

              {isVerifying && (
                <Button variant="outline" disabled className="flex-1">
                  <Loader2 className="h-4 w-4 animate-spin mr-2" />
                  Перевіряємо…
                </Button>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Result */}
      {lastResult && (
        <Card className={cn('border-2', getDecisionColor(lastResult.decision).includes('green') ? 'border-green-500' : 
          getDecisionColor(lastResult.decision).includes('yellow') ? 'border-yellow-500' : 'border-red-500')}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {lastResult.success ? (
                <CheckCircle className="h-5 w-5 text-green-500" />
              ) : lastResult.decision === 'challenge' ? (
                <AlertCircle className="h-5 w-5 text-yellow-500" />
              ) : (
                <XCircle className="h-5 w-5 text-red-500" />
              )}
              {lastResult.success ? 'Перевірку пройдено' : 'Результат перевірки'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-muted/50">
                <p className="text-sm text-muted-foreground">Загальна оцінка</p>
                <p className="text-3xl font-bold" style={{ color: getScoreColor(lastResult.score) }}>
                  {formatScore(lastResult.score)}
                </p>
                <Progress value={lastResult.score * 100} className="h-2 mt-2" />
              </div>
              <div className="p-4 rounded-lg bg-muted/50">
                <p className="text-sm text-muted-foreground">Результат</p>
                <Badge className={cn('text-lg', getDecisionColor(lastResult.decision))}>
                  {decisionLabels[lastResult.decision] ?? 'Невідомий результат'}
                </Badge>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <ScoreCard title="Час утримання" score={lastResult.details.holdTimeScore} icon="⌨️" />
              <ScoreCard title="Інтервал між клавішами" score={lastResult.details.flightTimeScore} icon="➡️" />
              <ScoreCard title="Між натисканнями" score={lastResult.details.pressPressScore} icon="⏱️" />
              <ScoreCard title="Між відпусканнями" score={lastResult.details.releaseReleaseScore} icon="⏸️" />
            </div>

            {lastResult.details.anomalyFlags.length > 0 && (
              <div className="space-y-2">
                <h4 className="font-medium">Виявлені аномалії</h4>
                {lastResult.details.anomalyFlags.map((flag, index) => (
                  <Badge key={index} variant={
                    flag.severity === 'high' ? 'destructive' :
                    flag.severity === 'medium' ? 'warning' : 'secondary'
                  } className="text-xs">
                    {formatAnomaly(flag)}
                  </Badge>
                ))}
              </div>
            )}

            <div className="text-xs text-muted-foreground">
              Порівняно зі зразками профілю: {lastResult.details.comparedSamples}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ScoreCard({ title, score, icon }: { title: string; score: number; icon: string }) {
  return (
    <div className="p-3 rounded-lg bg-muted/50 text-center">
      <span className="text-lg">{icon}</span>
      <p className="text-xs text-muted-foreground">{title}</p>
      <p className="text-lg font-bold" style={{ color: getScoreColor(score) }}>
        {formatScore(score)}
      </p>
    </div>
  );
}

import { useState } from 'react';
import { isAxiosError } from 'axios';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useKeystrokeRecorder } from '@/hooks/useKeystrokeRecorder';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Link } from 'react-router-dom';
import { 
  CheckCircle, 
  AlertCircle,
  Keyboard,
  Target,
  Flag,
  ChevronRight
} from 'lucide-react';
import { toast } from 'sonner';
import { cn, formatScore, getScoreColor } from '@/lib/utils';
import { PageHeader } from '@/components/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import type { EnrollmentSession, EnrollmentStep, KeystrokeSequence } from '@keystroke-auth/shared';

const sessionKey = ['enrollmentSession'];

export function EnrollmentPage() {
  const queryClient = useQueryClient();
  const [completedSession, setCompletedSession] = useState<EnrollmentSession | null>(null);
  const [stepResult, setStepResult] = useState<{ success: boolean; quality: number; nextStep?: EnrollmentStep } | null>(null);
  const showResult = stepResult !== null;

  const enrollment = useQuery({
    queryKey: sessionKey,
    queryFn: () => api.getEnrollmentSession(),
  });
  const exercises = useQuery({
    queryKey: ['enrollmentSteps'],
    queryFn: () => api.getEnrollmentSteps(),
  });
  const profile = useQuery({
    queryKey: ['keystrokeProfile'],
    queryFn: () => api.getProfile(),
  });
  const session = completedSession ?? enrollment.data ?? null;

  const startEnrollmentMutation = useMutation({
    mutationFn: () => api.startEnrollment(),
    onMutate: () => queryClient.cancelQueries({ queryKey: sessionKey }),
    onSuccess: (data) => queryClient.setQueryData(sessionKey, data),
    onError: (error) => toast.error(isAxiosError(error) && error.response?.status === 409
      ? 'Профіль набору вже існує' : 'Не вдалося почати реєстрацію профілю'),
  });

  const submitSequenceMutation = useMutation({
    mutationFn: (sequence: KeystrokeSequence) => api.submitEnrollmentSequence(sequence),
    onMutate: () => queryClient.cancelQueries({ queryKey: sessionKey }),
    onSuccess: (data) => {
      queryClient.setQueryData(sessionKey, data.session.status === 'completed' ? null : data.session);
      setStepResult(data.stepResult);
      
      if (data.session.status === 'completed') {
        setCompletedSession(data.session);
        void queryClient.invalidateQueries({ queryKey: ['keystrokeProfile'] });
        void queryClient.invalidateQueries({ queryKey: ['userStats'] });
      }

      if (data.stepResult.success) {
        toast.success(`Крок ${data.session.currentStep} виконано. Якість ${(data.stepResult.quality * 100).toFixed(0)}%`);
      } else {
        toast.warning(`Якість зразка на кроці ${data.session.currentStep + 1} надто низька ${(data.stepResult.quality * 100).toFixed(0)}%`);
      }
    },
    onError: (error) => {
      if (isAxiosError(error) && error.response?.status === 409) {
        void queryClient.invalidateQueries({ queryKey: sessionKey });
        toast.error('Сеанс змінився. Завантажуємо актуальний крок.');
      } else {
        toast.error('Не вдалося надіслати зразок набору');
      }
    },
  });

  const cancelEnrollmentMutation = useMutation({
    mutationFn: () => api.cancelEnrollment(),
    onMutate: () => queryClient.cancelQueries({ queryKey: sessionKey }),
    onSuccess: () => {
      queryClient.setQueryData(sessionKey, null);
      setStepResult(null);
      recorder.reset();
      toast.success('Реєстрацію профілю скасовано');
    },
    onError: () => toast.error('Не вдалося скасувати реєстрацію профілю'),
  });

  const stepNumber = (session?.currentStep ?? 0) + (stepResult?.success ? 0 : 1);
  const exercise = exercises.data?.find(step => step.step === stepNumber);
  const challengeText = exercise?.challengeText ?? '';
  const isComplete = session?.status === 'completed';
  const isInProgress = session?.status === 'in_progress';

  const recorder = useKeystrokeRecorder({
    targetText: challengeText,
    onSequenceComplete: (sequence) => {
      submitSequenceMutation.mutate(sequence);
    },
  });

  const handleStart = () => {
    if (!isInProgress) {
      startEnrollmentMutation.mutate();
    }
  };

  const handleSubmit = () => {
    if (recorder.typedText !== challengeText) {
      toast.warning('Введіть повний текст завдання перед надсиланням');
      return;
    }
    recorder.stopRecording();
  };

  const handleNext = () => {
    if (stepResult?.nextStep) {
      recorder.reset();
      setStepResult(null);
    }
  };

  const handleRetry = () => {
    recorder.reset();
    setStepResult(null);
  };

  if (enrollment.isLoading || exercises.isLoading || profile.isLoading) {
    return <LoadingState>Завантажуємо вправи…</LoadingState>;
  }
  if (enrollment.isError || exercises.isError || profile.isError) {
    return (
      <ErrorState
        message="Не вдалося завантажити вправи або стан реєстрації."
        onRetry={() => { void enrollment.refetch(); void exercises.refetch(); void profile.refetch(); }}
      />
    );
  }
  if (!session && profile.data) {
    return (
      <EmptyState icon={CheckCircle} title="Профіль уже зареєстровано"
        description="Щоб пройти вправи знову, спершу видаліть профіль на сторінці «Профіль».">
        <Button asChild size="lg"><Link to="/verification">Підтвердити особу</Link></Button>
        <Button asChild size="lg" variant="outline"><Link to="/profile">Переглянути профіль</Link></Button>
      </EmptyState>
    );
  }
  if (!isComplete && !exercise) return <p role="alert">Поточна вправа недоступна.</p>;

  if (!session) {
    return (
      <div className="w-full space-y-6">
        <PageHeader
          title="Реєстрація профілю"
          description="Виконайте 10 вправ, щоб створити профіль набору. Система запам’ятає ваш звичний ритм набору."
        />

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Keyboard className="h-5 w-5" />
              Як зареєструвати профіль
            </CardTitle>
            <CardDescription>
              Введіть 10 різних фраз. Кожна допоможе системі точніше визначити ваш ритм набору.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              {exercises.data?.map(({ challengeText: text, step }) => (
                <div key={step} className="flex items-center gap-3 p-3 rounded-lg bg-muted/50">
                  <Badge variant="outline" className="w-8 text-center">{step}</Badge>
                  <code lang="en" className="text-sm font-mono flex-1 truncate">{text}</code>
                </div>
              ))}
            </div>
            <Button onClick={handleStart} disabled={startEnrollmentMutation.isPending} className="w-full" size="lg">
              {startEnrollmentMutation.isPending ? 'Розпочинаємо реєстрацію…' : 'Зареєструвати профіль'}
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (isComplete) {
    return (
      <div className="w-full space-y-6">
        <div className="text-center py-6">
          <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-4" />
          <h1 className="text-3xl font-bold tracking-tight">Реєстрацію завершено</h1>
          <p className="text-muted-foreground mt-2">
            Ваш профіль набору створено.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Профіль створено</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="p-4 rounded-lg bg-muted/50">
                <p className="text-sm text-muted-foreground">Зібрано зразків</p>
                <p className="text-2xl font-bold">{session.completedSequences.length}</p>
              </div>
              <div className="p-4 rounded-lg bg-muted/50">
                <p className="text-sm text-muted-foreground">Усього символів</p>
                <p className="text-2xl font-bold">
                  {session.completedSequences.reduce((sum, s) => sum + s.typedText.length, 0)}
                </p>
              </div>
            </div>
            <Button asChild className="w-full" size="lg">
              <Link to="/dashboard">Перейти до огляду</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const currentStep = session.currentStep;
  const progress = (currentStep / session.totalSteps) * 100;

  return (
    <div className="w-full space-y-6">
      {/* Progress Header */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-3xl font-bold tracking-tight">Реєстрація профілю</h1>
          <Badge variant="outline">Крок {stepNumber} із {session.totalSteps}</Badge>
        </div>
        <Progress value={progress} className="h-3" />
        <p className="text-sm text-muted-foreground mt-1">
          Виконано кроків: {currentStep} із {session.totalSteps}
        </p>
      </div>

      {/* Challenge Text */}
      <Card className="w-full">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Target className="h-5 w-5" />
            Введіть цей текст
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="p-6 bg-muted/30 rounded-lg w-full">
            <code lang="en" className="text-xl font-mono tracking-wide break-all">
              {challengeText}
            </code>
          </div>

          {/* Typing Area */}
          <div className="space-y-2">
            <Label htmlFor="keystroke-input">Поле для введення</Label>
            <Input
              id="keystroke-input"
              ref={recorder.inputRef}
              value={recorder.typedText}
              onChange={() => {}} // Controlled by recorder
              onKeyDown={recorder.handleKeyDown}
              onKeyUp={recorder.handleKeyUp}
              placeholder={recorder.isRecording ? 'Введіть текст…' : 'Натисніть «Почати набір»'}
              disabled={!recorder.isRecording || showResult || cancelEnrollmentMutation.isPending}
              className="keystroke-input text-lg"
              autoComplete="off"
              spellCheck={false}
            />
            
            {/* Progress bar */}
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Progress value={recorder.progress} className="flex-1 h-2" />
              <span>{recorder.progress.toFixed(0)}%</span>
            </div>

            {/* Controls */}
            <div className="flex gap-3">
              {!recorder.isRecording && !showResult ? (
                <Button onClick={() => recorder.startRecording()} disabled={submitSequenceMutation.isPending || cancelEnrollmentMutation.isPending} className="flex-1" size="lg">
                  <Keyboard className="h-4 w-4 mr-2" />
                  Почати набір
                </Button>
              ) : recorder.isRecording && !showResult ? (
                <Button onClick={handleSubmit} disabled={cancelEnrollmentMutation.isPending} className="flex-1" size="lg" variant="destructive">
                  <Flag className="h-4 w-4 mr-2" />
                  Завершити набір
                </Button>
              ) : showResult && stepResult?.success ? (
                <>
                  <Button onClick={handleNext} className="flex-1" size="lg">
                    Наступний крок <ChevronRight className="h-4 w-4 ml-2" />
                  </Button>
                </>
              ) : showResult && !stepResult?.success ? (
                <>
                  <Button onClick={handleRetry} className="flex-1" size="lg" variant="destructive">
                    Повторити крок
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Result Modal/Feedback */}
      {showResult && stepResult && (
        <Card className={cn('border-2', stepResult.success ? 'border-green-500' : 'border-yellow-500')}>
          <CardContent className="pt-6">
            <div className="text-center space-y-4">
              <div className={cn('mx-auto h-16 w-16 rounded-full flex items-center justify-center', stepResult.success ? 'bg-green-100' : 'bg-yellow-100')}>
                {stepResult.success ? (
                  <CheckCircle className="h-8 w-8 text-green-500" />
                ) : (
                  <AlertCircle className="h-8 w-8 text-yellow-500" />
                )}
              </div>
              <div>
                <h3 className="text-lg font-semibold">
                  {stepResult.success ? 'Крок виконано' : 'Якість нижча за потрібну'}
                </h3>
                <p className="text-muted-foreground">
                  Оцінка якості <span className={getScoreColor(stepResult.quality)}>{formatScore(stepResult.quality)}</span>
                  {exercise && (
                    <> · Потрібно {(exercise.minQuality * 100).toFixed(0)}%</>
                  )}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Completed steps */}
      {session.completedSequences.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Виконані кроки</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {session.completedSequences.map((seq, index) => (
                <div key={index} className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                  <div className="flex items-center gap-3">
                    <Badge variant="success" className="w-8 text-center">{index + 1}</Badge>
                    <code lang="en" className="text-sm font-mono truncate max-w-[200px]">{seq.typedText}</code>
                  </div>
                  <Badge variant="outline">{seq.typedText.length} симв.</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Cancel */}
      <div className="text-center">
        <Button variant="ghost" onClick={() => cancelEnrollmentMutation.mutate()} disabled={cancelEnrollmentMutation.isPending || submitSequenceMutation.isPending}>
          Скасувати реєстрацію
        </Button>
      </div>
    </div>
  );
}

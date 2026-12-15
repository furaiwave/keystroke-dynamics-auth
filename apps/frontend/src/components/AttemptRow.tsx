import type { AuthAttempt } from '@keystroke-auth/shared';
import { Badge } from '@/components/ui/badge';
import { cn, decisionLabels, formatScore, getDecisionColor, getScoreColor, stageLabels } from '@/lib/utils';

export function AttemptRow({ attempt }: { attempt: AuthAttempt }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
      <div>
        <p className="text-sm font-medium">{stageLabels[attempt.stage] ?? 'Перевірка'}</p>
        <p className="text-xs text-muted-foreground">
          {new Date(attempt.timestamp).toLocaleString('uk-UA')}
        </p>
      </div>
      <div className="flex items-center gap-4">
        <span className={cn('text-sm font-medium', getScoreColor(attempt.score))}>
          {formatScore(attempt.score)}
        </span>
        <Badge className={cn('border-transparent', getDecisionColor(attempt.decision))} variant="outline">
          {decisionLabels[attempt.decision] ?? 'Невідомий результат'}
        </Badge>
      </div>
    </div>
  );
}

import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

export function LoadingState({ children }: { children: ReactNode }) {
  return <p role="status" className="text-muted-foreground">{children}</p>;
}

export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="space-y-3">
      <p>{message}</p>
      <Button variant="outline" onClick={onRetry}>Спробувати ще раз</Button>
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, children }: {
  icon: LucideIcon;
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center py-12 pt-12 text-center">
        <Icon aria-hidden="true" className="mb-4 h-14 w-14 text-muted-foreground/50" />
        <h1 className="text-2xl font-bold">{title}</h1>
        <p className="mt-2 text-muted-foreground">{description}</p>
        {children && <div className="mt-6 flex flex-wrap justify-center gap-3">{children}</div>}
      </CardContent>
    </Card>
  );
}

export function NoProfile({ icon, description }: { icon: LucideIcon; description: string }) {
  return (
    <EmptyState icon={icon} title="Профіль набору відсутній" description={description}>
      <Button asChild size="lg">
        <Link to="/enrollment">Зареєструвати профіль</Link>
      </Button>
    </EmptyState>
  );
}

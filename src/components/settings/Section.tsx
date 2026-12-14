import type { ReactNode } from 'react';
import { Card } from '@/components/ui';

/** A titled settings card; `id` makes it reachable as /settings#id. */
export function Section({ id, icon, title, children, description }: { id?: string; icon: ReactNode; title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <Card className="scroll-mt-24" {...(id ? { id } : {})}>
      <h2 className="section-title flex items-center gap-2"><span className="text-accent">{icon}</span>{title}</h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-3">{children}</div>
    </Card>
  );
}

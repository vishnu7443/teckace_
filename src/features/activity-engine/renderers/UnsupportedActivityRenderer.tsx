import { ShieldAlert } from 'lucide-react';
import { Card } from '@/components/ui/Card';

export function UnsupportedActivityRenderer({ activityType }: { activityType: string }) {
  return (
    <Card className="border-status-warning/35 p-5">
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-status-warning" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-medium text-ink-50">
            Unsupported Activity Format ({activityType})
          </p>
          <p className="text-xs text-ink-400">
            This activity specifies an extension module not yet registered in the current frontend
            build. No unsafe evaluation has been attempted.
          </p>
        </div>
      </div>
    </Card>
  );
}

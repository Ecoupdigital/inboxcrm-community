import { lazy, Suspense } from 'react';
import { Link } from 'react-router-dom';
import { Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AttendanceAutoAssignSection } from '@/components/settings/AttendanceAutoAssignSection';
import { AttendanceAttendantsTable } from '@/components/settings/AttendanceAttendantsTable';
import { Skeleton } from '@/components/ui/skeleton';

const BusinessHoursSection = lazy(() =>
  import('@/components/settings/BusinessHoursSection')
    .then((m) => ({ default: m.BusinessHoursSection }))
    .catch(() => ({ default: () => null }))
);

export default function AttendanceSettings() {
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between">
        <div>
          <h2 className="text-2xl font-bold">Atendimento</h2>
          <p className="text-muted-foreground">
            Configure como conversas sao distribuidas aos atendentes humanos.
          </p>
        </div>
        <Button variant="outline" asChild>
          <Link to="/app/settings/attendance/monitoring">
            <Activity className="h-4 w-4 mr-2" />
            Ver monitoramento ao vivo
          </Link>
        </Button>
      </div>

      <AttendanceAutoAssignSection />

      <Suspense fallback={<Skeleton className="h-32 w-full" />}>
        <BusinessHoursSection />
      </Suspense>

      <AttendanceAttendantsTable />
    </div>
  );
}

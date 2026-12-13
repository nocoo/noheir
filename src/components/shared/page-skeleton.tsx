import { LayerCard } from "@nocoo/basalt";
import { Skeleton } from "@nocoo/basalt/components/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="space-y-basalt-layout-lg" aria-busy="true">
      <div className="space-y-2">
        <Skeleton variant="line" className="w-40" />
        <Skeleton variant="line" className="w-64" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} variant="block" height={104} />
        ))}
      </div>
      <LayerCard>
        <LayerCard.Body>
          <Skeleton variant="block" height={340} />
        </LayerCard.Body>
      </LayerCard>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Skeleton variant="block" height={240} />
        <Skeleton variant="block" height={240} />
      </div>
    </div>
  );
}

export function WorkspaceSkeleton() {
  return (
    <div className="space-y-basalt-layout-lg" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton variant="line" className="w-44" />
        <Skeleton variant="block" height={34} className="w-72" />
      </div>
      <Skeleton variant="block" height={56} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} variant="block" height={84} />
        ))}
      </div>
    </div>
  );
}

export function FormSkeleton() {
  return (
    <div className="space-y-basalt-layout-lg" aria-busy="true">
      <Skeleton variant="line" className="w-40" />
      {[0, 1].map((i) => (
        <LayerCard key={i}>
          <LayerCard.Body className="space-y-4">
            <Skeleton variant="line" className="w-36" />
            <Skeleton variant="block" height={40} />
            <Skeleton variant="block" height={40} />
          </LayerCard.Body>
        </LayerCard>
      ))}
    </div>
  );
}

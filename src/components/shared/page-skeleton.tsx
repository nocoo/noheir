import { LayerCard } from "@nocoo/basalt";
import { Skeleton } from "@nocoo/basalt/components/skeleton";

export function DashboardSkeleton() {
  return (
    <div className="space-y-basalt-layout" aria-busy="true">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <Skeleton variant="block" width={156} height={28} />
          <Skeleton variant="line" width={260} height={14} />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton variant="block" width={88} height={32} />
          <Skeleton variant="block" width={88} height={32} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <LayerCard key={i}>
            <LayerCard.Body className="space-y-3 p-4">
              <div className="flex items-center gap-2">
                <Skeleton variant="circle" width={16} height={16} />
                <Skeleton variant="line" width={72} height={12} />
              </div>
              <Skeleton variant="block" width={132} height={28} />
              <Skeleton variant="line" width={96} height={12} />
            </LayerCard.Body>
          </LayerCard>
        ))}
      </div>

      <LayerCard>
        <LayerCard.Header className="flex-col items-start gap-2">
          <Skeleton variant="line" width={180} height={16} />
          <Skeleton variant="line" width={280} height={12} />
        </LayerCard.Header>
        <LayerCard.Body>
          <Skeleton variant="block" width="100%" height={280} />
        </LayerCard.Body>
      </LayerCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {[0, 1].map((card) => (
          <LayerCard key={card}>
            <LayerCard.Header className="flex-col items-start gap-2">
              <Skeleton variant="line" width={136} height={16} />
              <Skeleton variant="line" width={200} height={12} />
            </LayerCard.Header>
            <LayerCard.Body className="space-y-3">
              {[0, 1, 2, 3].map((row) => (
                <div key={row} className="flex items-center justify-between gap-4">
                  <Skeleton variant="line" width={120} height={14} />
                  <Skeleton variant="line" width={76} height={14} />
                </div>
              ))}
            </LayerCard.Body>
          </LayerCard>
        ))}
      </div>
    </div>
  );
}

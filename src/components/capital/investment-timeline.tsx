import { useMemo } from "react";

interface Segment {
  label: string;
  startDate: Date;
  endDate: Date;
  type: "locked" | "open";
}

interface InvestmentTimelineProps {
  latestInvestDate: string;
  lockPeriodDays: number;
  openDays?: number | null;
  cycleDays?: number | null;
}

const addDays = (date: Date, days: number) => {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
};

const formatDate = (date: Date) => `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;

export function InvestmentTimeline({
  latestInvestDate,
  lockPeriodDays,
  openDays,
  cycleDays,
}: InvestmentTimelineProps) {
  const { segments, today, timelineStart, timelineEnd } = useMemo(() => {
    const investDate = new Date(`${latestInvestDate.slice(0, 10)}T00:00:00Z`);
    const unlockDate = addDays(investDate, lockPeriodDays);
    const now = new Date(
      `${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Shanghai" })}T00:00:00Z`,
    );
    const segs: Segment[] = [
      { label: "初始锁定", startDate: investDate, endDate: unlockDate, type: "locked" },
    ];

    if (openDays != null && cycleDays != null && openDays > 0 && cycleDays > 0) {
      const lockedDays = cycleDays - openDays;
      let cursor = unlockDate;
      for (let i = 0; i < 3; i++) {
        const openEnd = addDays(cursor, openDays);
        segs.push({ label: `开放${i + 1}`, startDate: cursor, endDate: openEnd, type: "open" });
        const lockEnd = addDays(openEnd, lockedDays);
        segs.push({ label: `锁定${i + 1}`, startDate: openEnd, endDate: lockEnd, type: "locked" });
        cursor = lockEnd;
      }
    } else {
      segs.push({
        label: "可用",
        startDate: unlockDate,
        endDate: addDays(unlockDate, 90),
        type: "open",
      });
    }

    const first = segs[0];
    const last = segs[segs.length - 1];
    return {
      segments: segs,
      today: now,
      timelineStart: first ? first.startDate : now,
      timelineEnd: last ? last.endDate : now,
    };
  }, [latestInvestDate, lockPeriodDays, openDays, cycleDays]);

  const totalMs = timelineEnd.getTime() - timelineStart.getTime();
  if (totalMs <= 0) return null;

  const todayOffset = ((today.getTime() - timelineStart.getTime()) / totalMs) * 100;
  const showToday = todayOffset >= 0 && todayOffset <= 100;

  return (
    <div className="space-y-2">
      <div className="relative flex h-6 overflow-hidden rounded-md">
        {segments.map((seg) => {
          const width = ((seg.endDate.getTime() - seg.startDate.getTime()) / totalMs) * 100;
          if (width <= 0) return null;
          return (
            <div
              key={`${seg.type}-${seg.startDate.getTime()}`}
              className={
                seg.type === "locked"
                  ? "bg-basalt-destructive/20 text-basalt-destructive flex items-center justify-center"
                  : "bg-basalt-success/20 text-basalt-success flex items-center justify-center"
              }
              style={{ width: `${width}%` }}
              title={`${seg.label}: ${formatDate(seg.startDate)} - ${formatDate(seg.endDate)}`}
            >
              {width > 8 && (
                <span className="truncate px-1 text-basalt-sm font-medium">{seg.label}</span>
              )}
            </div>
          );
        })}
        {showToday && (
          <div
            className="border-basalt-foreground/60 absolute top-0 h-full w-px border-l-2 border-dashed"
            style={{ left: `${todayOffset}%` }}
          />
        )}
      </div>

      <div className="text-basalt-muted-foreground relative h-4 text-basalt-sm tabular-nums">
        <span className="absolute left-0">{formatDate(timelineStart)}</span>
        {showToday && (
          <span
            className="text-basalt-foreground absolute -translate-x-1/2 font-medium"
            style={{ left: `${todayOffset}%` }}
          >
            今天
          </span>
        )}
        <span className="absolute right-0">{formatDate(timelineEnd)}</span>
      </div>
    </div>
  );
}

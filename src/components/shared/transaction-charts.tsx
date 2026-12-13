import { Cell, Pie, PieChart, Tooltip } from "recharts";
import { ChartBox, ChartTip } from "@/components/shared/ui-primitives";
import { formatCurrencyFull } from "@/lib/chart-config";
import { CHART_COLORS, chart } from "@/lib/palette";
import { cn } from "@/lib/utils";

export function DonutChart({
  data,
  height = "h-[180px]",
  outerRadius = 70,
  innerRadius = 38,
  showLabels,
}: {
  data: Array<{ name: string; value: number; percentage: number }>;
  height?: string;
  outerRadius?: number;
  innerRadius?: number;
  showLabels?: boolean;
}) {
  return data.length > 0 ? (
    <ChartBox height={height}>
      <PieChart {...(showLabels ? { margin: { top: 8, right: 32, bottom: 8, left: 32 } } : {})}>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          cx="50%"
          cy="50%"
          outerRadius={outerRadius}
          innerRadius={innerRadius}
          paddingAngle={2}
          isAnimationActive={false}
          {...(showLabels
            ? {
                label: ({ name, percent }: { name?: string | number; percent?: number }) =>
                  `${String(name ?? "")} ${((percent ?? 0) * 100).toFixed(1)}%`,
              }
            : {})}
        >
          {data.map((entry, i) => (
            <Cell key={entry.name} fill={CHART_COLORS[i % CHART_COLORS.length] ?? chart.steel} />
          ))}
        </Pie>
        <Tooltip
          content={({ active, payload }) => {
            const d = active
              ? (payload?.[0]?.payload as
                  | { name: string; value: number; percentage: number }
                  | undefined)
              : undefined;
            return d ? (
              <ChartTip>
                <p className="font-medium">{d.name}</p>
                <p className="text-basalt-muted-foreground">
                  {formatCurrencyFull(d.value)} ({d.percentage.toFixed(1)}%)
                </p>
              </ChartTip>
            ) : null;
          }}
        />
      </PieChart>
    </ChartBox>
  ) : (
    <div
      className={cn(
        height,
        "flex items-center justify-center text-basalt-sm text-basalt-muted-foreground",
      )}
    >
      暂无数据
    </div>
  );
}

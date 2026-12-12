import { Button, LayerCard } from "@nocoo/basalt";
import { ChevronDown, ChevronRight, FileText } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { formatCurrencyFull } from "@/lib/chart-config";

export interface CategoryTransaction {
  date: string;
  amount: number;
}

export interface TertiaryCategory {
  name: string;
  total: number;
  transactions?: CategoryTransaction[] | undefined;
}

export interface SecondaryCategory {
  name: string;
  total: number;
  tertiaryList: TertiaryCategory[];
}

export interface PrimaryCategoryGroup {
  primary: string;
  total: number;
  percentage: number;
  secondaryCategories: SecondaryCategory[];
}

export interface CategoryDetailListProps {
  title: string;
  description: string;
  detailList: PrimaryCategoryGroup[];
  colorHex: string;
  colorClass: string;
  totalAmount: number;
  colors: string[];
}

function ProportionBar({
  pct,
  color,
  opacity = 1,
}: {
  pct: number;
  color: string;
  opacity?: number;
}) {
  return (
    <div className="bg-basalt-muted h-2 w-32 shrink-0 overflow-hidden rounded-full">
      <div
        className="h-full rounded-full transition-[width]"
        style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color, opacity }}
      />
    </div>
  );
}

export function CategoryDetailList({
  title,
  description,
  detailList,
  colorHex,
  colorClass,
  colors,
}: CategoryDetailListProps) {
  const initialCollapsed = useMemo(() => {
    const keys = new Set<string>();
    for (const cat of detailList) {
      for (const sub of cat.secondaryCategories) {
        keys.add(`${cat.primary}-${sub.name}`);
        for (const t of sub.tertiaryList) keys.add(`${cat.primary}-${sub.name}-${t.name}`);
      }
    }
    return keys;
  }, [detailList]);

  const [collapsed, setCollapsed] = useState<Set<string>>(initialCollapsed);

  const toggle = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const safeColors = colors.length > 0 ? colors : ["#64748b"];

  return (
    <LayerCard>
      <LayerCard.Header className="flex-col items-stretch gap-1">
        <h3 className="text-basalt-foreground flex items-center gap-2 text-lg font-semibold leading-none tracking-tight">
          <FileText className="text-basalt-primary size-5" />
          {title}
        </h3>
        <p className="text-basalt-muted-foreground text-sm">{description}</p>
      </LayerCard.Header>
      <LayerCard.Body className="min-h-0 flex-1 space-y-4">
        {detailList.map((cat, i) => {
          const primaryColor = safeColors[i % safeColors.length] ?? safeColors[0] ?? "#64748b";
          return (
            <div key={cat.primary} className="overflow-hidden rounded-lg">
              <div className="bg-basalt-muted/30 flex items-center gap-3 px-3 py-2">
                <div
                  className="size-3 shrink-0 rounded-sm"
                  style={{ backgroundColor: primaryColor }}
                />
                <span className="flex-1 font-medium">{cat.primary}</span>
                <ProportionBar pct={cat.percentage} color={primaryColor} />
                <span
                  className={`w-28 shrink-0 text-right font-semibold tabular-nums ${colorClass}`}
                >
                  {formatCurrencyFull(cat.total)}
                </span>
              </div>

              {cat.secondaryCategories.length > 0 && (
                <div className="ml-6 mt-2 space-y-1">
                  {cat.secondaryCategories.map((sub) => {
                    const subKey = `${cat.primary}-${sub.name}`;
                    const isSubCollapsed = collapsed.has(subKey);
                    const subPct = cat.total > 0 ? (sub.total / cat.total) * 100 : 0;

                    return (
                      <div key={sub.name} className="overflow-hidden rounded-lg">
                        <Button
                          type="button"
                          variant="ghost"
                          aria-expanded={!isSubCollapsed}
                          onClick={() => toggle(subKey)}
                          className="w-full justify-start gap-3 text-left"
                        >
                          {isSubCollapsed ? (
                            <ChevronRight className="text-basalt-muted-foreground size-4 shrink-0" />
                          ) : (
                            <ChevronDown className="text-basalt-muted-foreground size-4 shrink-0" />
                          )}
                          <span className="text-basalt-muted-foreground flex-1 text-sm font-medium">
                            {sub.name}
                          </span>
                          <ProportionBar pct={subPct} color={colorHex} />
                          <span
                            className={`w-28 shrink-0 text-right text-sm tabular-nums ${colorClass}`}
                          >
                            {formatCurrencyFull(sub.total)}
                          </span>
                        </Button>

                        {!isSubCollapsed && sub.tertiaryList.length > 0 && (
                          <div className="ml-8 space-y-1">
                            {sub.tertiaryList.map((tertiary) => {
                              const tKey = `${cat.primary}-${sub.name}-${tertiary.name}`;
                              const isTCollapsed = collapsed.has(tKey);
                              const tPct = sub.total > 0 ? (tertiary.total / sub.total) * 100 : 0;

                              return (
                                <div key={tertiary.name} className="overflow-hidden rounded-lg">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    aria-expanded={!isTCollapsed}
                                    onClick={() => toggle(tKey)}
                                    className="w-full justify-start gap-3 text-left"
                                  >
                                    {isTCollapsed ? (
                                      <ChevronRight className="text-basalt-muted-foreground size-4 shrink-0" />
                                    ) : (
                                      <ChevronDown className="text-basalt-muted-foreground size-4 shrink-0" />
                                    )}
                                    <span className="text-basalt-muted-foreground flex-1 text-sm">
                                      {tertiary.name}
                                    </span>
                                    <ProportionBar pct={tPct} color={colorHex} opacity={0.7} />
                                    <span
                                      className={`w-28 shrink-0 text-right text-sm tabular-nums ${colorClass}`}
                                    >
                                      {formatCurrencyFull(tertiary.total)}
                                    </span>
                                  </Button>

                                  {!isTCollapsed &&
                                    tertiary.transactions?.map((tx, idx) => {
                                      const txPct =
                                        tertiary.total > 0 ? (tx.amount / tertiary.total) * 100 : 0;
                                      return (
                                        <div
                                          // biome-ignore lint/suspicious/noArrayIndexKey: CategoryTransaction has no stable id
                                          key={`${tx.date}-${idx}`}
                                          className="hover:bg-basalt-muted/10 flex items-center gap-3 rounded px-3 py-2 transition-colors"
                                        >
                                          <span className="text-basalt-muted-foreground w-24 shrink-0 text-sm tabular-nums">
                                            {tx.date}
                                          </span>
                                          <div className="flex-1" />
                                          <ProportionBar
                                            pct={txPct}
                                            color={colorHex}
                                            opacity={0.4}
                                          />
                                          <span
                                            className={`w-28 shrink-0 text-right text-sm tabular-nums ${colorClass}`}
                                          >
                                            {formatCurrencyFull(tx.amount)}
                                          </span>
                                        </div>
                                      );
                                    })}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </LayerCard.Body>
    </LayerCard>
  );
}

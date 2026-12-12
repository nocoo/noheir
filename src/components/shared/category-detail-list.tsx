import { Button } from "@nocoo/basalt";
import { ChevronDown, ChevronRight, FileText } from "@nocoo/basalt/icons";
import { useMemo, useState } from "react";
import { SectionCard } from "@/components/shared/ui-primitives";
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

function Bar({ pct, color, opacity = 1 }: { pct: number; color: string; opacity?: number }) {
  return (
    <div className="h-2 w-32 shrink-0 overflow-hidden rounded-full bg-basalt-muted">
      <div
        className="h-full rounded-full transition-[width]"
        style={{ width: `${Math.min(Math.max(pct, 0), 100)}%`, backgroundColor: color, opacity }}
      />
    </div>
  );
}

function CollapsibleRow({
  label,
  total,
  pct,
  color,
  colorClass,
  opacity = 1,
  collapsed,
  onToggle,
  bold,
  children,
}: {
  label: string;
  total: number;
  pct: number;
  color: string;
  colorClass: string;
  opacity?: number;
  collapsed: boolean;
  onToggle: () => void;
  bold?: boolean;
  children?: React.ReactNode;
}) {
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <div className="overflow-hidden rounded-basalt-md">
      <Button
        type="button"
        variant="ghost"
        aria-expanded={!collapsed}
        onClick={onToggle}
        className="w-full justify-start gap-3 text-left"
      >
        <Chevron className="size-4 shrink-0 text-basalt-muted-foreground" />
        <span
          className={`flex-1 text-basalt-sm text-basalt-muted-foreground ${bold ? "font-medium" : ""}`}
        >
          {label}
        </span>
        <Bar pct={pct} color={color} opacity={opacity} />
        <span className={`w-28 shrink-0 text-right text-basalt-sm tabular-nums ${colorClass}`}>
          {formatCurrencyFull(total)}
        </span>
      </Button>
      {!collapsed && children}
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
}: {
  title: string;
  description: string;
  detailList: PrimaryCategoryGroup[];
  colorHex: string;
  colorClass: string;
  totalAmount: number;
  colors: string[];
}) {
  const initialCollapsed = useMemo(() => {
    const keys = new Set<string>();
    for (const cat of detailList)
      for (const sub of cat.secondaryCategories) {
        keys.add(`${cat.primary}-${sub.name}`);
        for (const t of sub.tertiaryList) keys.add(`${cat.primary}-${sub.name}-${t.name}`);
      }
    return keys;
  }, [detailList]);
  const [collapsed, setCollapsed] = useState(initialCollapsed);
  const toggle = (k: string) =>
    setCollapsed((p) => {
      const n = new Set(p);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const palette = colors.length > 0 ? colors : ["#64748b"];

  return (
    <SectionCard
      title={
        <>
          <FileText className="size-5 text-basalt-primary" />
          {title}
        </>
      }
      description={description}
      bodyClassName="space-y-4"
    >
      {detailList.map((cat, i) => {
        const primaryColor = palette[i % palette.length] ?? "#64748b";
        return (
          <div key={cat.primary} className="overflow-hidden rounded-basalt-md">
            <div className="flex items-center gap-3 bg-basalt-muted/30 px-3 py-2">
              <div
                className="size-3 shrink-0 rounded-sm"
                style={{ backgroundColor: primaryColor }}
              />
              <span className="flex-1 font-medium">{cat.primary}</span>
              <Bar pct={cat.percentage} color={primaryColor} />
              <span className={`w-28 shrink-0 text-right font-semibold tabular-nums ${colorClass}`}>
                {formatCurrencyFull(cat.total)}
              </span>
            </div>
            {cat.secondaryCategories.length > 0 && (
              <div className="ml-6 mt-2 space-y-1">
                {cat.secondaryCategories.map((sub) => {
                  const subKey = `${cat.primary}-${sub.name}`;
                  return (
                    <CollapsibleRow
                      key={sub.name}
                      label={sub.name}
                      total={sub.total}
                      pct={cat.total > 0 ? (sub.total / cat.total) * 100 : 0}
                      color={colorHex}
                      colorClass={colorClass}
                      collapsed={collapsed.has(subKey)}
                      onToggle={() => toggle(subKey)}
                      bold
                    >
                      {sub.tertiaryList.length > 0 && (
                        <div className="ml-8 space-y-1">
                          {sub.tertiaryList.map((t) => {
                            const tKey = `${subKey}-${t.name}`;
                            return (
                              <CollapsibleRow
                                key={t.name}
                                label={t.name}
                                total={t.total}
                                pct={sub.total > 0 ? (t.total / sub.total) * 100 : 0}
                                color={colorHex}
                                colorClass={colorClass}
                                opacity={0.7}
                                collapsed={collapsed.has(tKey)}
                                onToggle={() => toggle(tKey)}
                              >
                                {t.transactions?.map((tx, idx) => (
                                  <div
                                    // biome-ignore lint/suspicious/noArrayIndexKey: CategoryTransaction has no stable id
                                    key={`${tx.date}-${idx}`}
                                    className="flex items-center gap-3 rounded px-3 py-2 transition-colors hover:bg-basalt-muted/10"
                                  >
                                    <span className="w-24 shrink-0 text-basalt-sm text-basalt-muted-foreground tabular-nums">
                                      {tx.date}
                                    </span>
                                    <div className="flex-1" />
                                    <Bar
                                      pct={t.total > 0 ? (tx.amount / t.total) * 100 : 0}
                                      color={colorHex}
                                      opacity={0.4}
                                    />
                                    <span
                                      className={`w-28 shrink-0 text-right text-basalt-sm tabular-nums ${colorClass}`}
                                    >
                                      {formatCurrencyFull(tx.amount)}
                                    </span>
                                  </div>
                                ))}
                              </CollapsibleRow>
                            );
                          })}
                        </div>
                      )}
                    </CollapsibleRow>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </SectionCard>
  );
}

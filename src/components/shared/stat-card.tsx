import { StatCard as BasaltStatCard } from "@nocoo/basalt/components/stat-card";
import { cn } from "@/lib/utils";

interface StatCardProps {
  title: string;
  value: string;
  icon: React.ElementType;
  variant: "income" | "expense" | "warning" | "primary";
  subtitle?: string;
}

const VARIANT_STYLES: Record<StatCardProps["variant"], { value: string; icon: string }> = {
  income: { value: "text-income", icon: "text-income" },
  expense: { value: "text-expense", icon: "text-expense" },
  warning: { value: "text-basalt-warning", icon: "text-basalt-warning" },
  primary: { value: "text-basalt-foreground", icon: "text-basalt-primary" },
};

export function StatCard({ title, value, icon: Icon, variant, subtitle }: StatCardProps) {
  const styles = VARIANT_STYLES[variant];
  return (
    <BasaltStatCard
      title={title}
      icon={<Icon />}
      iconColor={styles.icon}
      {...(subtitle ? { subtitle } : {})}
      ariaLabel={`${title} ${value}`}
      status={
        <p
          data-slot="stat-card-value"
          className={cn(
            "truncate font-display text-basalt-xl leading-tight font-semibold tabular-nums",
            styles.value,
          )}
        >
          {value}
        </p>
      }
    />
  );
}

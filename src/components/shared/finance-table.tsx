import {
  DataTable,
  type DataTableColumn,
  type DataTableProps,
} from "@nocoo/basalt/components/data-table";
import { Empty } from "@nocoo/basalt/components/empty";
import type { ReactNode } from "react";

export type { DataTableColumn };

export function FinanceDataTable<T>({
  emptyTitle = "暂无记录",
  emptyDescription,
  pageSize = 20,
  density = "compact",
  edge = "attached",
  ...rest
}: Omit<DataTableProps<T>, "empty"> & {
  emptyTitle?: string;
  emptyDescription?: string;
  empty?: ReactNode;
}) {
  return (
    <DataTable<T>
      pageSize={pageSize}
      density={density}
      edge={edge}
      retryLabel="重试"
      empty={
        rest.empty ?? (
          <div className="py-8">
            <Empty
              size="sm"
              title={emptyTitle}
              {...(emptyDescription ? { description: emptyDescription } : {})}
            />
          </div>
        )
      }
      {...rest}
    />
  );
}

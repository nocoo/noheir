import { PageHeader } from "@nocoo/basalt/components/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@nocoo/basalt/components/tabs";
import { ArrowRightLeft, FileUp } from "@nocoo/basalt/icons";
import { LedgerImport } from "./ledger-import";

export function ImportClient() {
  return (
    <div className="space-y-6">
      <PageHeader title="数据导入" description="从 CSV 文件按单年原子导入收支流水和转账数据" />

      <Tabs defaultValue="transaction" className="w-full">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="transaction" className="gap-2">
            <FileUp className="size-4" />
            收支流水
          </TabsTrigger>
          <TabsTrigger value="transfer" className="gap-2">
            <ArrowRightLeft className="size-4" />
            转账数据
          </TabsTrigger>
        </TabsList>

        <TabsContent value="transaction" className="mt-4">
          <LedgerImport kind="transaction" />
        </TabsContent>

        <TabsContent value="transfer" className="mt-4">
          <LedgerImport kind="transfer" />
        </TabsContent>
      </Tabs>
    </div>
  );
}

import { afterEach, describe, expect, it, vi } from "bun:test";

import { FinanceApiClient, FinanceApiError } from "@/lib/finance-api";

const res = (data: unknown = {}, meta = {}) =>
  new Response(JSON.stringify({ data, meta }), { status: 200 });
const stubFetch = (fn: ReturnType<typeof vi.fn<(...args: any[]) => Promise<Response>>>) => {
  vi.stubGlobal("fetch", fn);
  return fn;
};
afterEach(() => vi.unstubAllGlobals());

describe("human finance API transport", () => {
  it("uses instance-bound human endpoints and never a credential header or cache", async () => {
    const fetch = stubFetch(vi.fn().mockImplementation(async () => res([])));
    const client = new FinanceApiClient();
    await client.listKeys();
    await client.createKey({ label: "Reports", scopes: ["analyses:write"], expiresInDays: 90 });
    await client.updateKeyScopes("key /1", { scopes: ["analyses:read", "analyses:write"] });
    await client.pauseKey("key /1");
    await client.resumeKey("key /1");
    await client.revokeKey("key /1");
    await client.deleteKey("key /1");
    await client.listAuditEvents({
      limit: 20,
      actorKind: "apiKey",
      keyId: "k1",
      resource: "units",
    });
    expect(fetch.mock.calls.map(([p, init]) => [p, init.method])).toEqual([
      ["/api/api-keys", "GET"],
      ["/api/api-keys", "POST"],
      ["/api/api-keys/key%20%2F1", "PATCH"],
      ["/api/api-keys/key%20%2F1/pause", "POST"],
      ["/api/api-keys/key%20%2F1/resume", "POST"],
      ["/api/api-keys/key%20%2F1/revoke", "POST"],
      ["/api/api-keys/key%20%2F1", "DELETE"],
      ["/api/audit-events?limit=20&keyId=k1&resource=units&actorKind=apiKey", "GET"],
    ]);
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({ method: "GET", cache: "no-store" });
    expect(new Headers(fetch.mock.calls[1]?.[1].headers).has("authorization")).toBe(false);
    expect(JSON.parse(fetch.mock.calls[1]?.[1].body)).toEqual({
      label: "Reports",
      scopes: ["analyses:write"],
      expiresInDays: 90,
    });
    expect(JSON.parse(fetch.mock.calls[2]?.[1].body)).toEqual({
      scopes: ["analyses:read", "analyses:write"],
    });
  });

  it("preserves page metadata, filters, versions and empty deletes", async () => {
    const fetch = stubFetch(
      vi.fn().mockImplementation(async () => res([], { nextCursor: "next", dataRevision: 4 })),
    );
    const client = new FinanceApiClient();
    expect(
      (await client.listAnalyses(new URLSearchParams({ cursor: "a b", q: "Cash" }))).meta
        .nextCursor,
    ).toBe("next");
    await client.getAnalysis("id");
    await client.createAnalysis({
      title: "Report",
      markdown: "Body",
      periodStart: "2026-01-01",
      periodEnd: "2026-12-31",
      currencies: ["CNY"],
      dataRevision: 4,
    });
    await client.updateAnalysis("id", 2, { title: "Edited" });
    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await client.deleteAnalysis("id", 3)).toBeUndefined();
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/analyses?cursor=a+b&q=Cash");
    expect(fetch.mock.calls[3]?.[1]).toMatchObject({
      method: "PATCH",
      headers: expect.objectContaining({ "If-Match": '"2"' }),
    });
    expect(fetch.mock.calls[4]?.[1].headers["If-Match"]).toBe('"3"');
  });

  it("atomically replaces typed collections, patches singleton & queries balances/reconcile", async () => {
    const fetch = stubFetch(vi.fn().mockImplementation(async () => res([])));
    const client = new FinanceApiClient();
    await client.listAccountClassifications();
    await client.listBalanceAnchors();
    await client.getFinancialPreferences();
    await client.replaceAccountClassifications([{ accountName: "Cash", type: "debit" }], 4);
    await client.replaceBalanceAnchors(
      [{ accountName: "Cash", currency: "CNY", date: "2026-01-01", balanceCents: 123 }],
      5,
    );
    await client.saveFinancialPreferences({ savingsRateTarget: 40 }, 2);
    await client.resetFinancialPreferences(0);
    await client.getAccountBalances("2026-12-10", {
      currency: "CNY",
      account: "Bank",
      includeArchived: true,
    });
    await client.getBalanceSheet("2026-12-10", "USD");
    await client.reconcileAccount({
      accountName: "Bank",
      currency: "CNY",
      date: "2026-12-10",
      actualBalanceCents: 1000,
      mode: "anchor_only",
    });

    expect(fetch.mock.calls.map(([p, init]) => [p, init.method])).toEqual([
      ["/api/account-classifications", "GET"],
      ["/api/balance-anchors", "GET"],
      ["/api/financial-preferences", "GET"],
      ["/api/account-classifications", "PUT"],
      ["/api/balance-anchors", "PUT"],
      ["/api/financial-preferences", "PATCH"],
      ["/api/financial-preferences", "DELETE"],
      [
        "/api/accounts/balances?asOf=2026-12-10&currency=CNY&account=Bank&includeArchived=true",
        "GET",
      ],
      ["/api/summaries/balance-sheet?asOf=2026-12-10&currency=USD", "GET"],
      ["/api/accounts/reconcile", "POST"],
    ]);
    expect(JSON.parse(fetch.mock.calls[3]?.[1].body)).toEqual({
      items: [{ accountName: "Cash", type: "debit" }],
    });
    expect([
      fetch.mock.calls[4]?.[1].headers["If-Match"],
      fetch.mock.calls[6]?.[1].headers["If-Match"],
    ]).toEqual(['"5"', '"0"']);
    expect(JSON.parse(fetch.mock.calls[5]?.[1].body)).toEqual({ savingsRateTarget: 40 });
  });

  it("handles errors, multi-page collections, fail-closed pagination & version guards", async () => {
    for (const [status, body, message] of [
      [
        412,
        { title: "Changed", code: "stale_version", requestId: "r1" },
        "数据版本已变化，请刷新并核对后重新编辑；未自动重试。",
      ],
      [403, { error: "Not permitted" }, "Not permitted"],
      [500, "not json", "Request failed (500)"],
    ] as const) {
      stubFetch(
        vi
          .fn()
          .mockResolvedValue(
            new Response(typeof body === "string" ? body : JSON.stringify(body), { status }),
          ),
      );
      const err = await new FinanceApiClient().listKeys().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(FinanceApiError);
      expect(err).toMatchObject({ status, message });
    }

    const paged = stubFetch(
      vi
        .fn()
        .mockResolvedValueOnce(
          res([{ accountName: "A", type: "debit" }], {
            dataRevision: 2,
            hasMore: true,
            nextCursor: "next",
          }),
        )
        .mockResolvedValueOnce(
          res([{ accountName: "B", type: "credit" }], { dataRevision: 2, hasMore: false }),
        ),
    );
    const list = await new FinanceApiClient().listAccountClassifications();
    expect([list.data.length, list.meta.returned, paged.mock.calls[1]?.[0]]).toEqual([
      2,
      2,
      "/api/account-classifications?cursor=next",
    ]);

    stubFetch(
      vi
        .fn()
        .mockResolvedValueOnce(res([], { dataRevision: 1, hasMore: true }))
        .mockResolvedValueOnce(res([], { dataRevision: 1, hasMore: true, nextCursor: "x" }))
        .mockResolvedValueOnce(res([], { dataRevision: 2 })),
    );
    const client = new FinanceApiClient();
    await expect(client.listBalanceAnchors()).rejects.toThrow("Incomplete collection response");
    await expect(client.listAccountClassifications()).rejects.toThrow(
      "Financial data changed; reload before saving",
    );

    const loopFetch = stubFetch(
      vi
        .fn()
        .mockImplementation(async () =>
          res([], { dataRevision: 1, hasMore: true, nextCursor: "same" }),
        ),
    );
    await expect(client.listBalanceAnchors()).rejects.toThrow("Incomplete collection response");
    expect(loopFetch).toHaveBeenCalledTimes(2);

    const netErr = stubFetch(vi.fn().mockRejectedValue(new Error("Offline")));
    for (const v of [-1, 0.1, Number.NaN])
      await expect(client.deleteAnalysis("id", v)).rejects.toThrow("Invalid version");
    expect(netErr).not.toHaveBeenCalled();
    await expect(client.listKeys()).rejects.toThrow("Offline");
  });
});

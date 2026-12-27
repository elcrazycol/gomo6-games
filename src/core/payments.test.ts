import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@gomo6/bot";
import { PaymentRegistry } from "./payments";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("PaymentRegistry persistence", () => {
  it("remembers pending payments across restarts and cancels them", async () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-payments-"));
    dirs.push(dir);
    const file = join(dir, "payments.json");
    const cancelled: string[] = [];
    const bot = {
      createDropsPayment: vi.fn(async (params: Record<string, any>) => ({
        id: `pay-${params.amount}`,
        amount: params.amount,
      })),
      cancelDropsPayment: vi.fn(async ({ payment_id }: { payment_id: string }) => {
        cancelled.push(payment_id);
        return { id: payment_id };
      }),
    } as unknown as Bot;

    const first = new PaymentRegistry(bot, file);
    await first.create("u1", {
      chat_id: "chat",
      amount: 10,
      description: "stake",
    });

    // Simulate a process restart with a fresh registry instance.
    const second = new PaymentRegistry(bot, file);
    await second.cancelAll("u1");
    expect(cancelled).toEqual(["pay-10"]);

    // Cancelled payments are gone from disk too.
    const third = new PaymentRegistry(bot, file);
    await third.cancelAll("u1");
    expect(cancelled).toEqual(["pay-10"]);
  });

  it("works in memory when no store path is provided", async () => {
    const bot = {
      createDropsPayment: vi.fn(async (params: Record<string, any>) => ({
        id: `pay-${params.amount}`,
      })),
      cancelDropsPayment: vi.fn(async () => ({ id: "x" })),
    } as unknown as Bot;
    const registry = new PaymentRegistry(bot);
    const payment = await registry.create("u1", {
      chat_id: "chat",
      amount: 5,
      description: "stake",
    });
    expect(payment.id).toBe("pay-5");
  });
});

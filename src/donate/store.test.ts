import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDonateState,
  creditDeposit,
  type DonateMathConfig,
} from "./engine";
import { JsonDonateStore } from "./store";

const cfg: DonateMathConfig = {
  dailyRate: 0.015,
  reserveMult: 4,
  slashCap: 0.25,
  healthFull: 1.5,
  healthThrottle: 1.1,
};

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("JsonDonateStore", () => {
  it("saves and reloads the pool state atomically", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-donate-"));
    dirs.push(dir);
    const file = join(dir, "nested", "donate.json");
    const store = new JsonDonateStore(file);

    const state = createDonateState(0);
    creditDeposit(state, "u1", 50, { nowMs: 0, botBalance: 1000 }, cfg);
    store.save(state);

    const loaded = store.load(0);
    expect(loaded.price).toBe(state.price);
    expect(loaded.totalShares).toBeCloseTo(50, 10);
    expect(loaded.users.u1).toMatchObject({ deposited: 50, withdrawn: 0 });
    expect(JSON.parse(readFileSync(file, "utf8")).users.u1.deposited).toBe(50);
  });

  it("returns a fresh state when the file does not exist", () => {
    const dir = mkdtempSync(join(tmpdir(), "gomo6-donate-"));
    dirs.push(dir);
    const store = new JsonDonateStore(join(dir, "missing.json"));
    const state = store.load(5 * 86_400_000);
    expect(state.price).toBe(1);
    expect(state.totalShares).toBe(0);
    expect(state.lastAccrualDay).toBe(5);
  });
});

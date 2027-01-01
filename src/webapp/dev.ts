import { Bot } from "@gomo6/bot";
import { loadConfig, loadEnvFile } from "../config";
import { JsonPnlStore, PnlLedger } from "../core/ledger";
import { createWebAppServer, listenWebAppServer } from "./http";
import { WebAppService } from "./service";

loadEnvFile();

async function main(): Promise<void> {
  const config = loadConfig({
    ...process.env,
    WEBAPP_DEMO: "1",
    WEBAPP_ORIGIN: "",
    WEBAPP_PORT: "3100",
    WEBAPP_DATA_PATH: "data/webapp-dev.json",
    LEDGER_STORE_PATH: "data/ledger-dev.json",
  });
  const bot = new Bot({ token: config.token, baseUrl: config.baseUrl });
  const ledger = new PnlLedger(new JsonPnlStore(config.ledger.storePath));
  const service = new WebAppService(bot, config, ledger);
  const server = createWebAppServer(service);
  const port = await listenWebAppServer(server, config.webapp?.port ?? 3100);
  console.log(`[webapp-dev] demo API listening on http://127.0.0.1:${port}`);
}

void main().catch((err) => {
  console.error("[webapp-dev] failed:", (err as Error).message);
  process.exit(1);
});

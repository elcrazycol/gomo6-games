import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ApiError, WebAppService } from "./service";

const MAX_BODY_BYTES = 64 * 1024;

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) throw new ApiError(413, "Запрос слишком большой");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    throw new ApiError(400, "Некорректный JSON");
  }
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(body);
}

function getSessionToken(req: IncomingMessage): string | undefined {
  const header = req.headers["x-g6-session"];
  if (typeof header === "string" && header.trim()) return header.trim();
  return undefined;
}

function getInitData(req: IncomingMessage): string | undefined {
  const header = req.headers["x-gomo6-init-data"];
  if (typeof header === "string" && header.trim()) return header.trim();
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    const value = auth.slice(7).trim();
    if (value) return value;
  }
  return undefined;
}

export function createWebAppServer(service: WebAppService): Server {
  return createServer((req, res) => {
    void (async () => {
      try {
        const url = new URL(req.url ?? "/", "http://localhost");
        const pathname = url.pathname.replace(/\/+$/, "") || "/";
        const method = (req.method ?? "GET").toUpperCase();

        if (pathname === "/api/health" && method === "GET") {
          sendJson(res, 200, { ok: true });
          return;
        }
        if (!pathname.startsWith("/api/")) {
          throw new ApiError(404, "Не найдено");
        }

        if (pathname === "/api/session" && method === "POST") {
          await readJsonBody(req);
          sendJson(res, 200, service.issueSessionToken(getInitData(req)));
          return;
        }

        const session = service.authenticate(getInitData(req), getSessionToken(req));

        if (pathname === "/api/me" && method === "GET") {
          sendJson(res, 200, service.me(session));
          return;
        }

        if (method === "GET") {
          const topupMatch = pathname.match(/^\/api\/topup\/([^/]+)$/);
          if (topupMatch) {
            const id = decodeURIComponent(topupMatch[1]);
            sendJson(res, 200, await service.getTopupStatus(session, id));
            return;
          }
          throw new ApiError(404, "Не найдено");
        }

        if (method !== "POST") throw new ApiError(405, "Метод не поддерживается");
        const body = await readJsonBody(req);

        switch (pathname) {
          case "/api/topup":
            sendJson(
              res,
              200,
              await service.createTopup(session, body.amount, Boolean(body.standalone)),
            );
            return;
          case "/api/withdraw":
            sendJson(res, 200, await service.withdraw(session, body.amount));
            return;
          case "/api/dice/roll":
            sendJson(res, 200, service.playDice(session, body));
            return;
          case "/api/limbo/play":
            sendJson(res, 200, service.playLimbo(session, body));
            return;
          case "/api/baccarat/deal":
            sendJson(res, 200, service.dealBaccarat(session, body));
            return;
          case "/api/plinko/drop":
            sendJson(res, 200, service.dropPlinko(session, body));
            return;
          case "/api/crash/start":
            sendJson(res, 200, service.startCrash(session, body));
            return;
          case "/api/crash/state":
            sendJson(res, 200, service.crashState(session, body));
            return;
          case "/api/crash/cashout":
            sendJson(res, 200, service.crashCashout(session, body));
            return;
          case "/api/mines/start":
            sendJson(res, 200, service.startMines(session, body));
            return;
          case "/api/mines/open":
            sendJson(res, 200, service.openMinesCell(session, body));
            return;
          case "/api/mines/cashout":
            sendJson(res, 200, service.cashoutMines(session, body));
            return;
          case "/api/tower/start":
            sendJson(res, 200, service.startTower(session, body));
            return;
          case "/api/tower/step":
            sendJson(res, 200, service.stepTower(session, body));
            return;
          case "/api/tower/cashout":
            sendJson(res, 200, service.cashoutTower(session, body));
            return;
          case "/api/hilo/start":
            sendJson(res, 200, service.startHiLo(session, body));
            return;
          case "/api/hilo/guess":
            sendJson(res, 200, service.guessHiLo(session, body));
            return;
          case "/api/hilo/cashout":
            sendJson(res, 200, service.cashoutHiLo(session, body));
            return;
          case "/api/blackjack/deal":
            sendJson(res, 200, service.dealBlackjack(session, body));
            return;
          case "/api/blackjack/hit":
            sendJson(res, 200, service.hitBlackjack(session, body));
            return;
          case "/api/blackjack/stand":
            sendJson(res, 200, service.standBlackjack(session, body));
            return;
          case "/api/poker/deal":
            sendJson(res, 200, service.dealPoker(session, body));
            return;
          case "/api/poker/draw":
            sendJson(res, 200, service.drawPoker(session, body));
            return;
          case "/api/abandon":
            sendJson(res, 200, service.abandon(session, body));
            return;
          default:
            throw new ApiError(404, "Не найдено");
        }
      } catch (err) {
        if (err instanceof ApiError) {
          sendJson(res, err.status, { error: err.message });
          return;
        }
        console.error("[webapp] request error:", (err as Error).message);
        sendJson(res, 500, { error: "Ошибка сервера" });
      }
    })();
  });
}

export function listenWebAppServer(server: Server, port: number, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const address = server.address() as AddressInfo | null;
      resolve(address?.port ?? port);
    });
  });
}

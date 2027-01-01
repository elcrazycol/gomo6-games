import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatInt } from "@/lib/format";
import { haptic, openDropsPayment } from "@/lib/gomo";
import { useGameStore } from "@/state/store";

const TOPUP_AMOUNTS = [50, 100, 250, 500, 1000] as const;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function WalletSheet() {
  const { walletMode, closeWallet, refresh, balance, openWallet } = useGameStore();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [chatPrompt, setChatPrompt] = useState(false);
  const runRef = useRef(0);

  useEffect(() => {
    runRef.current++;
    setBusy(false);
    setMessage(null);
    setChatPrompt(false);
    if (walletMode) document.body.classList.add("sheet-open");
    else document.body.classList.remove("sheet-open");
    return () => {
      document.body.classList.remove("sheet-open");
    };
  }, [walletMode]);

  if (!walletMode) return null;
  const mode = walletMode;

  const close = () => {
    if (busy) return;
    runRef.current++;
    closeWallet();
  };

  const startTopup = async (amount: number) => {
    const run = ++runRef.current;
    setBusy(true);
    setMessage(null);
    setChatPrompt(false);
    const standalone = window.parent === window;
    try {
      const res = await api<{
        demo?: boolean;
        paymentId: string | null;
        balance?: number;
      }>("/topup", { amount, standalone });
      if (res.demo) {
        await refresh();
        haptic("success");
        setBusy(false);
        closeWallet();
        return;
      }
      if (!res.paymentId) throw new Error("Не удалось создать платёж");
      let cancelled = false;
      if (standalone) {
        setChatPrompt(true);
      } else {
        openDropsPayment(res.paymentId, (status) => {
          if (status === "cancelled" || status === "failed") {
            cancelled = true;
            if (runRef.current === run) {
              setBusy(false);
              setMessage(status === "cancelled" ? "Оплата отменена" : "Оплата не прошла");
            }
          }
        });
      }
      for (let i = 0; i < 75 && !cancelled; i++) {
        await sleep(1200);
        if (runRef.current !== run || cancelled) return;
        try {
          const status = await api<{ status: string }>(
            `/topup/${encodeURIComponent(res.paymentId)}`,
          );
          if (status.status === "paid") {
            await refresh();
            haptic("success");
            setBusy(false);
            setChatPrompt(false);
            closeWallet();
            return;
          }
          if (["cancelled", "failed", "expired", "declined"].includes(status.status)) {
            setBusy(false);
            setChatPrompt(false);
            setMessage("Оплата не прошла");
            return;
          }
        } catch {
          /* keep polling */
        }
      }
      if (runRef.current === run) {
        setBusy(false);
        setChatPrompt(false);
        setMessage("Оплата не завершена");
      }
    } catch (err) {
      if (runRef.current === run) {
        setBusy(false);
        setChatPrompt(false);
        setMessage(errorMessage(err));
      }
    }
  };

  const withdraw = async () => {
    const amount = Math.floor(Number(withdrawAmount));
    if (!Number.isFinite(amount) || amount < 10) {
      setMessage("Минимальная сумма вывода — 10 дропсов");
      return;
    }
    if (amount > balance) {
      setMessage("Недостаточно дропсов");
      return;
    }
    const run = ++runRef.current;
    setBusy(true);
    setMessage(null);
    try {
      await api("/withdraw", { amount });
      await refresh();
      haptic("success");
      setBusy(false);
      closeWallet();
    } catch (err) {
      if (runRef.current === run) {
        setBusy(false);
        setMessage(errorMessage(err));
      }
    }
  };

  return (
    <div
      className="sheet-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="wallet-sheet" role="dialog" aria-modal="true" aria-label="Кошелёк">
        <div className="wallet-sheet-head">
          <div className="wallet-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "topup"}
              className={`wallet-tab ${mode === "topup" ? "is-active" : ""}`}
              disabled={busy}
              onClick={() => {
                setMessage(null);
                openWallet("topup");
              }}
            >
              Пополнить
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "withdraw"}
              className={`wallet-tab ${mode === "withdraw" ? "is-active" : ""}`}
              disabled={busy}
              onClick={() => {
                setMessage(null);
                openWallet("withdraw");
              }}
            >
              Вывести
            </button>
          </div>
          <button
            type="button"
            className="wallet-close"
            onClick={close}
            disabled={busy}
            aria-label="Закрыть"
          >
            ×
          </button>
        </div>

        {mode === "topup" ? (
          <div className="wallet-body">
            <div className="wallet-amounts">
              {TOPUP_AMOUNTS.map((amount) => (
                <button
                  key={amount}
                  type="button"
                  className="wallet-amount"
                  disabled={busy}
                  onClick={() => {
                    haptic("select");
                    void startTopup(amount);
                  }}
                >
                  {formatInt(amount)}
                </button>
              ))}
            </div>
            <p className="wallet-hint">
              {busy
                ? chatPrompt
                  ? "Кнопка оплаты отправлена в чат с ботом — баланс обновится сам"
                  : "Ожидаем подтверждение оплаты…"
                : "Выберите сумму — откроется шторка Gomo6"}
            </p>
          </div>
        ) : (
          <div className="wallet-body">
            <div className="wallet-withdraw-row">
              <input
                className="wallet-input"
                type="number"
                inputMode="numeric"
                min={10}
                max={balance}
                placeholder="Сумма"
                value={withdrawAmount}
                disabled={busy}
                onChange={(event) => setWithdrawAmount(event.target.value)}
              />
              <button
                type="button"
                className="wallet-submit"
                disabled={busy || balance <= 0}
                onClick={() => void withdraw()}
              >
                {busy ? "Выводим…" : "Вывести"}
              </button>
            </div>
            <p className="wallet-hint">Доступно: {formatInt(balance)} дропсов</p>
          </div>
        )}

        {message ? <p className="wallet-message">{message}</p> : null}
      </div>
    </div>
  );
}

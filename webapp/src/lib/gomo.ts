export interface GomoUser {
  id?: string;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
}

export interface GomoWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: GomoUser;
    start_param?: string;
    [key: string]: unknown;
  };
  platform?: string;
  colorScheme?: "light" | "dark";
  isExpanded?: boolean;
  viewportHeight?: number;
  ready?: () => void;
  expand?: () => void;
  requestFullscreen?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  enableClosingConfirmation?: () => void;
  onEvent?: (event: string, handler: (...args: unknown[]) => void) => void;
  offEvent?: (event: string, handler: (...args: unknown[]) => void) => void;
  HapticFeedback?: {
    impactOccurred?: (style?: string) => void;
    notificationOccurred?: (type?: string) => void;
    selectionChanged?: () => void;
  };
  MainButton?: {
    setText?: (text: string) => void;
    show?: () => void;
    hide?: () => void;
    enable?: () => void;
    disable?: () => void;
    showProgress?: (leaveActive?: boolean) => void;
    hideProgress?: () => void;
    onClick?: (cb: () => void) => void;
    offClick?: (cb: () => void) => void;
    setParams?: (params: Record<string, unknown>) => void;
  };
  sendData?: (data: string) => void;
  refreshInitData?: () => Promise<string>;
  openDropsPayment?: (paymentId: string, cb?: (status: string) => void) => void;
  openTelegramLink?: (url: string) => void;
  close?: () => void;
  showAlert?: (message: string, cb?: () => void) => void;
}

declare global {
  interface Window {
    Gomo6?: { WebApp?: GomoWebApp };
    Telegram?: { WebApp?: GomoWebApp };
  }
}

export function getGomoWebApp(): GomoWebApp | null {
  if (typeof window === "undefined") return null;
  return window.Gomo6?.WebApp ?? window.Telegram?.WebApp ?? null;
}

export function getInitData(): string {
  const wa = getGomoWebApp();
  const value = wa?.initData;
  return typeof value === "string" ? value : "";
}

export function getGomoUser(): GomoUser | null {
  const wa = getGomoWebApp();
  const user = wa?.initDataUnsafe?.user;
  if (user && typeof user === "object") return user;
  return null;
}

export function isInsideGomo(): boolean {
  return Boolean(getGomoWebApp() && getInitData());
}

export function initGomoWebApp(): void {
  const wa = getGomoWebApp();
  if (!wa) return;
  try {
    wa.ready?.();
    if (!wa.isExpanded) wa.expand?.();
    wa.setHeaderColor?.("#f5f5f7");
    wa.setBackgroundColor?.("#f5f5f7");
    wa.setBottomBarColor?.("#f5f5f7");
  } catch {
    /* host bridge may be unavailable in standalone preview */
  }
}

export function haptic(kind: "tap" | "select" | "success" | "error" | "warning"): void {
  const haptics = getGomoWebApp()?.HapticFeedback;
  if (!haptics) return;
  try {
    if (kind === "tap") haptics.impactOccurred?.("light");
    else if (kind === "select") haptics.selectionChanged?.();
    else if (kind === "success") haptics.notificationOccurred?.("success");
    else if (kind === "error") haptics.notificationOccurred?.("error");
    else haptics.notificationOccurred?.("warning");
  } catch {
    /* noop */
  }
}

let refreshPromise: Promise<string> | null = null;

export async function refreshGomoInitData(): Promise<boolean> {
  const wa = getGomoWebApp();
  if (!wa?.refreshInitData) return false;
  try {
    if (!refreshPromise) {
      refreshPromise = wa.refreshInitData().finally(() => {
        refreshPromise = null;
      });
    }
    const fresh = await refreshPromise;
    return typeof fresh === "string" && fresh.length > 0;
  } catch {
    return false;
  }
}

export function openDropsPayment(
  paymentId: string,
  callback?: (status: string) => void,
): void {
  const wa = getGomoWebApp();
  try {
    wa?.openDropsPayment?.(paymentId, callback ?? (() => undefined));
  } catch {
    /* noop */
  }
}

export function gomoAlert(message: string): void {
  const wa = getGomoWebApp();
  if (wa?.showAlert) {
    try {
      wa.showAlert(message);
      return;
    } catch {
      /* fallback */
    }
  }
  if (typeof window !== "undefined") window.alert(message);
}

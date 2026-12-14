import { isElementVisible } from './traverse';

const SPINNER_SELECTORS = [
  '.loading.active',
  '.cg-busy-backdrop',
  '.cg-busy',
  '.spinner-border',
  '.spinner-grow',
  '.dataTables_processing',
  '.loading-overlay',
  '.loading-spinner',
  '[aria-busy="true"]',
  '[data-loading="true"]',
].join(', ');

export function hasVisibleSpinner(doc: Document): boolean {
  const spinners = doc.querySelectorAll(SPINNER_SELECTORS);
  for (const sp of spinners) {
    if (isElementVisible(sp)) return true;
  }
  return false;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function waitForDomStability(
  doc: Document,
  options: { quietMs?: number; timeoutMs?: number; target?: Node } = {}
): Promise<boolean> {
  const quietMs = options.quietMs ?? 350;
  const timeoutMs = options.timeoutMs ?? 8000;
  const target = options.target ?? doc.body ?? doc.documentElement;

  if (!target) return true;

  return new Promise((resolve) => {
    let settled = false;
    let quietTimer: ReturnType<typeof setTimeout> | null = null;
    let pollSpinnerTimer: ReturnType<typeof setInterval> | null = null;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      observer.disconnect();
      if (quietTimer) clearTimeout(quietTimer);
      if (pollSpinnerTimer) clearInterval(pollSpinnerTimer);
      clearTimeout(hardTimer);
      resolve(ok);
    };

    const scheduleQuietCheck = () => {
      if (quietTimer) clearTimeout(quietTimer);
      quietTimer = setTimeout(() => {
        if (!hasVisibleSpinner(doc)) {
          finish(true);
        } else {
          scheduleQuietCheck();
        }
      }, quietMs);
    };

    const observer = new MutationObserver(() => {
      scheduleQuietCheck();
    });

    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });

    const hardTimer = setTimeout(() => finish(false), timeoutMs);
    pollSpinnerTimer = setInterval(() => {
      if (!hasVisibleSpinner(doc) && quietTimer === null) {
        scheduleQuietCheck();
      }
    }, 150);

    scheduleQuietCheck();
  });
}

export async function waitForCondition(
  predicate: () => boolean,
  options: { intervalMs?: number; timeoutMs?: number } = {}
): Promise<boolean> {
  const intervalMs = options.intervalMs ?? 80;
  const timeoutMs = options.timeoutMs ?? 6000;
  const start = Date.now();

  if (predicate()) return true;

  while (Date.now() - start < timeoutMs) {
    await sleep(intervalMs);
    if (predicate()) return true;
  }
  return false;
}

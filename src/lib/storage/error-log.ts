import {
  MAX_RECENT_ERROR_LENGTH,
  MAX_RECENT_ERRORS,
  RECENT_ERRORS_STORAGE_KEY,
} from '../config/bug-report';

export type ErrorSource = 'background' | 'sidepanel' | 'content' | 'extraction';

interface SessionStorageLike {
  get: (keys?: string | string[] | Record<string, unknown> | null) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
}

let memoryBuffer: string[] = [];
let writeQueue: Promise<void> = Promise.resolve();

function getSessionStorage(): SessionStorageLike | null {
  const g = globalThis as unknown as {
    browser?: { storage?: { session?: SessionStorageLike } };
    chrome?: { storage?: { session?: SessionStorageLike } };
  };
  const session = g.browser?.storage?.session ?? g.chrome?.storage?.session;
  return session && typeof session.get === 'function' && typeof session.set === 'function'
    ? session
    : null;
}

async function readRawEntries(): Promise<string[]> {
  const session = getSessionStorage();
  if (session) {
    try {
      const res = await session.get(RECENT_ERRORS_STORAGE_KEY);
      const raw = res?.[RECENT_ERRORS_STORAGE_KEY];
      if (Array.isArray(raw)) {
        return raw.filter((item): item is string => typeof item === 'string').slice(-MAX_RECENT_ERRORS);
      }
      return [];
    } catch {
      // Fall back to in-memory buffer if session storage fails
    }
  }
  return memoryBuffer.slice(-MAX_RECENT_ERRORS);
}

/**
 * Formats an unknown thrown value or console argument into a concise, single-line summary.
 */
export function stringifyErrorValue(value: unknown): string {
  if (value instanceof Error) {
    const header =
      value.name && value.message
        ? `${value.name}: ${value.message}`
        : value.name || value.message || 'Error';
    if (typeof value.stack === 'string' && value.stack.trim()) {
      const lines = value.stack
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const frames = (lines[0] === header ? lines.slice(1) : lines).slice(0, 3);
      if (frames.length > 0) {
        return `${header} | ${frames.join(' | ')}`;
      }
    }
    return header;
  }

  if (typeof value === 'string') {
    return value;
  }

  if (typeof value === 'object' && value !== null) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  return String(value);
}

/**
 * Formats a normalized log entry with timestamp and source tag, capped to the per-entry limit.
 */
export function formatErrorEntry(
  source: ErrorSource,
  message: string,
  timestamp = new Date().toISOString()
): string {
  const normalized = message.replace(/\r?\n+/g, ' | ').replace(/[ \t]+/g, ' ').trim();
  return `[${timestamp}] [${source}] ${normalized}`.slice(0, MAX_RECENT_ERROR_LENGTH);
}

/**
 * Checks whether an error filename or stack trace belongs to this extension's origin prefix.
 */
export function isExtensionOriginError(
  filename: string | undefined,
  stack: string | undefined,
  extensionOriginPrefix: string
): boolean {
  if (!extensionOriginPrefix) return false;
  return Boolean(
    (filename && filename.startsWith(extensionOriginPrefix)) ||
      (stack && stack.includes(extensionOriginPrefix))
  );
}

/**
 * Appends an error entry to the bounded ring buffer in storage.session (with in-memory fallback).
 */
export function recordRecentError(entry: string): Promise<string[]> {
  const normalized = typeof entry === 'string' ? entry.trim().slice(0, MAX_RECENT_ERROR_LENGTH) : '';
  if (!normalized) {
    return getRecentErrors();
  }

  const task = writeQueue.then(async () => {
    const existing = await readRawEntries();
    const next = [...existing, normalized].slice(-MAX_RECENT_ERRORS);
    memoryBuffer = next;
    const session = getSessionStorage();
    if (session) {
      try {
        await session.set({ [RECENT_ERRORS_STORAGE_KEY]: next });
      } catch {
        // Keep in-memory fallback if storage.session write fails
      }
    }
    return next;
  });

  writeQueue = task.then(
    () => undefined,
    () => undefined
  );

  return task.catch(() => memoryBuffer.slice(-MAX_RECENT_ERRORS));
}

/**
 * Returns up to the last 10 captured extension error entries from storage.session or memory.
 */
export async function getRecentErrors(): Promise<string[]> {
  await writeQueue;
  return readRawEntries();
}

/**
 * Installs idempotent global error, unhandledrejection, and console.error capture for a context.
 */
export function installGlobalErrorCapture(
  source: 'background' | 'sidepanel' | 'content',
  options?: {
    onEntry?: (entry: string) => void;
    filterExtensionOrigin?: boolean;
    extensionOriginPrefix?: string;
  }
): void {
  const flagKey = `__mdeErrorCapture_${source}`;
  const g = globalThis as unknown as Record<string, unknown>;
  if (g[flagKey]) return;
  g[flagKey] = true;

  const emit =
    options?.onEntry ??
    ((entry: string) => {
      void recordRecentError(entry);
    });

  const origConsoleError = console.error;
  let recording = false;
  console.error = (...args: unknown[]) => {
    origConsoleError.apply(console, args);
    if (recording) return;
    recording = true;
    try {
      const msg = args.map(stringifyErrorValue).join(' ');
      emit(formatErrorEntry(source, `console.error: ${msg}`));
    } catch {
      // Never throw out of console.error
    } finally {
      recording = false;
    }
  };

  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('error', (rawEvent: Event) => {
      try {
        const event = rawEvent as Event & {
          filename?: string;
          error?: unknown;
          message?: string;
        };
        const stack = event.error instanceof Error ? event.error.stack : undefined;
        if (
          options?.filterExtensionOrigin &&
          !isExtensionOriginError(event.filename, stack, options.extensionOriginPrefix ?? '')
        ) {
          return;
        }
        const detail = stringifyErrorValue(event.error ?? event.message ?? 'Unknown error');
        emit(formatErrorEntry(source, `error: ${detail}`));
      } catch {
        // Ignore capture failure
      }
    });

    globalThis.addEventListener('unhandledrejection', (rawEvent: Event) => {
      try {
        const event = rawEvent as Event & { reason?: unknown };
        const stack = event.reason instanceof Error ? event.reason.stack : undefined;
        if (
          options?.filterExtensionOrigin &&
          !isExtensionOriginError(undefined, stack, options.extensionOriginPrefix ?? '')
        ) {
          return;
        }
        const detail = stringifyErrorValue(event.reason ?? 'Unhandled promise rejection');
        emit(formatErrorEntry(source, `unhandledrejection: ${detail}`));
      } catch {
        // Ignore capture failure
      }
    });
  }
}

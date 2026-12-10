export function randomDelayMs(minMs: number, maxMs: number): number {
  const low = Math.max(0, Math.min(minMs, maxMs));
  const high = Math.max(low, maxMs);
  return Math.round(low + Math.random() * (high - low));
}

export async function sleepWithJitter(
  minMs: number,
  maxMs: number,
  shouldAbort?: () => boolean
): Promise<boolean> {
  const target = randomDelayMs(minMs, maxMs);
  if (target <= 0) return !(shouldAbort?.() ?? false);

  const stepMs = 100;
  let elapsed = 0;
  while (elapsed < target) {
    if (shouldAbort?.()) return false;
    const chunk = Math.min(stepMs, target - elapsed);
    await new Promise((resolve) => setTimeout(resolve, chunk));
    elapsed += chunk;
  }
  return !(shouldAbort?.() ?? false);
}

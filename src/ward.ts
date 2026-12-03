export const wardTuning = { capacity: 32, delayMs: 2600, perSecond: 24 };

export function createWard() {
  return { energy: wardTuning.capacity, resumeAt: 0 };
}

// [舊代碼備查 2026-12-03] type Ward = ReturnType<typeof createWard>;
// 改成 export，讓 playerHit.ts 的受擊結算可以共用同一個型別，不必重複定義。
export type Ward = ReturnType<typeof createWard>;

export function damageWard(ward: Ward, amount: number, now: number) {
  const absorbed = Math.min(ward.energy, amount);
  ward.energy -= absorbed;
  ward.resumeAt = now + wardTuning.delayMs;
  return { absorbed, overflow: amount - absorbed };
}

export function stepWard(ward: Ward, now: number, deltaMs: number) {
  const rechargingMs = Math.min(deltaMs, Math.max(0, now - ward.resumeAt));
  ward.energy = Math.min(wardTuning.capacity, ward.energy + rechargingMs * wardTuning.perSecond / 1000);
}
export function guardedDamage(amount: number) {
  return Math.ceil(amount * 0.25);
}
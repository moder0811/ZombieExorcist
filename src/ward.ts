// 護身符（格擋耐力）：ME-01 定案（docs/11、docs/23）。
// 比喻：護身符是桃木劍的「手力」。一般格擋會震麻手、耗掉手力；精準格擋順勢卸力，還能補回一點；手力不夠就被打開（破防）。
// 自學關鍵字：格擋耐力（guard stamina）、架勢條（posture）、資源收支（sources and sinks）。

// [舊代碼備查 2026-12-03] export const wardTuning = { capacity: 32, delayMs: 2600, perSecond: 24 };
// 舊版約 4 秒充滿，Boss 兩擊間隔 2.4 到 4.1 秒，護身符幾乎永遠是滿的，格擋等於免費（ME-01 模擬證實）。
// 新值經 tools/design-sim/me01-ward.mjs 掃描 540 組參數選出：龜縮會破防、精準率 80% 的玩家永遠不破防。
/** 護身符數值表。回充延遲與速率是「懸崖」：稍微調快，龜縮打法就永遠不會破防，改之前要重跑模擬。 */
export const wardTuning = {
  capacity: 40,
  delayMs: 2000,
  perSecond: 6,
  /** 一般格擋扣「原傷害 × 這個比例」，無條件進位。 */
  guardCostRate: 0.5,
  /** 精準格擋補回的量。 */
  perfectRefund: 6,
  /** 不夠付時破防多久；破防期間不能格擋、不回充。 */
  breakMs: 2000,
};

/** 開戰時的護身符：滿的、沒有回充延遲、沒有破防。 */
export function createWard() {
  return { energy: wardTuning.capacity, resumeAt: 0, brokenUntil: 0 };
}

// [舊代碼備查 2026-12-03] type Ward = ReturnType<typeof createWard>;
// 改成 export，讓 playerHit.ts 的受擊結算可以共用同一個型別，不必重複定義。
export type Ward = ReturnType<typeof createWard>;

/** 一般格擋這一招要付多少護身符：原傷害 × 0.5，有小數就無條件進位（例：25 → 13）。 */
export function guardCost(amount: number) {
  return Math.ceil(amount * wardTuning.guardCostRate);
}

/** 現在是不是破防中。`brokenUntil` 那一刻起就恢復，所以用「小於」。 */
export function isBroken(ward: Ward, now: number) {
  return now < ward.brokenUntil;
}

/**
 * 一般格擋付護身符。會直接修改 `ward`。
 * - 夠付：扣掉消耗，回充延遲從這一刻重新計算。
 * - 不夠付：這一擊擋不住（由呼叫端照原傷害扣氣血），護身符歸零並破防。
 * 回充起點取「延遲結束」和「破防結束」兩者較晚的那個，與 me01-ward.mjs 的算法一致；
 * 目前兩者都是 2 秒，所以破防一結束就開始回充。
 */
export function payGuard(ward: Ward, amount: number, now: number) {
  const cost = guardCost(amount);
  if (ward.energy >= cost) {
    ward.energy -= cost;
    ward.resumeAt = now + wardTuning.delayMs;
    return { paid: true, cost };
  }
  ward.energy = 0;
  ward.brokenUntil = now + wardTuning.breakMs;
  ward.resumeAt = Math.max(now + wardTuning.delayMs, ward.brokenUntil);
  return { paid: false, cost };
}

/** 精準格擋補回護身符，不超過上限，也不動回充計時（擋得準不該被懲罰成要重新等）。 */
export function refundWard(ward: Ward, amount: number) {
  ward.energy = Math.min(wardTuning.capacity, ward.energy + amount);
}

// [舊代碼備查 2026-12-03] export function damageWard(ward: Ward, amount: number, now: number) {
//   const absorbed = Math.min(ward.energy, amount); ward.energy -= absorbed; ward.resumeAt = now + wardTuning.delayMs;
//   return { absorbed, overflow: amount - absorbed }; }
// 舊版「護身符先吸收、溢出才扣氣血」，沒格擋也會被吸收，護身符等於第二條血。ME-01 改為只有格擋才付護身符，由 payGuard 取代。

/**
 * 每格推進回充。只計算「回充起點之後」的那段時間，所以跨過起點的那一格不會多回。
 * 回充起點 = resumeAt 與 brokenUntil 較晚者，破防期間不回。
 */
export function stepWard(ward: Ward, now: number, deltaMs: number) {
  const from = Math.max(ward.resumeAt, ward.brokenUntil);
  const rechargingMs = Math.min(deltaMs, Math.max(0, now - from));
  ward.energy = Math.min(wardTuning.capacity, ward.energy + rechargingMs * wardTuning.perSecond / 1000);
}

// [舊代碼備查 2026-12-03] export function guardedDamage(amount: number) { return Math.ceil(amount * 0.25); }
// 舊版一般格擋把傷害打 2.5 折再交給護身符吸收。ME-01 改成扣護身符「原傷害 × 0.5」，由 guardCost 取代。

// ME-02 氣血收支模擬：在 ME-01 定案的護身符規則下，算不同程度的玩家打完一整場會不會死、剩多少血。
// 用途：替 docs/11_我方機制任務票.md 的 ME-02 建議值提供可重跑的依據。不屬於遊戲程式，不會被打包。
// 執行（專案根目錄）：node tools/design-sim/me02-hp.mjs
// 自學關鍵字：玩家分層（player personas）、蒙地卡羅模擬、難度曲線（difficulty curve）。
//
// 模型假設（與遊戲實際的差異要記得）：
// - 一場固定為一階 5 輪（約 87 秒）加二階 8 輪（約 95 秒），共約 3 分鐘，對應 docs/00 的 3–5 分鐘目標下限。
// - 打斷蓄力、擊破紅袖後，招式不造成傷害；不模擬打斷後較長的空檔。
// - 二階血量 25% 以下的雙燈不模擬。
// - 出招數值手抄自 src/bossScript.ts（2026-12-03，bc21301）。

const lead = { lantern: { 1: 720, 2: 720 }, charge: { 1: 3000, 2: 3000 }, bell: { 1: 1600, 2: 1200 }, ribbon: { 1: 2300, 2: 2300 } };
const damage = { lantern: 12, charge: 38, bell: 20, ribbon: 40 };
const recovery = { 1: 1820, 2: 1180 };
const flight = { 1: 1550, 2: 1190 };
const sequence = { 1: ['lantern', 'charge', 'bell', 'lantern', 'ribbon'], 2: ['ribbon', 'lantern', 'charge', 'bell'] };

/** 產生整場的事件：Boss 命中、二階白燈、二階紙蝶出現。時間為遊戲毫秒。 */
function fightEvents() {
  const events = [];
  let now = 1350;
  let lanterns = 0;
  for (const [phase, cycles] of [[1, 5], [2, 8]]) {
    if (phase === 2) now += 1350; // 轉階段停拍
    const phaseStart = now;
    for (let c = 0; c < cycles; c++) {
      for (const move of sequence[phase]) {
        const moveAt = now + lead[move][phase];
        const impact = move === 'lantern' ? moveAt + flight[phase] : moveAt;
        const white = move === 'lantern' && phase === 2 && ++lanterns % 2 === 0;
        events.push({ t: impact, kind: 'hit', move, phase, dmg: damage[move], white });
        now = Math.max(moveAt + recovery[phase], move === 'lantern' ? impact : 0);
      }
    }
    if (phase === 2) for (let t = phaseStart + 6000; t < now; t += 6800) events.push({ t, kind: 'butterfly', phase });
  }
  return events.sort((a, b) => a.t - b.t);
}

function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** ME-01 定案值。 */
const ward = { cap: 40, k: 0.5, delay: 2, rate: 6, refund: 6, breakMs: 2000 };

/**
 * 玩家分層（假設值，需試玩校準）：
 * miss 沒按格擋的機率；perfect 有格擋時精準的機率；interrupt 蓄力被打斷的機率；
 * shatter 紅袖被擊破的機率；whiteShot 誤射白燈的機率；butterfly 打掉紙蝶的機率。
 */
const personas = {
  新手: { miss: 0.3, perfect: 0.1, interrupt: 0.2, shatter: 0.2, whiteShot: 0.3, butterfly: 0.3 },
  中等: { miss: 0.15, perfect: 0.4, interrupt: 0.5, shatter: 0.5, whiteShot: 0.15, butterfly: 0.6 },
  熟練: { miss: 0.05, perfect: 0.7, interrupt: 0.8, shatter: 0.85, whiteShot: 0.05, butterfly: 0.85 },
};

/** 跑一場，回傳是否存活、剩餘氣血、死亡時間、受擊次數（沒擋住的次數）。 */
function fight(events, hpMax, heal, who, seed) {
  const r = rng(seed);
  let hp = hpMax, w = ward.cap, lastDrain = -1e9, lastT = 0, brokenUntil = -1, hits = 0;
  const hurt = (n, t) => { hp -= n; hits++; return hp <= 0 ? t : null; };
  for (const e of events) {
    const regenFrom = Math.max(lastT, lastDrain + ward.delay * 1000, brokenUntil);
    if (e.t > regenFrom) w = Math.min(ward.cap, w + (e.t - regenFrom) / 1000 * ward.rate);
    lastT = e.t;
    if (e.kind === 'butterfly') { if (r() < who.butterfly) hp = Math.min(hpMax, hp + heal.butterfly); continue; }
    if (e.white && r() < who.whiteShot) { hp -= heal.whitePenalty; hits++; if (hp <= 0) return { alive: false, hp: 0, diedAt: e.t, hits }; }
    if (e.move === 'charge' && r() < who.interrupt) continue;
    if (e.move === 'ribbon' && r() < who.shatter) { hp = Math.min(hpMax, hp + heal.ribbon); continue; }
    let died = null;
    if (e.t < brokenUntil || r() < who.miss) died = hurt(e.dmg, e.t);
    else if (r() < who.perfect) w = Math.min(ward.cap, w + ward.refund);
    else {
      const cost = Math.ceil(e.dmg * ward.k);
      if (cost > w) { w = 0; lastDrain = e.t; brokenUntil = e.t + ward.breakMs; died = hurt(e.dmg, e.t); }
      else { w -= cost; lastDrain = e.t; }
    }
    if (died !== null) return { alive: false, hp: 0, diedAt: died, hits };
  }
  return { alive: true, hp, diedAt: null, hits };
}

const events = fightEvents();
const phase1End = events.filter((e) => e.phase === 1).at(-1).t;
const runs = 2000;

/** 對一組氣血上限與回復規則，輸出三種玩家的勝率、一階存活率、平均剩血、平均受擊。 */
function report(label, hpMax, heal) {
  console.log(`${label}（氣血 ${hpMax}）`);
  for (const [name, who] of Object.entries(personas)) {
    let alive = 0, phase1 = 0, hpSum = 0, hitSum = 0;
    for (let s = 1; s <= runs; s++) {
      const x = fight(events, hpMax, heal, who, s);
      if (x.alive) { alive++; hpSum += x.hp; }
      if (x.alive || x.diedAt > phase1End) phase1++;
      hitSum += x.hits;
    }
    console.log(`  ${name}：存活 ${(alive / runs * 100).toFixed(0)}%｜撐過一階 ${(phase1 / runs * 100).toFixed(0)}%｜存活者平均剩血 ${alive ? (hpSum / alive).toFixed(0) : '-'}｜平均受擊 ${(hitSum / runs).toFixed(1)}`);
  }
}

/** 回復方案：H0 沒有回復；H1 擊破紅袖 +10、紙蝶 +6；H2 擊破紅袖 +15、紙蝶 +10。白燈誤射一律扣 8（現行）。 */
const heals = {
  H0: { ribbon: 0, butterfly: 0, whitePenalty: 8 },
  H1: { ribbon: 10, butterfly: 6, whitePenalty: 8 },
  H2: { ribbon: 15, butterfly: 10, whitePenalty: 8 },
};
console.log(`一場約 ${(events.at(-1).t / 1000).toFixed(0)} 秒，一階結束約 ${(phase1End / 1000).toFixed(0)} 秒\n`);
for (const hpMax of [100, 120, 150, 180]) for (const [name, heal] of Object.entries(heals)) report(name, hpMax, heal);

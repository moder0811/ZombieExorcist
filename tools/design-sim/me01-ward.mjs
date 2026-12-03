// ME-01 護身符（格擋耐力）收支模擬：用鬼新娘真實的出招時間軸，算出不同精準格擋率下的破防次數與扣血量。
// 用途：替 docs/11_我方機制任務票.md 的 ME-01 建議值提供可重跑的依據。不屬於遊戲程式，不會被打包。
// 執行（專案根目錄）：node tools/design-sim/me01-ward.mjs
// 自學關鍵字：資源收支（sources and sinks）、蒙地卡羅模擬（Monte Carlo simulation）、可重現亂數（seeded RNG）。
//
// 模型假設（與遊戲實際的差異要記得）：
// - 玩家每一擊都有按格擋，只差在精準或一般；不模擬「沒按格擋」和「打斷招式」。
// - 時間一律用遊戲時間；紅袖子彈時間在遊戲時間裡只佔 500 ms，回充也照遊戲時間算。
// - 出招數值手抄自 src/bossScript.ts（2026-12-03，bc21301），改表時要同步。

// ---- 出招時間軸（遊戲時間，毫秒）----
const lead = { lantern: { 1: 720, 2: 720 }, charge: { 1: 3000, 2: 3000 }, bell: { 1: 1600, 2: 1200 }, ribbon: { 1: 2300, 2: 2300 } };
const damage = { lantern: 12, charge: 38, bell: 20, ribbon: 40 };
const recovery = { 1: 1820, 2: 1180 };
const flight = { 1: 1550, 2: 1190 };
const sequence = { 1: ['lantern', 'charge', 'bell', 'lantern', 'ribbon'], 2: ['ribbon', 'lantern', 'charge', 'bell'] };

/** 產生某階段連續 n 輪的命中事件，假設玩家從不打斷招式（最壞情況）。 */
function timeline(phase, cycles) {
  const hits = [];
  let now = 1350;
  for (let c = 0; c < cycles; c++) {
    for (const move of sequence[phase]) {
      const moveAt = now + lead[move][phase];
      const impact = move === 'lantern' ? moveAt + flight[phase] : moveAt;
      hits.push({ t: impact, dmg: damage[move] });
      // 紅魂燈還在飛時不能出下一招（bossScript.beginNextMove 的 blocked）。
      now = Math.max(moveAt + recovery[phase], move === 'lantern' ? impact : 0);
    }
  }
  return hits;
}

/** 可重現的亂數產生器（mulberry32）：同一個種子每次產生同一串數字，模擬結果才能重跑比對。 */
function rng(seed) {
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/**
 * 跑一段時間軸，回傳破防次數與扣血量。
 * p.rule：'overflow' = 護身符不夠付時這一擊沒擋住，照原傷害扣氣血並破防；
 *         'lenient'  = 不夠付也算擋下，只是護身符歸零並破防。
 */
function run(p, hits, perfectRate, seed) {
  const random = rng(seed);
  let ward = p.cap, lastDrain = -1e9, lastT = 0, brokenUntil = -1, breaks = 0, hpLoss = 0, firstBreak = null;
  for (const h of hits) {
    // 回充起點 = 上一個事件、最後一次被扣 + 延遲、破防結束，三者取最晚。破防期間不回充。
    const regenFrom = Math.max(lastT, lastDrain + p.delay * 1000, brokenUntil);
    if (h.t > regenFrom) ward = Math.min(p.cap, ward + (h.t - regenFrom) / 1000 * p.rate);
    lastT = h.t;
    if (h.t < brokenUntil) { hpLoss += h.dmg; continue; }
    if (random() < perfectRate) { ward = Math.min(p.cap, ward + p.refund); continue; }
    const cost = Math.ceil(h.dmg * p.k);
    const breakNow = () => { breaks++; brokenUntil = h.t + p.breakMs; firstBreak ??= h.t; };
    if (cost > ward && p.rule === 'overflow') { hpLoss += h.dmg; ward = 0; lastDrain = h.t; breakNow(); continue; }
    ward -= cost; lastDrain = h.t;
    if (ward <= 0) { ward = 0; breakNow(); }
  }
  return { breaks, hpLoss, firstBreak };
}

const cycles = 12;
const hits = { 1: timeline(1, cycles), 2: timeline(2, cycles) };
const rates = [0, 0.2, 0.5, 0.8];

/** 對一組參數輸出每輪平均破防次數與扣血量（200 個種子平均）。 */
function report(name, p) {
  const rows = [];
  for (const phase of [1, 2]) {
    const cells = rates.map((rate) => {
      let b = 0, hp = 0;
      for (let s = 1; s <= 200; s++) { const x = run(p, hits[phase], rate, s); b += x.breaks; hp += x.hpLoss; }
      return `精準${rate * 100}%：破防 ${(b / 200 / cycles).toFixed(2)}、扣血 ${(hp / 200 / cycles).toFixed(1)}`;
    });
    const first = run(p, hits[phase], 0, 1).firstBreak;
    rows.push(`  ${phase}階（每輪）｜${cells.join('｜')}｜龜縮首次破防 ${first === null ? '不會' : (first / 1000).toFixed(1) + ' 秒'}`);
  }
  console.log(name + '\n' + rows.join('\n'));
}

report('現行規則（每擊先扣護身符、一般格擋打 2.5 折、上限 32、延遲 2.6 秒、每秒 24）',
  { cap: 32, k: 0.25, delay: 2.6, rate: 24, refund: 0, breakMs: 2000, rule: 'lenient' });
report('建議值（上限 40、一般格擋扣 5 折、延遲 2 秒、每秒 6、精準回補 6、破防 2 秒、不夠付就擋不住）',
  { cap: 40, k: 0.5, delay: 2, rate: 6, refund: 6, breakMs: 2000, rule: 'overflow' });
report('較寬鬆的備案（同上，但不夠付也算擋下，破防 4 秒）',
  { cap: 40, k: 0.5, delay: 2, rate: 6, refund: 6, breakMs: 4000, rule: 'lenient' });

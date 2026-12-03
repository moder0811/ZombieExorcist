// 戰鬥統計與結算文字（純函式，不碰 DOM，方便單元測試）。
// 2026-12-03 從 hud.ts 拆出：hud.ts 一載入就會抓 HTML 元素，在測試環境（沒有 document）無法直接測結算文字。
// 規則依據：docs/22 第二輪第 3 點「打斷計數怎麼拆」、第三輪「兩本帳」。

/**
 * 打斷的四種來源。比喻：「打斷」像記分板上的總得分，四種來源是「怎麼得的分」。
 * - bell：蓄力倒數內打滿引魂鈴（破咒）。★ 計入技能點。
 * - ribbon：子彈時間內射中袖口弱點擊破紅袖。★ 計入技能點。
 * - ultRibbon：五行陣震碎紅袖。首版不算技能點，保留給陣法樹。
 * - ult：五行陣打斷蓄力、鈴擊或紅袖起手。首版不算技能點，保留給陣法樹。
 */
export type InterruptSource = 'bell' | 'ribbon' | 'ultRibbon' | 'ult';

// [舊代碼備查 2026-12-03] export type BattleStats = { timeMs: number; interrupts: number; hits: number; guards: number; perfectGuards: number };
// 舊版三種打斷共用 interrupts，結算看不出「靠技術」還是「靠大招」。新增四個明細欄位，interrupts 保留為總和，數字與舊版相同。
export type BattleStats = {
  timeMs: number;
  /** 打斷總數 = 四個明細相加（戰鬥統計，含五行陣）。 */
  interrupts: number;
  bellBreaks: number;
  ribbonBreaks: number;
  ultRibbonBreaks: number;
  ultInterrupts: number;
  hits: number;
  guards: number;
  perfectGuards: number;
};

/** 開新一場時的空白統計。 */
export function freshStats(): BattleStats {
  return {
    timeMs: 0, interrupts: 0, bellBreaks: 0, ribbonBreaks: 0, ultRibbonBreaks: 0, ultInterrupts: 0,
    hits: 0, guards: 0, perfectGuards: 0,
  };
}

/** 明細欄位對照表（表驅動：加新來源只改這張表）。 */
const interruptField: Record<InterruptSource, 'bellBreaks' | 'ribbonBreaks' | 'ultRibbonBreaks' | 'ultInterrupts'> = {
  bell: 'bellBreaks',
  ribbon: 'ribbonBreaks',
  ultRibbon: 'ultRibbonBreaks',
  ult: 'ultInterrupts',
};

/** 記一次打斷：總數與對應明細同時 +1，確保「總數 = 明細相加」永遠成立。 */
export function countInterrupt(stats: BattleStats, source: InterruptSource) {
  stats.interrupts++;
  stats[interruptField[source]]++;
}

/**
 * 結算文字。
 * - modeLabel 例如「新手模式」，放最前面；兩個模式的評章門檻相同，只標明不分開算（ME-02 第 5 題）。
 * - 受擊 = 這一擊沒有成功應對（沒擋、擋不住破防、破防中被打、誤射白燈），規則見 playerHit.ts。
 * - 打斷有明細時，用★標出計入技能點的兩項（打鈴破咒、擊破紅袖），避免玩家以為五行陣也算（docs/22 第三輪）。
 *   五行陣的兩種來源在畫面上合併為一項，程式仍分開記。
 */
export function settlementText(stats: BattleStats, modeLabel?: string) {
  const ult = stats.ultRibbonBreaks + stats.ultInterrupts;
  const detail = stats.interrupts > 0
    ? '（打鈴破咒 ' + stats.bellBreaks + '★、擊破紅袖 ' + stats.ribbonBreaks + '★、五行陣 ' + ult + '）'
    : '';
  const note = stats.interrupts > 0 ? '　★＝計入技能點' : '';
  return (modeLabel ? modeLabel + '　｜　' : '') + '用時 ' + (stats.timeMs / 1000).toFixed(1) + ' 秒　｜　打斷 ' + stats.interrupts + detail
    + '　｜　受擊 ' + stats.hits + '　｜　格擋 ' + stats.guards + '（精準 ' + stats.perfectGuards + '）' + note;
}

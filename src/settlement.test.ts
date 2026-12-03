// 結算統計測試：對應 docs/22 第二輪第 3 點（打斷拆成 4 個計數）與第三輪（★標示計入技能點的項目）。
import { describe, expect, it } from 'vitest';
import { countInterrupt, freshStats, settlementText } from './settlement';

describe('打斷計數拆分', () => {
  it('四種來源各自記數，總數等於明細相加', () => {
    const stats = freshStats();
    countInterrupt(stats, 'bell');
    countInterrupt(stats, 'bell');
    countInterrupt(stats, 'ribbon');
    countInterrupt(stats, 'ultRibbon');
    countInterrupt(stats, 'ult');
    expect(stats).toMatchObject({ interrupts: 5, bellBreaks: 2, ribbonBreaks: 1, ultRibbonBreaks: 1, ultInterrupts: 1 });
  });
});

describe('結算文字', () => {
  it('沒有打斷時不列明細，也不顯示★說明', () => {
    const stats = freshStats();
    stats.timeMs = 61234;
    stats.hits = 2;
    stats.guards = 5;
    stats.perfectGuards = 1;
    expect(settlementText(stats, '新手模式')).toBe('新手模式　｜　用時 61.2 秒　｜　打斷 0　｜　受擊 2　｜　格擋 5（精準 1）');
  });

  it('有打斷時列出明細，★標出計入技能點的兩項，五行陣兩種來源合併顯示', () => {
    const stats = freshStats();
    countInterrupt(stats, 'bell');
    countInterrupt(stats, 'ribbon');
    countInterrupt(stats, 'ultRibbon');
    countInterrupt(stats, 'ult');
    expect(settlementText(stats, '挑戰模式')).toBe(
      '挑戰模式　｜　用時 0.0 秒　｜　打斷 4（打鈴破咒 1★、擊破紅袖 1★、五行陣 2）　｜　受擊 0　｜　格擋 0（精準 0）　★＝計入技能點',
    );
  });

  it('不帶模式時維持舊格式開頭', () => {
    expect(settlementText(freshStats()).startsWith('用時 0.0 秒')).toBe(true);
  });
});

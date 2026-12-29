import { describe, expect, it } from 'vitest';
import {
  extractWikiAliasesFromHtml,
  healGluedAliases,
} from '../server/scraper/actorProfileScraper.js';

describe('Wikipedia actor alias extraction and glued-alias healing', () => {
  it('splits <br>, <li>, and <div> separated aliases cleanly and removes CJK internal spaces and citations', () => {
    const zhTd = '<ul><li>粟宫双叶<sup>[1]</sup></li><li>设乐夕日（旧艺名）</li></ul>';
    expect(extractWikiAliasesFromHtml(zhTd)).toEqual(['粟宫双叶', '设乐夕日']);

    const jaTd = '設楽 ゆうひ<br>粟宮 ふたば<sup>[2]</sup>';
    expect(extractWikiAliasesFromHtml(jaTd)).toEqual(['設楽ゆうひ', '粟宮ふたば']);

    const mixedTd = '<div>Maria Ozawa</div><div>小澤 マリア</div>';
    expect(extractWikiAliasesFromHtml(mixedTd)).toEqual(['Maria Ozawa', '小澤マリア']);
  });

  it('auto-heals previously glued aliases and deduplicates against primary name', () => {
    const existing = ['粟宫双叶设乐夕日', '設楽 ゆうひ粟宮 ふたば', '手动备注别名'];
    const fresh = ['持野蓬', '粟宫双叶', '设乐夕日', '設楽ゆうひ', '粟宮ふたば'];

    const healed = healGluedAliases(existing, fresh, '設楽ゆうひ');
    expect(healed).toEqual(['手动备注别名', '持野蓬', '粟宫双叶', '设乐夕日', '粟宮ふたば']);
  });
});

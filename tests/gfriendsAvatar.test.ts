import { describe, expect, it } from 'vitest';
import {
  formatGfriendsSource,
  normalizeActorKey,
  parseGfriendsFiletree,
  parseGfriendsFiletreeAll,
} from '../server/scraper/gfriendsAvatar.js';

describe('gfriendsAvatar', () => {
  it('parses Filetree.json and prioritizes curated 0-* studio folders over z-* fallback folders', () => {
    const sample = JSON.stringify({
      Information: { TotalNum: 3 },
      Content: {
        'z-DMM(骑)': {
          '石川澪.jpg': 'AI-Fix-石川澪.jpg?t=1607433809',
          '黒瀬萌衣.jpg': 'AI-Fix-黒瀬萌衣.jpg?t=1607433809',
        },
        '0-Hand-Storage': {
          '石川澪.jpg': '石川澪.jpg?t=1735081451',
        },
      },
    });

    const index = parseGfriendsFiletree(sample);
    expect(index.size).toBe(2);

    const mio = index.get(normalizeActorKey('石川 澪'));
    expect(mio?.dir).toBe('0-Hand-Storage');
    expect(mio?.file).toBe('石川澪.jpg');
    expect(mio?.ext).toBe('.jpg');
    expect(mio?.url).toBe(
      `https://raw.githubusercontent.com/gfriends/gfriends/master/Content/0-Hand-Storage/${encodeURIComponent('石川澪.jpg')}`,
    );

    const moe = index.get(normalizeActorKey('黒瀬萌衣'));
    expect(moe?.dir).toBe('z-DMM(骑)');
    expect(moe?.file).toBe('AI-Fix-黒瀬萌衣.jpg');

    const all = parseGfriendsFiletreeAll(sample);
    const mioAll = all.get(normalizeActorKey('石川澪'));
    expect(mioAll).toHaveLength(2);
    expect(mioAll?.map((e) => e.dir)).toEqual(['0-Hand-Storage', 'z-DMM(骑)']);

    expect(formatGfriendsSource('0-Hand-Storage', '石川澪.jpg')).toEqual({
      sourceLabel: 'Gfriends · 手工精选',
      sourceDetail: '0-Hand-Storage',
      isAiFix: false,
    });
    expect(formatGfriendsSource('z-DMM(骑)', 'AI-Fix-石川澪.jpg')).toEqual({
      sourceLabel: 'Gfriends · DMM(骑)',
      sourceDetail: 'z-DMM(骑)',
      isAiFix: true,
    });
  });
});

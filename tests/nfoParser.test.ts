import { describe, expect, it } from 'vitest';
import { parseNfoXml } from '../server/scanner/nfoParser.js';

describe('nfoParser', () => {
  it('parses Kodi/Jellyfin style movie NFO metadata', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
      <movie>
        <num>IPX-777</num>
        <title>Sample Title</title>
        <studio>IdeaPocket</studio>
        <premiered>2024-06-15</premiered>
        <runtime>125</runtime>
        <actor><name>Actor A</name></actor>
        <actor><name>Actor B</name></actor>
        <genre>Drama</genre>
        <tag>HD</tag>
      </movie>`;

    const parsed = parseNfoXml(xml);
    expect(parsed.code).toBe('IPX-777');
    expect(parsed.title).toBe('Sample Title');
    expect(parsed.studio).toBe('IdeaPocket');
    expect(parsed.releaseDate).toBe('2024-06-15');
    expect(parsed.year).toBe(2024);
    expect(parsed.durationSec).toBe(7500);
    expect(parsed.actors).toEqual(['Actor A', 'Actor B']);
    expect(parsed.tags).toEqual(['Drama', 'HD']);
  });
});

import { describe, expect, it } from 'vitest';
import { parseVideoFilename } from '../server/scanner/codeParser.js';

describe('codeParser', () => {
  it('extracts standard JAV code and Chinese subtitle flag from noisy download filenames', () => {
    const res = parseVideoFilename('hhd800.com@SSIS-001-C.mp4');
    expect(res.code).toBe('SSIS-001');
    expect(res.hasRecognizedCode).toBe(true);
    expect(res.hasSubtitle).toBe(true);
    expect(res.partNumber).toBe(1);
  });

  it('normalizes 5-digit zero-padded DMM codes and extracts CD2 part', () => {
    const res = parseVideoFilename('[thz.la]MIDV00412-CD2.mkv');
    expect(res.code).toBe('MIDV-412');
    expect(res.partNumber).toBe(2);
    expect(res.partLabel).toBe('CD2');
  });

  it('extracts FC2-PPV codes cleanly', () => {
    const res = parseVideoFilename('FC2-PPV-3912045_4K_中字.mp4');
    expect(res.code).toBe('FC2-PPV-3912045');
    expect(res.is4k).toBe(true);
    expect(res.hasSubtitle).toBe(true);
  });

  it('extracts alphanumeric studio prefixes like 300MIUM', () => {
    const res = parseVideoFilename('300MIUM-888-U.mp4');
    expect(res.code).toBe('300MIUM-888');
    expect(res.isUncensored).toBe(true);
  });

  it('falls back to parent folder name when filename has no code', () => {
    const res = parseVideoFilename('movie_full.mp4', 'ABP-999_1080p');
    expect(res.code).toBe('ABP-999');
    expect(res.hasRecognizedCode).toBe(true);
  });

  it('detects LTX, restored, and restored_wm suffixes uniformly as LTX', () => {
    const ltx = parseVideoFilename('489155.com@JUR-897-LTX.mp4');
    expect(ltx.code).toBe('JUR-897');
    expect(ltx.isLtx).toBe(true);
    expect(ltx.isUncensored).toBe(false);
    expect(ltx.hasSubtitle).toBe(false);

    const restored = parseVideoFilename('www.98T.la@MIDA-574.restored [HEVC].mp4');
    expect(restored.code).toBe('MIDA-574');
    expect(restored.isLtx).toBe(true);
    expect(restored.isUncensored).toBe(false);

    const restoredWm = parseVideoFilename('www.98T.la@ABP-159_restored_wm.mp4');
    expect(restoredWm.code).toBe('ABP-159');
    expect(restoredWm.isLtx).toBe(true);
    expect(restoredWm.isUncensored).toBe(false);
  });
});

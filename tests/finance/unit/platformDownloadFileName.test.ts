import { describe, expect, it, beforeEach } from 'vitest';
import {
  platformDownloadFileName,
  sanitizeDownloadFileNamePart,
  setPlatformDownloadComplexName,
} from '@/lib/platformDownloadFileName';

describe('platformDownloadFileName', () => {
  beforeEach(() => {
    setPlatformDownloadComplexName('');
  });

  it('sanitizes illegal filename characters', () => {
    expect(sanitizeDownloadFileNamePart('AMADEUS 11 / test?')).toBe('AMADEUS-11-test');
  });

  it('replaces legacy mkd- prefix with complex name', () => {
    setPlatformDownloadComplexName('AMADEUS 11');
    expect(platformDownloadFileName('mkd-summary-2026-y-all-cat-all.xlsx')).toBe(
      'AMADEUS-11-summary-2026-y-all-cat-all.xlsx',
    );
  });

  it('prefixes non-mkd names with complex name', () => {
    setPlatformDownloadComplexName('Солнечный');
    expect(platformDownloadFileName('protokol-pokana-draft.pdf')).toBe(
      'Солнечный-protokol-pokana-draft.pdf',
    );
  });

  it('falls back to mkd when complex name is empty', () => {
    expect(platformDownloadFileName('summary-2026.xlsx')).toBe('mkd-summary-2026.xlsx');
  });

  it('does not double-prefix the same complex slug', () => {
    setPlatformDownloadComplexName('AMADEUS 11');
    expect(platformDownloadFileName('AMADEUS-11-summary.xlsx')).toBe('AMADEUS-11-summary.xlsx');
  });
});

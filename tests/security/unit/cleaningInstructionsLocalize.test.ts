import { describe, expect, it } from 'vitest';
import { localizeWorkOrderCleaningInstructions } from '@/lib/cleaningInstructions';

const LABELS: Record<string, string> = {
  'admin.cleanInstrKind': 'Вид',
  'admin.cleanInstrSlot': 'Слот',
  'admin.cleanInstrDate': 'Дата',
  'admin.cleanKind_standard': 'Стандартная',
  'admin.cleanKind_deep': 'Генеральная',
  'admin.cleanKind_after_guests': 'После гостей',
  'admin.cleanSlot_morning': 'Утро',
  'admin.cleanSlot_afternoon': 'День',
  'admin.cleanSlot_any': 'Любое',
};

function t(key: string) {
  return LABELS[key] ?? key;
}

describe('localizeWorkOrderCleaningInstructions', () => {
  it('maps baked EN codes to UI labels', () => {
    const raw = [
      'UX-Verify clean mwqs0a2x',
      'Вид: standard',
      'Слот: any',
      'Дата: 2026-12-09',
    ].join('\n');

    expect(localizeWorkOrderCleaningInstructions(raw, t)).toBe(
      [
        'UX-Verify clean mwqs0a2x',
        'Вид: Стандартная',
        'Слот: Любое',
        'Дата: 2026-12-09',
      ].join('\n'),
    );
  });

  it('also accepts English Kind/Slot/Date labels', () => {
    const raw = 'Kind: deep\nSlot: morning\nDate: 2026-01-01';
    expect(localizeWorkOrderCleaningInstructions(raw, t)).toBe(
      'Вид: Генеральная\nСлот: Утро\nДата: 2026-01-01',
    );
  });

  it('leaves unknown codes and free text unchanged', () => {
    expect(localizeWorkOrderCleaningInstructions('Вид: custom_xyz\nNote: wipe', t)).toBe(
      'Вид: custom_xyz\nNote: wipe',
    );
  });

  it('returns empty for blank input', () => {
    expect(localizeWorkOrderCleaningInstructions(null, t)).toBe('');
    expect(localizeWorkOrderCleaningInstructions('  ', t)).toBe('');
  });
});

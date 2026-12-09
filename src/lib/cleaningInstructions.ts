/**
 * Cleaning claim/assign bakes service_kind / time_slot codes into work_orders.instructions
 * as «Вид: standard» / «Слот: any». Localize those codes for the active UI language.
 */

type Translate = (key: string, vars?: Record<string, string | number>) => string;

const KIND_LINE = /^(Вид|Kind|Тип)\s*:\s*(.+)$/i;
const SLOT_LINE = /^(Слот|Slot|Время)\s*:\s*(.+)$/i;
const DATE_LINE = /^(Дата|Date)\s*:\s*(.+)$/i;

function translateCleaningCode(
  t: Translate,
  prefix: 'cleanKind' | 'cleanSlot',
  code: string,
): string {
  const c = code.trim();
  if (!c) return c;
  const key = `admin.${prefix}_${c}`;
  const v = t(key);
  return v === key ? c : v;
}

/** Rewrite baked cleaning codes in WO instructions for the current locale. */
export function localizeWorkOrderCleaningInstructions(
  text: string | null | undefined,
  t: Translate,
): string {
  const raw = String(text ?? '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!raw) return '';

  return raw
    .split('\n')
    .map((line) => {
      const trimmed = line.trimEnd();
      const kindM = trimmed.match(KIND_LINE);
      if (kindM) {
        return `${t('admin.cleanInstrKind')}: ${translateCleaningCode(t, 'cleanKind', kindM[2])}`;
      }
      const slotM = trimmed.match(SLOT_LINE);
      if (slotM) {
        return `${t('admin.cleanInstrSlot')}: ${translateCleaningCode(t, 'cleanSlot', slotM[2])}`;
      }
      const dateM = trimmed.match(DATE_LINE);
      if (dateM) {
        return `${t('admin.cleanInstrDate')}: ${dateM[2].trim()}`;
      }
      return trimmed;
    })
    .join('\n');
}

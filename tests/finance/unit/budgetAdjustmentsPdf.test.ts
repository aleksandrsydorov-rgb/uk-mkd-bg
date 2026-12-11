import { describe, expect, it } from 'vitest';
import {
  buildBudgetAdjustmentsPdfHtml,
  groupBudgetAdjustmentsForPdf,
} from '@/lib/budgetAdjustmentsPdf';
import type { BudgetAdjustment } from '@/lib/budget';

describe('budgetAdjustmentsPdf', () => {
  it('groups history by category with totals', () => {
    const adjustments = [
      {
        id: '1',
        year_id: 'y',
        category_id: 'c1',
        amount_eur: -50,
        reason: 'перерасчет',
        created_by_email: 'a@e2e.local',
        created_at: '2026-01-02T10:00:00Z',
      },
      {
        id: '2',
        year_id: 'y',
        category_id: 'c1',
        amount_eur: 100,
        reason: 'скидка',
        created_by_email: 'a@e2e.local',
        created_at: '2026-01-03T10:00:00Z',
      },
    ] as BudgetAdjustment[];

    const groups = groupBudgetAdjustmentsForPdf({
      adjustments,
      categoryName: () => 'Содержание',
      formatWhen: (iso) => iso.slice(0, 10),
      kindExtra: 'допрасходы',
      kindCredit: 'возврат',
      responsibleLabel: () => 'Иван Петров',
    });

    expect(groups).toHaveLength(1);
    expect(groups[0]?.extraTotal).toBe(50);
    expect(groups[0]?.creditTotal).toBe(100);
    expect(groups[0]?.netTotal).toBe(50);
    expect(groups[0]?.rows[0]?.when).toBe('2026-01-03');
    expect(groups[0]?.rows[0]?.by).toBe('Иван Петров');

    const html = buildBudgetAdjustmentsPdfHtml({
      groups,
      labels: {
        title: 'Корректировки 2026',
        year: '2026',
        status: 'adopted',
        generated: 'now',
        colWhen: 'Когда',
        colKind: 'Вид',
        colAmount: 'Сумма',
        colReason: 'Причина',
        colBy: 'Ответственный',
        extraTotal: 'Допрасходы',
        creditTotal: 'Возврат',
        netTotal: 'Итого',
        empty: 'пусто',
        kindExtra: 'допрасходы',
        kindCredit: 'возврат',
      },
    });
    expect(html).toContain('Содержание');
    expect(html).toContain('скидка');
    expect(html).toContain('Ответственный');
    expect(html).toContain('Иван Петров');
    expect(html).not.toContain('a@e2e.local');
  });
});


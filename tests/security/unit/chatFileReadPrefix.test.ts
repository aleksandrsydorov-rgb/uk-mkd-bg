import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const MIG = 'supabase/migrations/20261130353100_chat_file_read_by_property_prefix.sql';

describe('chat file read by property prefix', () => {
  it('lets owners read chat objects under properties/{id}/ without photo_url row match', () => {
    const sql = readFileSync(path.join(process.cwd(), MIG), 'utf8');
    expect(sql).toMatch(/can_read_chat_file/);
    expect(sql).toMatch(/owns_property\(v_property_id\)/);
    expect(sql).toMatch(/guest_has_action\(v_property_id,\s*'chat\.with_uk'\)/);
    // Fragile equality on chat_messages.photo_url must not gate owner reads.
    expect(sql).not.toMatch(
      /owns_property[\s\S]*storage_object_path\(m\.photo_url\)\s*=\s*v_name/,
    );
  });
});

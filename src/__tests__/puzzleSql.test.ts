import { describe, expect, it } from 'vitest';

// ══════════════════════════════════════════════════════════════════════════════
//  Guard rail for a bug that shipped because plpgsql bodies are only parsed at
//  run time: `answer_puzzle` inserted into `public.puzzle_progress AS pp` and
//  then wrote `on conflict (user_id) do update set streak = pp.streak + 1`.
//  The INSERT alias is NOT in scope inside ON CONFLICT DO UPDATE, so every
//  answer raised
//    'invalid reference to FROM-clause entry for table "puzzle_progress"'
//  and no chips were ever awarded from the math puzzle.
//
//  These tests read the SQL in the migrations so the same pattern can never
//  come back, whether it is re-added by hand or by a regenerated migration.
// ══════════════════════════════════════════════════════════════════════════════

const migrations = import.meta.glob('../../supabase/migrations/*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const files = Object.entries(migrations);
const allSql = files.map(([, sql]) => sql).join('\n');

/** Every `insert into <table> as <alias>` in the migrations. */
function aliasedInserts(sql: string): string[] {
  const re = /insert\s+into\s+[a-z_.]+\s+as\s+[a-z_]+\s*\(/gi;
  return sql.match(re) ?? [];
}

describe('puzzle SQL', () => {
  it('finds the puzzle migrations', () => {
    expect(files.length).toBeGreaterThan(0);
    expect(allSql).toContain('answer_puzzle');
  });

  it('never aliases an INSERT target', () => {
    // An INSERT alias silently shadows nothing useful and makes the ON CONFLICT
    // target unreachable — exactly the bug this suite exists to prevent.
    expect(aliasedInserts(allSql)).toEqual([]);
  });

  it('rewrites the streak using a resolvable table reference', () => {
    const answer = files
      .map(([, sql]) => sql)
      .find((sql) => sql.includes('function public.answer_puzzle'));

    expect(answer).toBeDefined();
    expect(answer).toContain('on conflict (user_id) do update');
    expect(answer).toContain('public.puzzle_progress.streak + 1');
    // The bare alias form is what Postgres refuses.
    expect(answer).not.toMatch(/set\s+streak\s*=\s*pp\.streak/);
  });

  it('awards the reward through the chip ledger', () => {
    const answer = files
      .map(([, sql]) => sql)
      .find((sql) => sql.includes('function public.answer_puzzle'));

    expect(answer).toContain("public.credit_chips(v_user, v_total, 'puzzle_reward'");
  });

  it('keeps the streak bonus capped at +50%', () => {
    const answer = files
      .map(([, sql]) => sql)
      .find((sql) => sql.includes('function public.answer_puzzle'));

    expect(answer).toContain('least(50');
  });
});

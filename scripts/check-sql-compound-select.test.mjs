import { describe, expect, it } from "vitest";

import {
  findCompoundSelectViolations,
  maxCompoundSelectTermsInSql,
} from "./check-sql-compound-select.mjs";

describe("check-sql-compound-select", () => {
  it("counts compound SELECT terms accurately per parenthesis scope", () => {
    const fiveTerms = `
      SELECT 1
      UNION SELECT 2
      UNION ALL SELECT 3
      INTERSECT SELECT 4
      EXCEPT SELECT 5
    `;
    expect(maxCompoundSelectTermsInSql(fiveTerms)).toBe(5);

    const sixTerms = `${fiveTerms} UNION SELECT 6`;
    expect(maxCompoundSelectTermsInSql(sixTerms)).toBe(6);

    const separateCtes = `
      WITH a AS (
        SELECT 1 UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4 UNION ALL SELECT 5
      ), b AS (
        SELECT 6
      )
      SELECT * FROM a UNION ALL SELECT * FROM b
    `;
    expect(maxCompoundSelectTermsInSql(separateCtes)).toBe(5);
  });

  it("ignores UNION keywords in SQL comments and single-quoted literals", () => {
    const sql = `
      -- UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6
      SELECT 'UNION UNION UNION UNION UNION UNION' AS label
      UNION SELECT 'two'
    `;
    expect(maxCompoundSelectTermsInSql(sql)).toBe(2);
  });

  it("reports violations in TypeScript template literals with >5 compound SELECT terms", () => {
    const badSource = `
      export function query() {
        return storage.sql.exec(\`
          SELECT id FROM a
          UNION SELECT id FROM b
          UNION SELECT id FROM c
          UNION SELECT id FROM d
          UNION SELECT id FROM e
          UNION SELECT id FROM f
        \`);
      }
    `;
    const violations = findCompoundSelectViolations(badSource, "apps/worker/src/example.ts");
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain("6 terms (max 5)");
  });

  it("does not flag TypeScript files with 5 or fewer terms", () => {
    const okSource = `
      export function query() {
        return storage.sql.exec(\`
          SELECT id FROM a
          UNION SELECT id FROM b
          UNION SELECT id FROM c
          UNION SELECT id FROM d
          UNION SELECT id FROM e
        \`);
      }
    `;
    expect(findCompoundSelectViolations(okSource, "apps/worker/src/ok.ts")).toEqual([]);
  });
});

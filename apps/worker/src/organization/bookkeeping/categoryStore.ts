import type { SqlStorageValue } from "@cloudflare/workers-types";
import {
  bookkeepingCategoryKindSchema,
  bookkeepingForm990LineSchema,
  bookkeepingFunctionalClassSchema,
  type BookkeepingCategory,
  type BookkeepingCategoryCreateRequest,
  type BookkeepingCategoryUpdateRequest,
} from "@choir/contracts";

import {
  BookkeepingStoreError,
  ensureBookkeepingInitialized,
  writeBookkeepingAudit,
  type BookkeepingActor,
  type BookkeepingStorage,
} from "./settingsStore";

interface CategoryRow {
  readonly [column: string]: SqlStorageValue;
  readonly archived: number;
  readonly built_in: number;
  readonly created_at: string;
  readonly form990_line: string | null;
  readonly functional_class: string | null;
  readonly id: string;
  readonly kind: string;
  readonly name: string;
  readonly sort_order: number;
  readonly system_key: string | null;
  readonly updated_at: string;
}

function rowToCategory(row: CategoryRow): BookkeepingCategory {
  const kindParsed = bookkeepingCategoryKindSchema.safeParse(row.kind);
  const lineParsed =
    row.form990_line !== null ? bookkeepingForm990LineSchema.safeParse(row.form990_line) : null;
  const classParsed =
    row.functional_class !== null
      ? bookkeepingFunctionalClassSchema.safeParse(row.functional_class)
      : null;

  return {
    archived: row.archived === 1,
    builtIn: row.built_in === 1,
    createdAt: row.created_at,
    form990Line: lineParsed?.success ? lineParsed.data : null,
    functionalClass: classParsed?.success ? classParsed.data : null,
    id: row.id,
    kind: kindParsed.success ? kindParsed.data : "expense",
    name: row.name,
    sortOrder: row.sort_order,
    systemKey: row.system_key,
    updatedAt: row.updated_at,
  };
}

export function listBookkeepingCategoriesFromStore(
  storage: BookkeepingStorage,
  organizationId: string,
): readonly BookkeepingCategory[] {
  ensureBookkeepingInitialized(storage, organizationId);
  const rows = storage.sql
    .exec<CategoryRow>(
      `SELECT * FROM bookkeeping_categories
       ORDER BY kind ASC, archived ASC, sort_order ASC, lower(name) ASC, id ASC`,
    )
    .toArray();
  return rows.map(rowToCategory);
}

export function createBookkeepingCategoryInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  input: BookkeepingCategoryCreateRequest,
): BookkeepingCategory {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    if (input.kind === "expense" && input.functionalClass === null) {
      throw new BookkeepingStoreError(
        "validation_failed",
        "Expense categories require a functional class.",
        400,
      );
    }
    if (input.kind === "income" && input.functionalClass !== null) {
      throw new BookkeepingStoreError(
        "validation_failed",
        "Income categories cannot have an expense functional class.",
        400,
      );
    }

    const maxSort = storage.sql
      .exec<{ readonly maxSort: number | null }>(
        "SELECT MAX(sort_order) AS maxSort FROM bookkeeping_categories WHERE kind = ?",
        input.kind,
      )
      .toArray()
      .at(0);
    const sortOrder = input.sortOrder ?? (maxSort?.maxSort ?? 0) + 10;
    const id = crypto.randomUUID();

    storage.sql.exec(
      `INSERT INTO bookkeeping_categories
        (id, name, kind, form990_line, functional_class, system_key, built_in, archived, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, NULL, 0, 0, ?, ?, ?)`,
      id,
      input.name.trim(),
      input.kind,
      input.form990Line ?? null,
      input.kind === "expense" ? input.functionalClass : null,
      sortOrder,
      nowIso,
      nowIso,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.category.created",
      "bookkeeping_category",
      id,
      {
        form990Line: input.form990Line ?? null,
        functionalClass: input.functionalClass ?? null,
        kind: input.kind,
        name: input.name.trim(),
      },
      nowIso,
    );

    const created = storage.sql
      .exec<CategoryRow>("SELECT * FROM bookkeeping_categories WHERE id = ? LIMIT 1", id)
      .toArray()
      .at(0);
    if (!created) {
      throw new Error("Failed to read created bookkeeping category.");
    }
    return rowToCategory(created);
  });
}

export function updateBookkeepingCategoryInStore(
  storage: BookkeepingStorage,
  actor: BookkeepingActor,
  categoryId: string,
  input: BookkeepingCategoryUpdateRequest,
): BookkeepingCategory {
  const nowIso = new Date().toISOString();
  return storage.transactionSync(() => {
    ensureBookkeepingInitialized(storage, actor.organizationId, nowIso);
    const existing = storage.sql
      .exec<CategoryRow>("SELECT * FROM bookkeeping_categories WHERE id = ? LIMIT 1", categoryId)
      .toArray()
      .at(0);
    if (!existing) {
      throw new BookkeepingStoreError(
        "category_not_found",
        "The requested Finance Category was not found.",
        404,
      );
    }

    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const nextArchived =
      input.archived !== undefined ? (input.archived ? 1 : 0) : existing.archived;
    const nextForm990Line =
      input.form990Line === undefined ? existing.form990_line : input.form990Line;
    const nextFunctionalClass =
      input.functionalClass === undefined ? existing.functional_class : input.functionalClass;
    const nextSortOrder = input.sortOrder ?? existing.sort_order;

    if (existing.kind === "expense" && nextFunctionalClass === null) {
      throw new BookkeepingStoreError(
        "validation_failed",
        "Expense categories require a functional class.",
        400,
      );
    }
    if (existing.kind === "income" && nextFunctionalClass !== null) {
      throw new BookkeepingStoreError(
        "validation_failed",
        "Income categories cannot have an expense functional class.",
        400,
      );
    }

    storage.sql.exec(
      `UPDATE bookkeeping_categories
       SET name = ?, archived = ?, form990_line = ?, functional_class = ?,
           sort_order = ?, updated_at = ?
       WHERE id = ?`,
      nextName,
      nextArchived,
      nextForm990Line,
      nextFunctionalClass,
      nextSortOrder,
      nowIso,
      categoryId,
    );

    writeBookkeepingAudit(
      storage,
      actor,
      "bookkeeping.category.updated",
      "bookkeeping_category",
      categoryId,
      {
        archived: nextArchived === 1,
        form990Line: nextForm990Line,
        functionalClass: nextFunctionalClass,
        name: nextName,
      },
      nowIso,
    );

    const updated = storage.sql
      .exec<CategoryRow>("SELECT * FROM bookkeeping_categories WHERE id = ? LIMIT 1", categoryId)
      .toArray()
      .at(0);
    if (!updated) {
      throw new Error("Failed to read updated bookkeeping category.");
    }
    return rowToCategory(updated);
  });
}

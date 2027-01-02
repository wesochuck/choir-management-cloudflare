import {
  Fragment,
  useMemo,
  useState,
  type DragEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { paginateRows } from "./pagination";

export type DataTableSortDirection = "asc" | "desc";

export type DataTablePresentation = "table" | "card";

export interface DataTableRenderContext {
  readonly presentation: DataTablePresentation;
}

export interface DataTableRowContext<T> {
  readonly index: number;
  readonly presentation: DataTablePresentation;
  readonly rows: readonly T[];
}

export interface DataTablePagination {
  readonly page: number;
  readonly pageSize: number;
  readonly onPageChange: (page: number) => void;
  readonly onPageSizeChange?: (pageSize: number) => void;
  readonly pageSizeOptions?: readonly number[];
}

export interface DataTableRowProps {
  readonly className?: string;
  readonly draggable?: boolean;
  readonly onClick?: (event: MouseEvent<HTMLElement>) => void;
  readonly onDragEnd?: (event: DragEvent<HTMLElement>) => void;
  readonly onDragOver?: (event: DragEvent<HTMLElement>) => void;
  readonly onDragStart?: (event: DragEvent<HTMLElement>) => void;
  readonly onDrop?: (event: DragEvent<HTMLElement>) => void;
  readonly onPointerCancel?: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerDown?: (event: PointerEvent<HTMLElement>) => void;
  readonly onPointerUp?: (event: PointerEvent<HTMLElement>) => void;
}

interface DataTableElementRowEventProps<T extends HTMLElement> {
  readonly onDragEnd: ((event: DragEvent<T>) => void) | undefined;
  readonly onDragOver: ((event: DragEvent<T>) => void) | undefined;
  readonly onDragStart: ((event: DragEvent<T>) => void) | undefined;
  readonly onDrop: ((event: DragEvent<T>) => void) | undefined;
  readonly onPointerCancel: ((event: PointerEvent<T>) => void) | undefined;
  readonly onPointerDown: ((event: PointerEvent<T>) => void) | undefined;
  readonly onPointerUp: ((event: PointerEvent<T>) => void) | undefined;
}

function wrapDragHandler<T extends HTMLElement>(
  handler: ((event: DragEvent<HTMLElement>) => void) | undefined,
): ((event: DragEvent<T>) => void) | undefined {
  if (!handler) return undefined;
  return (event) => {
    handler(event);
  };
}

function wrapPointerHandler<T extends HTMLElement>(
  handler: ((event: PointerEvent<HTMLElement>) => void) | undefined,
): ((event: PointerEvent<T>) => void) | undefined {
  if (!handler) return undefined;
  return (event) => {
    handler(event);
  };
}

function dataTableElementRowEventProps<T extends HTMLElement>(
  rowProps: DataTableRowProps | undefined,
): DataTableElementRowEventProps<T> {
  return {
    onDragEnd: wrapDragHandler(rowProps?.onDragEnd),
    onDragOver: wrapDragHandler(rowProps?.onDragOver),
    onDragStart: wrapDragHandler(rowProps?.onDragStart),
    onDrop: wrapDragHandler(rowProps?.onDrop),
    onPointerCancel: wrapPointerHandler(rowProps?.onPointerCancel),
    onPointerDown: wrapPointerHandler(rowProps?.onPointerDown),
    onPointerUp: wrapPointerHandler(rowProps?.onPointerUp),
  };
}

export interface DataTableColumn<T> {
  readonly align?: "left" | "center" | "right";
  readonly className?: string;
  readonly header: string;
  readonly headerContent?: ReactNode;
  readonly id: string;
  readonly mobileLabel?: string;
  readonly render: (row: T, context: DataTableRenderContext) => ReactNode;
  readonly sortValue?: (row: T) => boolean | number | string | null | undefined;
}

export interface DataTableSort {
  readonly columnId: string;
  readonly direction: DataTableSortDirection;
}

export interface DataTableProps<T> {
  readonly columns: readonly DataTableColumn<T>[];
  readonly emptyMessage?: string;
  readonly expandedRowId?: string | null;
  readonly getRowProps?: (row: T, context: DataTableRowContext<T>) => DataTableRowProps | undefined;
  readonly initialSort?: DataTableSort;
  readonly isRowInteractive?: (row: T, context: DataTableRowContext<T>) => boolean;
  readonly keySelector: (row: T) => string;
  readonly onRowClick?: (row: T) => void;
  readonly pagination?: DataTablePagination;
  readonly renderExpandedRow?: (row: T, presentation: DataTablePresentation) => ReactNode;
  readonly renderMobileCard?: (row: T, context: DataTableRowContext<T>) => ReactNode;
  readonly rowLabel?: (row: T) => string | undefined;
  readonly rows: readonly T[];
}

function isInteractiveTarget(target: EventTarget | null, currentTarget: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const closest = target.closest(
    "a,button,input,select,textarea,[role='button'],.table-actions,.data-table__cell--actions,.data-table-card__field--actions",
  );
  return closest !== null && closest !== currentTarget;
}

function isActionColumn<T>(column: DataTableColumn<T>): boolean {
  return (
    column.id === "action" ||
    column.id === "actions" ||
    /^(action|actions|manage)$/i.test(column.header)
  );
}

function getColumnCellClass<T>(column: DataTableColumn<T>): string | undefined {
  const classes: string[] = [];
  if (isActionColumn(column)) {
    classes.push("data-table__cell--actions");
  }
  if (column.align === "center") {
    classes.push("data-table__cell--center");
  } else if (column.align === "right") {
    classes.push("data-table__cell--right");
  } else if (column.align === "left") {
    classes.push("data-table__cell--left");
  }
  if (column.className) {
    classes.push(column.className);
  }
  return classes.length > 0 ? classes.join(" ") : undefined;
}

function getCardFieldClass<T>(column: DataTableColumn<T>): string {
  const classes: string[] = ["data-table-card__field"];
  if (isActionColumn(column)) {
    classes.push("data-table-card__field--actions");
  }
  if (column.align === "center") {
    classes.push("data-table-card__field--center");
  } else if (column.align === "right") {
    classes.push("data-table-card__field--right");
  } else if (column.align === "left") {
    classes.push("data-table-card__field--left");
  }
  if (column.className) {
    classes.push(column.className);
  }
  return classes.join(" ");
}

function getCardClassName(
  isInteractive: boolean,
  hasCustomMobileCard: boolean,
  customClassName?: string,
): string {
  return [
    isInteractive ? "data-table-card data-table-card--interactive" : "data-table-card",
    hasCustomMobileCard ? "data-table-card--custom" : null,
    customClassName,
  ]
    .filter(Boolean)
    .join(" ");
}

function getCardAriaExpanded(
  isInteractive: boolean,
  hasExpandedRenderer: boolean,
  isExpanded: boolean,
): boolean | undefined {
  return isInteractive && hasExpandedRenderer ? isExpanded : undefined;
}

const sortCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

function isEmptySortValue(value: boolean | number | string | null | undefined): boolean {
  return (
    value === null ||
    value === undefined ||
    value === "" ||
    (typeof value === "number" && Number.isNaN(value))
  );
}

function compareValues(
  left: boolean | number | string | null | undefined,
  right: boolean | number | string | null | undefined,
): number {
  const leftEmpty = isEmptySortValue(left);
  const rightEmpty = isEmptySortValue(right);
  if (leftEmpty && rightEmpty) return 0;
  if (leftEmpty) return 1;
  if (rightEmpty) return -1;
  if (left === right) return 0;
  if (typeof left === "number" && typeof right === "number") return left - right;
  if (typeof left === "boolean" && typeof right === "boolean") {
    return Number(left) - Number(right);
  }
  return sortCollator.compare(String(left), String(right));
}

export function DataTable<T>({
  columns,
  emptyMessage = "No results",
  expandedRowId = null,
  getRowProps,
  initialSort,
  isRowInteractive,
  keySelector,
  onRowClick,
  pagination,
  renderExpandedRow,
  renderMobileCard,
  rowLabel,
  rows,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<DataTableSort | null>(initialSort ?? null);
  const sortedRows = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find(({ id }) => id === sort.columnId);
    if (!column?.sortValue) return rows;
    const sortValue = column.sortValue;
    return rows
      .map((row) => ({ row, value: sortValue(row) }))
      .sort((left, right) => {
        const leftValue = left.value;
        const rightValue = right.value;
        const leftEmpty = isEmptySortValue(leftValue);
        const rightEmpty = isEmptySortValue(rightValue);
        if (leftEmpty !== rightEmpty) return leftEmpty ? 1 : -1;
        const comparison = compareValues(leftValue, rightValue);
        return sort.direction === "asc" ? comparison : -comparison;
      })
      .map(({ row }) => row);
  }, [columns, rows, sort]);

  const paginated = useMemo(() => {
    if (!pagination) return { page: 1, pageCount: 1, rows: sortedRows };
    return paginateRows(sortedRows, pagination.page, pagination.pageSize);
  }, [pagination, sortedRows]);

  const visibleRows = paginated.rows;
  const pageCount = paginated.pageCount;
  const currentPage = pagination ? paginated.page : 1;
  const pageSize = pagination?.pageSize ?? sortedRows.length;
  const startIndex = pagination ? (currentPage - 1) * pageSize : 0;

  function toggleSort(column: DataTableColumn<T>): void {
    if (!column.sortValue) return;
    if (pagination) {
      pagination.onPageChange(1);
    }
    setSort((current) => {
      if (current?.columnId !== column.id) {
        return { columnId: column.id, direction: "asc" };
      }
      if (current.direction === "asc") {
        return { columnId: column.id, direction: "desc" };
      }
      return null;
    });
  }

  if (rows.length === 0) {
    return <p className="empty-state">{emptyMessage}</p>;
  }

  const showPagination =
    pagination !== undefined &&
    (pageCount > 1 || (pagination.onPageSizeChange !== undefined && sortedRows.length > 0));

  return (
    <div className="data-table-container">
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.columnId === column.id;
                const cellClass = getColumnCellClass(column);
                return (
                  <th
                    aria-sort={
                      active ? (sort.direction === "asc" ? "ascending" : "descending") : "none"
                    }
                    className={cellClass}
                    key={column.id}
                  >
                    {column.sortValue ? (
                      <button
                        aria-label={`Sort by ${column.header}`}
                        className="data-table__sort-button"
                        onClick={() => {
                          toggleSort(column);
                        }}
                        type="button"
                      >
                        {column.header}
                        <span aria-hidden="true">
                          {active ? (sort.direction === "asc" ? " ↑" : " ↓") : " ↕"}
                        </span>
                      </button>
                    ) : (
                      (column.headerContent ?? column.header)
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, localIndex) => {
              const index = startIndex + localIndex;
              const rowId = keySelector(row);
              const isExpanded = renderExpandedRow !== undefined && expandedRowId === rowId;
              const rowContext: DataTableRowContext<T> = {
                index,
                presentation: "table",
                rows: sortedRows,
              };
              const isInteractive =
                Boolean(onRowClick) &&
                (isRowInteractive ? isRowInteractive(row, rowContext) : true);
              const customRowProps = getRowProps?.(row, rowContext);
              const rowClassName =
                [isInteractive ? "data-table__row--interactive" : null, customRowProps?.className]
                  .filter(Boolean)
                  .join(" ") || undefined;
              const rowEventProps =
                dataTableElementRowEventProps<HTMLTableRowElement>(customRowProps);
              return (
                <Fragment key={rowId}>
                  <tr
                    aria-label={isInteractive ? (rowLabel?.(row) ?? "Open row") : undefined}
                    className={rowClassName}
                    draggable={customRowProps?.draggable}
                    onClick={(event) => {
                      customRowProps?.onClick?.(event);
                      if (event.defaultPrevented) return;
                      if (!isInteractive || isInteractiveTarget(event.target, event.currentTarget))
                        return;
                      onRowClick?.(row);
                    }}
                    onKeyDown={(event) => {
                      if (!isInteractive || isInteractiveTarget(event.target, event.currentTarget))
                        return;
                      if (event.key !== "Enter" && event.key !== " ") return;
                      event.preventDefault();
                      onRowClick?.(row);
                    }}
                    {...rowEventProps}
                    tabIndex={isInteractive ? 0 : undefined}
                  >
                    {columns.map((column) => (
                      <td className={getColumnCellClass(column)} key={column.id}>
                        {column.render(row, { presentation: "table" })}
                      </td>
                    ))}
                  </tr>
                  {isExpanded ? (
                    <tr className="data-table__expanded-row">
                      <td className="data-table__expanded-cell" colSpan={columns.length}>
                        {renderExpandedRow(row, "table")}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="data-table-cards">
        {visibleRows.map((row, localIndex) => {
          const index = startIndex + localIndex;
          const rowId = keySelector(row);
          const isExpanded = renderExpandedRow !== undefined && expandedRowId === rowId;
          const rowContext: DataTableRowContext<T> = {
            index,
            presentation: "card",
            rows: sortedRows,
          };
          const isInteractive =
            Boolean(onRowClick) && (isRowInteractive ? isRowInteractive(row, rowContext) : true);
          const customRowProps = getRowProps?.(row, rowContext);
          const cardClassName = getCardClassName(
            isInteractive,
            renderMobileCard !== undefined,
            customRowProps?.className,
          );
          const cardEventProps = dataTableElementRowEventProps<HTMLDivElement>(customRowProps);
          return (
            <Fragment key={rowId}>
              <div
                aria-expanded={getCardAriaExpanded(
                  isInteractive,
                  renderExpandedRow !== undefined,
                  isExpanded,
                )}
                aria-label={isInteractive ? (rowLabel?.(row) ?? "Open row") : undefined}
                className={cardClassName}
                draggable={customRowProps?.draggable}
                onClick={(event) => {
                  customRowProps?.onClick?.(event);
                  if (event.defaultPrevented) return;
                  if (!isInteractive || isInteractiveTarget(event.target, event.currentTarget))
                    return;
                  onRowClick?.(row);
                }}
                onKeyDown={(event) => {
                  if (!isInteractive || isInteractiveTarget(event.target, event.currentTarget))
                    return;
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onRowClick?.(row);
                }}
                {...cardEventProps}
                role={isInteractive ? "button" : undefined}
                tabIndex={isInteractive ? 0 : undefined}
              >
                {renderMobileCard
                  ? renderMobileCard(row, rowContext)
                  : columns.map((column) => (
                      <div className={getCardFieldClass(column)} key={column.id}>
                        <span className="data-table-card__label">
                          {column.mobileLabel ?? column.header}
                        </span>
                        <span className="data-table-card__value">
                          {column.render(row, { presentation: "card" })}
                        </span>
                      </div>
                    ))}
              </div>
              {isExpanded ? (
                <div className="data-table-card__expanded">{renderExpandedRow(row, "card")}</div>
              ) : null}
            </Fragment>
          );
        })}
      </div>
      {showPagination ? (
        <nav aria-label="Pagination" className="data-table-pagination">
          {pagination.onPageSizeChange ? (
            <label className="data-table-pagination__size">
              Items per page:{" "}
              <select
                aria-label="Items per page"
                onChange={(event) => {
                  pagination.onPageSizeChange?.(Number(event.target.value));
                }}
                value={String(pageSize)}
              >
                {(pagination.pageSizeOptions ?? [25, 50, 100]).map((option) => (
                  <option key={option} value={String(option)}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <span aria-live="polite" className="data-table-pagination__range">
            {startIndex + 1}–{startIndex + visibleRows.length} of {sortedRows.length} items
          </span>
          <div className="data-table-pagination__controls">
            <label className="data-table-pagination__page">
              <select
                aria-label="Page number"
                onChange={(event) => {
                  pagination.onPageChange(Number(event.target.value));
                }}
                value={String(currentPage)}
              >
                {Array.from({ length: pageCount }, (_, index) => (
                  <option key={index + 1} value={String(index + 1)}>
                    {index + 1}
                  </option>
                ))}
              </select>{" "}
              of {pageCount} pages
            </label>
            <button
              aria-label="Previous page"
              className="data-table-pagination__button"
              disabled={currentPage === 1}
              onClick={() => {
                pagination.onPageChange(currentPage - 1);
              }}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16">
                <path d="M10 3 5 8l5 5" />
              </svg>
            </button>
            <button
              aria-label="Next page"
              className="data-table-pagination__button"
              disabled={currentPage === pageCount}
              onClick={() => {
                pagination.onPageChange(currentPage + 1);
              }}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 16 16">
                <path d="m6 3 5 5-5 5" />
              </svg>
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}

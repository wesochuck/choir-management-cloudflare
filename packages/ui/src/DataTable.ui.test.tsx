import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { DataTable, type DataTableColumn } from "./DataTable";

// Interaction coverage for DataTable (plan §4.13): keyboard sort activation
// with aria-sort, row activation via Enter/Space, interactive cells that must
// not trigger row navigation, mobile-card rendering with mobile labels, and
// pagination keyboard/disabled states. The SSR markup test remains untouched.

interface Member {
  readonly id: string;
  readonly name: string;
  readonly section: string;
}

const MEMBERS: readonly Member[] = [
  { id: "1", name: "Beta Singer", section: "Alto" },
  { id: "2", name: "Alpha Singer", section: "Soprano" },
];

function memberColumns({
  onAction,
}: {
  readonly onAction: (member: Member) => void;
}): readonly DataTableColumn<Member>[] {
  return [
    {
      header: "Name",
      id: "name",
      render: (member) => member.name,
      sortValue: (member) => member.name,
    },
    {
      header: "Section",
      id: "section",
      mobileLabel: "Voice part",
      render: (member) => member.section,
    },
    {
      header: "Manage",
      id: "actions",
      render: (member) => (
        <button
          onClick={() => {
            onAction(member);
          }}
          type="button"
        >
          Edit {member.name}
        </button>
      ),
    },
  ];
}

function firstTableCellText(): string | null {
  const table = document.querySelector("table.data-table");
  if (!table) return null;
  return table.querySelector("tbody tr td")?.textContent ?? null;
}

describe("DataTable interaction", () => {
  it("toggles sort with keyboard activation and reports aria-sort", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction })}
        keySelector={(row) => row.id}
        rows={MEMBERS}
      />,
    );

    const sortButton = screen.getByRole("button", { name: "Sort by Name" });
    expect(firstTableCellText()).toBe("Beta Singer");

    sortButton.focus();
    await user.keyboard("{Enter}");
    expect(sortButton.closest("th")).toHaveAttribute("aria-sort", "ascending");
    expect(firstTableCellText()).toBe("Alpha Singer");

    await user.keyboard("{Enter}");
    expect(sortButton.closest("th")).toHaveAttribute("aria-sort", "descending");
    expect(firstTableCellText()).toBe("Beta Singer");
  });

  it("activates clickable rows with Enter and Space", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction })}
        keySelector={(row) => row.id}
        onRowClick={onRowClick}
        rowLabel={(row) => `Open ${row.name}`}
        rows={MEMBERS}
      />,
    );

    const row = screen.getByRole("button", { name: "Open Beta Singer" });
    row.focus();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenCalledWith(MEMBERS[0]);

    onRowClick.mockClear();
    await user.keyboard(" ");
    expect(onRowClick).toHaveBeenCalledWith(MEMBERS[0]);
  });

  it("does not trigger row navigation from interactive cell controls", async () => {
    const user = userEvent.setup();
    const onAction = vi.fn();
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction })}
        keySelector={(row) => row.id}
        onRowClick={onRowClick}
        rows={MEMBERS}
      />,
    );

    // The table and its mobile-card copy render the same action control;
    // scope to the table to prove the table-row guard.
    const table = document.querySelector("table.data-table");
    expect(table).not.toBeNull();
    if (!(table instanceof HTMLTableElement)) return;
    await user.click(within(table).getByRole("button", { name: "Edit Beta Singer" }));
    expect(onAction).toHaveBeenCalledWith(MEMBERS[0]);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("renders mobile cards with mobile labels alongside the table", () => {
    const onAction = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction })}
        keySelector={(row) => row.id}
        rows={MEMBERS}
      />,
    );

    const cards = document.querySelector(".data-table-cards");
    expect(cards).not.toBeNull();
    if (!(cards instanceof HTMLElement)) return;
    const cardLabels = within(cards).getAllByText("Voice part");
    expect(cardLabels.length).toBeGreaterThan(0);
    expect(within(cards).getByText("Beta Singer")).toBeVisible();
    expect(document.querySelector("table.data-table")).not.toBeNull();
  });

  it("pages with keyboard and disables boundary controls", async () => {
    const user = userEvent.setup();
    function PagedHarness() {
      const [page, setPage] = useState(1);
      const rows: readonly Member[] = [
        { id: "1", name: "One", section: "Soprano" },
        { id: "2", name: "Two", section: "Alto" },
        { id: "3", name: "Three", section: "Tenor" },
        { id: "4", name: "Four", section: "Bass" },
        { id: "5", name: "Five", section: "Soprano" },
      ];
      return (
        <DataTable
          columns={memberColumns({ onAction: () => undefined })}
          keySelector={(row) => row.id}
          pagination={{ onPageChange: setPage, page, pageSize: 2 }}
          rows={rows}
        />
      );
    }
    render(<PagedHarness />);

    const nav = screen.getByRole("navigation", { name: "Pagination" });
    expect(within(nav).getByRole("button", { name: "Previous page" })).toBeDisabled();
    expect(within(nav).getByText("1–2 of 5 items")).toBeVisible();

    const next = within(nav).getByRole("button", { name: "Next page" });
    next.focus();
    await user.keyboard("{Enter}");
    expect(within(nav).getByLabelText("Page number")).toHaveValue("2");
    expect(within(nav).getByText("3–4 of 5 items")).toBeVisible();

    next.focus();
    await user.keyboard("{Enter}");
    expect(within(nav).getByLabelText("Page number")).toHaveValue("3");
    expect(within(nav).getByRole("button", { name: "Next page" })).toBeDisabled();
    expect(within(nav).getByText("5–5 of 5 items")).toBeVisible();
  });

  it("jumps to a selected page", async () => {
    const user = userEvent.setup();
    function PagedHarness() {
      const [page, setPage] = useState(1);
      const rows: readonly Member[] = [
        { id: "1", name: "One", section: "Soprano" },
        { id: "2", name: "Two", section: "Alto" },
        { id: "3", name: "Three", section: "Tenor" },
        { id: "4", name: "Four", section: "Bass" },
        { id: "5", name: "Five", section: "Soprano" },
      ];
      return (
        <DataTable
          columns={memberColumns({ onAction: () => undefined })}
          keySelector={(row) => row.id}
          pagination={{ onPageChange: setPage, page, pageSize: 2 }}
          rows={rows}
        />
      );
    }
    render(<PagedHarness />);

    const nav = screen.getByRole("navigation", { name: "Pagination" });
    const pageSelect = within(nav).getByLabelText("Page number");
    await user.selectOptions(pageSelect, "3");
    expect(within(nav).getByText("5–5 of 5 items")).toBeVisible();
    expect(within(nav).getByLabelText("Page number")).toHaveValue("3");
  });

  it("announces items-per-page selection accessibly", async () => {
    const user = userEvent.setup();
    const onPageSizeChange = vi.fn();
    function SizedHarness() {
      const [page, setPage] = useState(1);
      return (
        <DataTable
          columns={memberColumns({ onAction: () => undefined })}
          keySelector={(row) => row.id}
          pagination={{
            onPageChange: setPage,
            onPageSizeChange,
            page,
            pageSize: 2,
            pageSizeOptions: [2, 4],
          }}
          rows={[
            { id: "1", name: "One", section: "Soprano" },
            { id: "2", name: "Two", section: "Alto" },
            { id: "3", name: "Three", section: "Tenor" },
          ]}
        />
      );
    }
    render(<SizedHarness />);

    const sizeLabel = screen.getByText(/Items per page:/);
    expect(sizeLabel.textContent).toContain("Items per page: ");
    const pageLabel = screen.getByText(/of 2 pages/);
    expect(pageLabel.textContent).toContain(" of 2 pages");

    await user.selectOptions(screen.getByLabelText("Items per page"), "4");
    expect(onPageSizeChange).toHaveBeenCalledWith(4);
  });

  it("supports conditional row interactivity via isRowInteractive", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction: () => undefined })}
        isRowInteractive={(member, context) =>
          member.section === "Soprano" && context.presentation === "table"
        }
        keySelector={(row) => row.id}
        onRowClick={onRowClick}
        rowLabel={(row) => (row.section === "Soprano" ? `Open ${row.name}` : undefined)}
        rows={MEMBERS}
      />,
    );

    // Alpha Singer is Soprano (interactive), Beta Singer is Alto (non-interactive)
    const table = document.querySelector("table.data-table");
    expect(table).not.toBeNull();
    const rows = table?.querySelectorAll("tbody tr");
    expect(rows).toHaveLength(2);

    const betaRow = rows?.[0]; // Alto
    const alphaRow = rows?.[1]; // Soprano

    expect(betaRow).not.toHaveClass("data-table__row--interactive");
    expect(betaRow).not.toHaveAttribute("tabindex");
    expect(betaRow).not.toHaveAttribute("aria-label");

    expect(alphaRow).toHaveClass("data-table__row--interactive");
    expect(alphaRow).toHaveAttribute("tabindex", "0");
    expect(alphaRow).toHaveAttribute("aria-label", "Open Alpha Singer");
    const alphaCard = document.querySelector('.data-table-card[aria-label="Open Alpha Singer"]');
    expect(alphaCard).toBeNull();

    // Clicking non-interactive row does not trigger onRowClick
    if (betaRow) {
      await user.click(betaRow);
      expect(onRowClick).not.toHaveBeenCalled();
    }

    // Clicking interactive row triggers onRowClick
    if (alphaRow) {
      await user.click(alphaRow);
      expect(onRowClick).toHaveBeenCalledWith(MEMBERS[1]);
    }
  });

  it("applies column alignment and custom className to th, td, and card fields", () => {
    const customColumns: readonly DataTableColumn<Member>[] = [
      {
        align: "center",
        className: "custom-status-col",
        header: "Status",
        id: "status",
        mobileLabel: "Member Status",
        render: () => "Active",
      },
      {
        align: "right",
        header: "Score",
        id: "score",
        render: () => "100",
      },
    ];

    render(<DataTable columns={customColumns} keySelector={(row) => row.id} rows={MEMBERS} />);

    const ths = document.querySelectorAll("table.data-table thead th");
    expect(ths[0]).toHaveClass("data-table__cell--center");
    expect(ths[0]).toHaveClass("custom-status-col");
    expect(ths[1]).toHaveClass("data-table__cell--right");

    const tds = document.querySelectorAll("table.data-table tbody td");
    expect(tds[0]).toHaveClass("data-table__cell--center");
    expect(tds[0]).toHaveClass("custom-status-col");
    expect(tds[1]).toHaveClass("data-table__cell--right");

    const cardFields = document.querySelectorAll(".data-table-card__field");
    expect(cardFields[0]).toHaveClass("data-table-card__field--center");
    expect(cardFields[0]).toHaveClass("custom-status-col");
    expect(cardFields[1]).toHaveClass("data-table-card__field--right");
  });

  it("renders custom mobile cards when renderMobileCard is provided while preserving row clicks", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    const onAction = vi.fn();

    render(
      <DataTable
        columns={memberColumns({ onAction })}
        keySelector={(row) => row.id}
        onRowClick={onRowClick}
        renderMobileCard={(member) => (
          <div className="custom-mobile-card">
            <span>{`Custom: ${member.name}`}</span>
            <button
              onClick={() => {
                onAction(member);
              }}
              type="button"
            >
              Overflow
            </button>
          </div>
        )}
        rowLabel={(member) => `Open ${member.name}`}
        rows={MEMBERS}
      />,
    );

    const cards = document.querySelectorAll(".data-table-card--custom");
    expect(cards).toHaveLength(2);
    expect(document.querySelectorAll(".data-table-card__field")).toHaveLength(0);
    expect(screen.getByText("Custom: Beta Singer")).toBeInTheDocument();

    await user.click(screen.getByText("Custom: Beta Singer"));
    expect(onRowClick).toHaveBeenCalledWith(MEMBERS[0]);

    onRowClick.mockClear();
    const [firstOverflow] = screen.getAllByRole("button", { name: "Overflow" });
    if (!firstOverflow) throw new Error("Missing overflow button");
    await user.click(firstOverflow);
    expect(onAction).toHaveBeenCalledWith(MEMBERS[0]);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("invokes custom getRowProps onClick on non-interactive mobile cards", async () => {
    const user = userEvent.setup();
    const onCardClick = vi.fn();
    render(
      <DataTable
        columns={memberColumns({ onAction: () => undefined })}
        getRowProps={(member, { presentation }) =>
          presentation === "card"
            ? {
                className: "custom-card-click",
                onClick: () => {
                  onCardClick(member);
                },
              }
            : undefined
        }
        isRowInteractive={(_member, { presentation }) => presentation === "table"}
        keySelector={(row) => row.id}
        onRowClick={() => undefined}
        rows={MEMBERS}
      />,
    );

    const cards = document.querySelectorAll(".data-table-cards .data-table-card");
    const firstCard = cards[0];
    expect(firstCard).toBeDefined();
    expect(firstCard).toHaveClass("custom-card-click");
    expect(firstCard).not.toHaveAttribute("role", "button");
    if (firstCard) {
      await user.click(firstCard);
    }
    expect(onCardClick).toHaveBeenCalledWith(MEMBERS[0]);
  });
});

it("evaluates sort keys once per row while preserving natural ordering and empty-last sorting", async () => {
  const rows: readonly Member[] = [
    { id: "empty", name: "", section: "" },
    ...Array.from({ length: 20 }, (_, index) => ({
      id: String(index),
      name: `Singer ${String(20 - index)}`,
      section: "S1",
    })),
  ];
  const sortValue = vi.fn((row: Member) => row.name || null);
  const user = userEvent.setup();
  render(
    <DataTable
      columns={[{ id: "name", header: "Name", render: (row) => row.name || "Empty", sortValue }]}
      rows={rows}
      keySelector={(row) => row.id}
      initialSort={{ columnId: "name", direction: "asc" }}
    />,
  );
  expect(firstTableCellText()).toBe("Singer 1");
  expect(sortValue).toHaveBeenCalledTimes(rows.length);
  expect(document.querySelector("table tbody tr:last-child td")?.textContent).toBe("Empty");
  sortValue.mockClear();
  await user.click(screen.getByRole("button", { name: "Sort by Name" }));
  expect(firstTableCellText()).toBe("Singer 20");
  expect(sortValue).toHaveBeenCalledTimes(rows.length);
  expect(document.querySelector("table tbody tr:last-child td")?.textContent).toBe("Empty");
});

it("sorts NaN numeric values consistently as empty at the end in both directions", async () => {
  interface ScoreRow {
    readonly id: string;
    readonly score: number;
  }
  const rows: readonly ScoreRow[] = [
    { id: "nan", score: Number.NaN },
    { id: "ten", score: 10 },
    { id: "two", score: 2 },
  ];
  const user = userEvent.setup();
  render(
    <DataTable
      columns={[
        {
          header: "Score",
          id: "score",
          render: (row) => row.id,
          sortValue: (row) => row.score,
        },
      ]}
      initialSort={{ columnId: "score", direction: "asc" }}
      keySelector={(row) => row.id}
      rows={rows}
    />,
  );
  const bodyOrder = () =>
    Array.from(document.querySelectorAll("table tbody tr td")).map((cell) => cell.textContent);
  expect(bodyOrder()).toEqual(["two", "ten", "nan"]);

  await user.click(screen.getByRole("button", { name: "Sort by Score" }));
  expect(bodyOrder()).toEqual(["ten", "two", "nan"]);
});

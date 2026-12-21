import { useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@choir/ui";
import type {
  ComplianceAssignee,
  NonprofitComplianceSettingsResponse,
  NonprofitComplianceTask,
} from "@choir/contracts";
import { MAX_COMPLIANCE_TASKS } from "@choir/contracts";
import { complianceTaskStatus } from "@choir/domain";

import { RequirementCell, ResponsibleCell, StatusCell, TaskActionButtons } from "./cells";
import { ArchivedTasks } from "./dialogs/ArchivedTasks";
import { TaskEditor } from "./dialogs/TaskEditor";
import {
  calculateTaskStatus,
  formatDateOnlyLocal,
  recurrenceLabel,
  responsibleDisplay,
  statusSortValue,
  type ComplianceDraft,
  type TaskCardActions,
} from "./types";

type ComplianceFilter = "all" | "needs_due_date" | "completed" | "archived";

export interface ComplianceCatalogViewProps {
  readonly actions: TaskCardActions;
  readonly assignees: readonly ComplianceAssignee[];
  readonly draft: ComplianceDraft | null;
  readonly editingTaskId: string | null;
  readonly onAdd: () => void;
  readonly onCancelEdit: () => void;
  readonly onField: (field: keyof ComplianceDraft, value: string | number | boolean) => void;
  readonly onRestore: (task: NonprofitComplianceTask) => void;
  readonly onSave: () => void;
  readonly onToggle: (enabled: boolean) => void;
  readonly operationBusy: boolean;
  readonly settings: NonprofitComplianceSettingsResponse;
  readonly timezone: string;
  readonly today: string;
}

export function ComplianceCatalogView({
  actions,
  assignees,
  draft,
  editingTaskId,
  onAdd,
  onCancelEdit,
  onField,
  onRestore,
  onSave,
  onToggle,
  operationBusy,
  settings,
  timezone,
  today,
}: ComplianceCatalogViewProps): React.JSX.Element {
  const [filter, setFilter] = useState<ComplianceFilter>("all");

  const activeTasks = useMemo(
    () => settings.tasks.filter((task) => !task.archived),
    [settings.tasks],
  );
  const archivedTasks = useMemo(
    () => settings.tasks.filter((task) => task.archived),
    [settings.tasks],
  );
  const needsDueDateCount = useMemo(
    () => activeTasks.filter((task) => task.applicable && !task.nextDueDate).length,
    [activeTasks],
  );
  const completedCount = useMemo(
    () => activeTasks.filter((task) => complianceTaskStatus(task, today) === "completed").length,
    [activeTasks, today],
  );
  const builtinCount = activeTasks.filter((t) => t.source === "builtin").length;
  const customCount = activeTasks.filter((t) => t.source === "custom").length;
  const atCap = settings.tasks.length >= MAX_COMPLIANCE_TASKS;

  const visibleTasks = useMemo(() => {
    if (filter === "archived") return [];
    if (filter === "needs_due_date") {
      return activeTasks.filter((task) => task.applicable && !task.nextDueDate);
    }
    if (filter === "completed") {
      return activeTasks.filter((task) => complianceTaskStatus(task, today) === "completed");
    }
    return activeTasks;
  }, [activeTasks, filter, today]);

  const columns: readonly DataTableColumn<NonprofitComplianceTask>[] = useMemo(
    () => [
      {
        header: "Requirement",
        id: "requirement",
        render: (task) => <RequirementCell task={task} timezone={timezone} />,
        sortValue: (task) => task.title,
      },
      {
        className: "compliance-cell--nowrap",
        header: "Status",
        id: "status",
        render: (task) => (
          <StatusCell
            paused={!settings.enabled && task.source === "builtin"}
            status={calculateTaskStatus(task, today)}
          />
        ),
        sortValue: (task) => statusSortValue(task, today),
      },
      {
        className: "compliance-cell--nowrap",
        header: "Due & cadence",
        id: "nextDue",
        render: (task) => (
          <div className="compliance-due-cell">
            <span
              className={
                task.nextDueDate ? "compliance-due-cell__date" : "compliance-due-cell__date--empty"
              }
            >
              {task.nextDueDate ? formatDateOnlyLocal(task.nextDueDate, timezone) : "No due date"}
            </span>
            <span className="compliance-due-cell__cadence">{recurrenceLabel(task)}</span>
          </div>
        ),
        sortValue: (task) => task.nextDueDate,
      },
      {
        header: "Owner",
        id: "responsible",
        render: (task) => <ResponsibleCell assignees={assignees} task={task} />,
        sortValue: (task) => responsibleDisplay(task, assignees),
      },
      {
        className: "compliance-cell--nowrap compliance-cell--actions-wide",
        header: "Actions",
        id: "actions",
        render: (task) =>
          editingTaskId === task.id ? null : (
            <TaskActionButtons actions={actions} operationBusy={operationBusy} task={task} />
          ),
      },
    ],
    [actions, assignees, editingTaskId, operationBusy, settings.enabled, timezone, today],
  );

  const filterChips: readonly {
    readonly count: number;
    readonly id: ComplianceFilter;
    readonly label: string;
  }[] = [
    { count: activeTasks.length, id: "all", label: "All" },
    { count: needsDueDateCount, id: "needs_due_date", label: "Needs due date" },
    { count: completedCount, id: "completed", label: "Completed" },
    { count: archivedTasks.length, id: "archived", label: "Archived" },
  ];

  return (
    <div className="compliance-catalog">
      <div className="compliance-panel__header">
        <div className="compliance-panel__heading">
          <h2 className="compliance-panel__title" id="nonprofit-compliance-title">
            Compliance &amp; deadlines
          </h2>
          <p className="compliance-panel__subtitle">
            Owners and Administrators get weekly email reminders starting 4 weeks before each due
            date.{settings.enabled ? " Built-in nonprofit filings are active." : ""}
          </p>
        </div>
        <div className="compliance-panel__controls">
          <label
            className="compliance-switch"
            htmlFor="nonprofit-enabled-checkbox"
            title="Pauses built-in nonprofit obligations when off; custom reminders continue independently."
          >
            <span className="compliance-switch__label">Nonprofit filings</span>
            <input
              aria-checked={settings.enabled}
              checked={settings.enabled}
              className="compliance-switch__input"
              disabled={operationBusy}
              id="nonprofit-enabled-checkbox"
              onChange={(e) => {
                onToggle(e.target.checked);
              }}
              role="switch"
              type="checkbox"
            />
            <span aria-hidden="true" className="compliance-switch__track">
              <span className="compliance-switch__thumb" />
            </span>
          </label>
          <span aria-hidden="true" className="compliance-panel__divider" />
          <button
            className="button button--primary button--control-height"
            disabled={operationBusy || atCap}
            onClick={() => {
              onAdd();
            }}
            title={
              atCap
                ? `The compliance catalog is full (${String(MAX_COMPLIANCE_TASKS)} reminders).`
                : "Add a custom compliance reminder"
            }
            type="button"
          >
            Add reminder
          </button>
        </div>
      </div>

      {!settings.enabled ? (
        <div className="compliance-paused-banner" role="status">
          <p>
            Nonprofit filings are paused. Built-in reminders are stopped and history is preserved;
            custom reminders continue independently.
          </p>
        </div>
      ) : null}

      {atCap ? (
        <p className="field__hint compliance-cap-note" role="status">
          The compliance catalog is full ({String(MAX_COMPLIANCE_TASKS)} reminders including
          archived). Archive history is retained; restore or edit within the cap.
        </p>
      ) : null}

      <div className="compliance-toolbar">
        <div aria-label="Filter requirements" className="compliance-filters" role="group">
          {filterChips.map((chip) => {
            const active = filter === chip.id;
            return (
              <button
                aria-pressed={active}
                className={`compliance-filter-chip${active ? " compliance-filter-chip--active" : ""}`}
                key={chip.id}
                onClick={() => {
                  setFilter(chip.id);
                }}
                type="button"
              >
                <span>{chip.label}</span>
                <span className="compliance-filter-chip__count">{String(chip.count)}</span>
              </button>
            );
          })}
        </div>
        <span className="compliance-summary-count">
          {String(builtinCount)} built-in · {String(customCount)} custom
        </span>
      </div>

      {filter === "archived" ? (
        archivedTasks.length > 0 ? (
          <ArchivedTasks
            onRestore={onRestore}
            operationBusy={operationBusy}
            tasks={archivedTasks}
          />
        ) : (
          <p className="compliance-empty-note">No archived reminders.</p>
        )
      ) : visibleTasks.length > 0 ? (
        <div
          className={`compliance-tasks-table${!settings.enabled ? " compliance-tasks-table--paused" : ""}`}
        >
          <DataTable
            columns={columns}
            emptyMessage="No active compliance requirements."
            expandedRowId={editingTaskId}
            initialSort={{ columnId: "status", direction: "asc" }}
            keySelector={(task) => task.id}
            renderExpandedRow={(task) => (
              <TaskEditor
                assignees={assignees}
                draft={editingTaskId === task.id ? draft : null}
                onCancel={onCancelEdit}
                onField={onField}
                onSave={onSave}
                operationBusy={operationBusy}
                task={task}
              />
            )}
            rowLabel={(task) => task.title}
            rows={visibleTasks}
          />
        </div>
      ) : (
        <p className="compliance-empty-note">No reminders match this filter.</p>
      )}

      {filter !== "archived" ? (
        <ArchivedTasks onRestore={onRestore} operationBusy={operationBusy} tasks={archivedTasks} />
      ) : null}

      <p className="compliance-footer-note">
        Note: Deadlines are Organization-entered reminders only. This app does not determine whether
        a filing is legally required or completed with the government—Administrators confirm
        applicability and dates.
      </p>
    </div>
  );
}

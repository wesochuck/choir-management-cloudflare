import type { WebsiteSection } from "@choir/contracts";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Plus,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { ReactNode } from "react";
import { sectionDisplayName } from "./sectionCatalog";

interface EditableSectionWrapperProps {
  readonly section: WebsiteSection;
  readonly index: number;
  readonly total: number;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly onSelect: () => void;
  readonly onEdit: () => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onDuplicate: () => void;
  readonly onToggleHidden: () => void;
  readonly onDelete: () => void;
  readonly onAddAfter: () => void;
  readonly children: ReactNode;
}

function SectionEditButton({
  sectionType,
  label,
  disabled,
  onEdit,
}: {
  readonly sectionType: WebsiteSection["type"];
  readonly label: string;
  readonly disabled: boolean;
  readonly onEdit: () => void;
}) {
  if (sectionType === "rich_text") return null;
  const isHero = sectionType === "hero";
  return (
    <button
      aria-label={isHero ? "Change layout" : `Edit ${label}`}
      className="website-section-toolbar__btn"
      disabled={disabled}
      onClick={onEdit}
      title={isHero ? "Change layout" : "Section options"}
      type="button"
    >
      <SlidersHorizontal aria-hidden="true" size={14} />
      <span>{isHero ? "Layout" : "Edit"}</span>
    </button>
  );
}

export function EditableSectionWrapper({
  section,
  index,
  total,
  selected,
  disabled,
  onSelect,
  onEdit,
  onMoveUp,
  onMoveDown,
  onDuplicate,
  onToggleHidden,
  onDelete,
  onAddAfter,
  children,
}: EditableSectionWrapperProps) {
  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    transform,
    isDragging,
  } = useDraggable({
    id: section.id,
    disabled,
  });

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: section.id,
    disabled,
  });

  const dragStyle = transform
    ? { transform: `translate3d(${String(transform.x)}px, ${String(transform.y)}px, 0)` }
    : undefined;

  const label = sectionDisplayName(section);
  const addDisabled = disabled || total >= 40;
  const maxReachedTitle = total >= 40 ? "Maximum of 40 sections reached" : undefined;

  return (
    <div
      className={`website-section-slot${selected ? " is-selected" : ""}${section.hidden ? " is-hidden-section" : ""}${isDragging ? " is-dragging" : ""}${isOver ? " is-drop-target" : ""}`}
      onClick={onSelect}
      ref={(node) => {
        setDragRef(node);
        setDropRef(node);
      }}
      style={dragStyle}
    >
      <div
        aria-label={`${label} controls`}
        className="website-section-toolbar"
        onClick={(event) => {
          event.stopPropagation();
        }}
        role="toolbar"
      >
        <button
          aria-label={`Drag to reorder ${label}`}
          className="website-section-toolbar__drag"
          disabled={disabled}
          title="Drag to reorder"
          type="button"
          {...listeners}
          {...attributes}
        >
          <GripVertical aria-hidden="true" size={14} />
        </button>
        <span className="website-section-toolbar__name">{label}</span>
        {section.hidden ? <span className="website-section-toolbar__pill">Hidden</span> : null}
        <SectionEditButton
          disabled={disabled}
          label={label}
          onEdit={onEdit}
          sectionType={section.type}
        />
        <button
          aria-label={`Move ${label} up`}
          className="website-section-toolbar__btn"
          disabled={disabled || index === 0}
          onClick={onMoveUp}
          title="Move up"
          type="button"
        >
          <ArrowUp aria-hidden="true" size={14} />
        </button>
        <button
          aria-label={`Move ${label} down`}
          className="website-section-toolbar__btn"
          disabled={disabled || index === total - 1}
          onClick={onMoveDown}
          title="Move down"
          type="button"
        >
          <ArrowDown aria-hidden="true" size={14} />
        </button>
        <button
          aria-label={`Duplicate ${label}`}
          className="website-section-toolbar__btn"
          disabled={addDisabled}
          onClick={onDuplicate}
          title={maxReachedTitle ?? "Duplicate section"}
          type="button"
        >
          <Copy aria-hidden="true" size={14} />
        </button>
        <button
          aria-label={section.hidden ? `Show ${label}` : `Hide ${label}`}
          className="website-section-toolbar__btn"
          disabled={disabled}
          onClick={onToggleHidden}
          title={section.hidden ? "Show section" : "Hide section"}
          type="button"
        >
          {section.hidden ? (
            <Eye aria-hidden="true" size={14} />
          ) : (
            <EyeOff aria-hidden="true" size={14} />
          )}
        </button>
        <button
          aria-label={`Delete ${label}`}
          className="website-section-toolbar__btn website-section-toolbar__btn--danger"
          disabled={disabled}
          onClick={onDelete}
          title="Delete section"
          type="button"
        >
          <Trash2 aria-hidden="true" size={14} />
        </button>
      </div>

      <div className="website-section-slot__body">{children}</div>

      <div className="website-add-section-divider">
        <button
          className="website-add-section-btn"
          disabled={addDisabled}
          onClick={(event) => {
            event.stopPropagation();
            onAddAfter();
          }}
          title={maxReachedTitle}
          type="button"
        >
          <Plus aria-hidden="true" size={14} />
          <span>Add section</span>
        </button>
      </div>
    </div>
  );
}

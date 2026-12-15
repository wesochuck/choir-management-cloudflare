import { Dialog, DialogClose } from "@choir/ui";
import { sectionCatalog, type SectionCatalogId } from "./sectionCatalog";

export function SectionGalleryDialog({
  open,
  onSelect,
  onClose,
}: {
  readonly open: boolean;
  readonly onSelect: (kind: SectionCatalogId) => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      footer={
        <DialogClose asChild>
          <button className="button button--secondary" type="button">
            Cancel
          </button>
        </DialogClose>
      }
      onClose={onClose}
      open={open}
      title="Add a section"
    >
      <div className="website-section-gallery">
        {sectionCatalog.map((entry) => {
          const entryId = entry.id ?? entry.type;
          return (
            <button
              className="website-section-gallery__card"
              key={entryId}
              onClick={() => {
                onSelect(entryId);
                onClose();
              }}
              type="button"
            >
              <div className="website-section-gallery__thumb">{entry.thumbnail}</div>
              <strong>{entry.label}</strong>
              <span>{entry.description}</span>
            </button>
          );
        })}
      </div>
    </Dialog>
  );
}

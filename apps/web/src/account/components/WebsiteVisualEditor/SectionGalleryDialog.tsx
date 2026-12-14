import type { WebsiteSectionType } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { sectionCatalog } from "./sectionCatalog";

export function SectionGalleryDialog({
  open,
  onSelect,
  onClose,
}: {
  readonly open: boolean;
  readonly onSelect: (type: WebsiteSectionType) => void;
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
        {sectionCatalog.map((entry) => (
          <button
            className="website-section-gallery__card"
            key={entry.type}
            onClick={() => {
              onSelect(entry.type);
              onClose();
            }}
            type="button"
          >
            <div className="website-section-gallery__thumb">{entry.thumbnail}</div>
            <strong>{entry.label}</strong>
            <span>{entry.description}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

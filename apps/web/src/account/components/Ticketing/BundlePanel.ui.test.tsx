import { fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { BundlePanel } from "./BundlePanel";

function BundlePanelHarness() {
  const [bundleGraphicFile, setBundleGraphicFile] = useState<File | null>(null);
  const [bundleGraphicFileId, setBundleGraphicFileId] = useState<string | null>(null);

  return (
    <BundlePanel
      bundleCapacity=""
      bundleDialogOpen
      bundleEventIds={[]}
      bundleGraphicFile={bundleGraphicFile}
      bundleGraphicFileId={bundleGraphicFileId}
      bundleIsActive
      bundlePrice="25.00"
      bundleSaleEnd=""
      bundleTitle="Season Pass"
      bundles={[]}
      busy={false}
      closeBundleDialog={vi.fn()}
      editBundle={vi.fn()}
      editingBundleId={null}
      openNewBundle={vi.fn()}
      removeBundle={vi.fn()}
      saveBundle={vi.fn()}
      setBundleCapacity={vi.fn()}
      setBundleEventIds={vi.fn()}
      setBundleGraphicFile={setBundleGraphicFile}
      setBundleGraphicFileId={setBundleGraphicFileId}
      setBundleIsActive={vi.fn()}
      setBundlePrice={vi.fn()}
      setBundleSaleEnd={vi.fn()}
      setBundleTitle={vi.fn()}
      ticketEvents={[]}
    />
  );
}

describe("BundlePanel graphic validation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("validates a replacement graphic before revoking the active preview URL", () => {
    const createSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:valid-bundle-preview");
    const revokeSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);

    render(<BundlePanelHarness />);

    const input = document.getElementById("bundle-graphic");
    if (!(input instanceof HTMLInputElement)) {
      throw new Error("Missing bundle graphic input");
    }

    const validFile = new File(["png-bytes"], "poster.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [validFile] } });

    expect(createSpy).toHaveBeenCalledWith(validFile);
    expect(screen.getByAltText("Bundle graphic preview")).toHaveAttribute(
      "src",
      "blob:valid-bundle-preview",
    );
    expect(screen.getByText("poster.png")).toBeInTheDocument();

    // Selecting an invalid replacement file must show the error without revoking the active preview
    const invalidFile = new File(["pdf-bytes"], "flyer.pdf", { type: "application/pdf" });
    fireEvent.change(input, { target: { files: [invalidFile] } });

    expect(screen.getByRole("alert")).toHaveTextContent("Choose a PNG, JPG, or WebP image.");
    expect(revokeSpy).not.toHaveBeenCalled();
    expect(screen.getByAltText("Bundle graphic preview")).toHaveAttribute(
      "src",
      "blob:valid-bundle-preview",
    );
    expect(screen.getByText("poster.png")).toBeInTheDocument();
  });
});

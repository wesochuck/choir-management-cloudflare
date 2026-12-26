import { describe, expect, it } from "vitest";

import { readBoundedArtworkUpload } from "./donationArtworkUpload";

describe("readBoundedArtworkUpload (R3 #10)", () => {
  it("enforces maxBytes while pulling streaming bodies over the peek threshold", async () => {
    const pngSignature = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const chunk1 = new Uint8Array(70_000);
    chunk1.set(pngSignature, 0);
    const chunk2 = new Uint8Array(50_000);

    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent === 0) {
          sent = 1;
          controller.enqueue(chunk1);
        } else if (sent === 1) {
          sent = 2;
          controller.enqueue(chunk2);
        } else {
          controller.close();
        }
      },
    });

    const request = new Request("https://alpha.localhost/api/public/donations/sponsor-artwork", {
      body: stream,
      duplex: "half",
      headers: {
        "content-length": String(70_000),
        "content-type": "image/png",
      },
      method: "POST",
    } as RequestInit);

    const result = await readBoundedArtworkUpload(request, "image/png", 100_000);
    expect(result.ok).toBe(true);
    if (!result.ok || !(result.body instanceof ReadableStream)) {
      throw new Error("Expected streaming artwork body.");
    }

    const reader = result.body.getReader();
    await expect(
      (async () => {
        for (;;) {
          const next = await reader.read();
          if (next.done) break;
        }
      })(),
    ).rejects.toThrow("artwork_body_too_large");
  });
});

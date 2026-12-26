import { timestampedExportFilename } from "@choir/domain";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { resolveShareBaseOrigin, useOrganizationPublicOrigin } from "./publicOriginContext";

interface QRCodeShareCardProps {
  readonly asFieldset?: boolean;
  readonly description: string;
  readonly headingInside?: boolean;
  readonly origin?: string | null;
  readonly path: string;
  readonly title: string;
}

function safeFileName(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "") || "public_link"
  );
}

function ShareCardContainer({
  asFieldset,
  children,
  headingInside,
  title,
}: {
  readonly asFieldset: boolean;
  readonly children: ReactNode;
  readonly headingInside: boolean;
  readonly title: string;
}) {
  if (!asFieldset) {
    return <article className="public-link-share">{children}</article>;
  }
  return (
    <fieldset
      className={
        headingInside
          ? "public-link-share public-link-share--inside"
          : "public-link-share public-link-share--fieldset"
      }
    >
      <legend className={headingInside ? "sr-only" : undefined}>{title}</legend>
      {children}
    </fieldset>
  );
}

import { generateQRCodeDataUrl } from "../shared/qrCode";

export function QRCodeShareCard({
  asFieldset = false,
  description,
  headingInside = false,
  origin,
  path,
  title,
}: QRCodeShareCardProps) {
  const configuredPublicOrigin = useOrganizationPublicOrigin();
  const [qrCode, setQrCode] = useState<
    | { readonly dataUrl: string; readonly path: string }
    | { readonly error: true; readonly path: string }
    | null
  >(null);
  const [copied, setCopied] = useState(false);
  const absoluteUrl = useMemo(() => {
    const baseOrigin = resolveShareBaseOrigin(origin, configuredPublicOrigin);
    return new URL(path, baseOrigin).toString();
  }, [configuredPublicOrigin, origin, path]);

  useEffect(() => {
    let active = true;
    generateQRCodeDataUrl({
      errorCorrectionLevel: "H",
      margin: 2,
      payload: absoluteUrl,
      width: 512,
    })
      .then((dataUrl) => {
        if (active) setQrCode({ dataUrl, path: absoluteUrl });
      })
      .catch(() => {
        if (active) setQrCode({ error: true, path: absoluteUrl });
      });
    return () => {
      active = false;
    };
  }, [absoluteUrl]);

  const qrCodeUrl = qrCode?.path === absoluteUrl && "dataUrl" in qrCode ? qrCode.dataUrl : null;
  const generationError = qrCode?.path === absoluteUrl && "error" in qrCode;

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(absoluteUrl);
      setCopied(true);
      window.setTimeout(() => {
        setCopied(false);
      }, 2_000);
    } catch {
      setCopied(false);
    }
  }

  function downloadQrCode() {
    if (!qrCodeUrl) return;
    const link = document.createElement("a");
    link.href = qrCodeUrl;
    link.download = timestampedExportFilename(`${safeFileName(title)}_qr_code.png`, new Date());
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const showInnerHeading = !asFieldset || headingInside;

  return (
    <ShareCardContainer asFieldset={asFieldset} headingInside={headingInside} title={title}>
      <div className="public-link-share__details">
        {showInnerHeading ? <h3>{title}</h3> : null}
        <p>{description}</p>

        <div className="public-link-share__url-row">
          <a href={absoluteUrl} rel="noreferrer" target="_blank">
            {absoluteUrl}
          </a>
          <button
            className="button button--secondary"
            onClick={() => void copyLink()}
            type="button"
          >
            {copied ? "✓ Copied!" : "Copy link"}
          </button>
        </div>
        <button
          className="button button--secondary"
          disabled={!qrCodeUrl}
          onClick={downloadQrCode}
          type="button"
        >
          Download QR code
        </button>
      </div>
      <div className="public-link-share__qr">
        {generationError ? (
          <p className="notice notice--error">QR code could not be generated.</p>
        ) : qrCodeUrl ? (
          <img alt={`QR code for ${title}`} src={qrCodeUrl} />
        ) : (
          <p className="field-help">Generating QR code…</p>
        )}
      </div>
    </ShareCardContainer>
  );
}

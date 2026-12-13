export interface EmailDocumentOptions {
  readonly bodyHtml: string;
  readonly footerHtml?: string | undefined;
  readonly heading: string;
  readonly organizationInitials?: string | null | undefined;
  readonly organizationLogoUrl?: string | null | undefined;
  readonly organizationName?: string | null | undefined;
  readonly preheader: string;
}

export function escapeEmailHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function safeEmailUrl(value: string): string | null {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? escapeEmailHtml(value)
      : null;
  } catch {
    return null;
  }
}

export function renderEmailAction(label: string, url: string, aside?: string): string {
  const safeUrl = safeEmailUrl(url);
  const trimmedAside = aside?.trim();
  if (!safeUrl) {
    return `<p>${escapeEmailHtml(label)}${trimmedAside ? ` ${escapeEmailHtml(trimmedAside)}` : ""}</p>`;
  }
  const asideCell = trimmedAside
    ? `\n    <td style="color:#687078;font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:20px;padding-left:14px;vertical-align:middle;">${escapeEmailHtml(trimmedAside)}</td>`
    : "";
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:separate;margin:14px 0;max-width:100%;width:auto;">
  <tr>
    <td bgcolor="#1b4d3e" style="background-color:#1b4d3e;border:1px solid #1b4d3e;border-radius:8px;padding:11px 20px;text-align:center;vertical-align:middle;">
      <a href="${safeUrl}" style="color:#ffffff;display:inline-block;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;line-height:20px;text-decoration:none;">${escapeEmailHtml(label)}</a>
    </td>${asideCell}
  </tr>
</table>`;
}

export function renderEmailHighlight(contentHtml: string): string {
  return `<table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;margin:16px 0;width:100%;">
  <tr>
    <td bgcolor="#edf5f1" style="background-color:#edf5f1;border-left:4px solid #1b4d3e;padding:14px 18px;">${contentHtml}</td>
  </tr>
</table>`;
}

export function renderEmailDocument({
  bodyHtml,
  footerHtml,
  heading,
  organizationInitials,
  organizationLogoUrl,
  organizationName,
  preheader,
}: EmailDocumentOptions): string {
  const safeHeading = escapeEmailHtml(heading);
  const safePreheader = escapeEmailHtml(preheader);
  const trimmedName = organizationName?.trim();
  const orgName = trimmedName && trimmedName.length > 0 ? trimmedName : "Choir Management";
  const trimmedInitials = organizationInitials?.trim();
  const computedInitials = orgName
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();
  const orgInitials =
    trimmedInitials && trimmedInitials.length > 0
      ? trimmedInitials
      : computedInitials.length > 0
        ? computedInitials
        : "CM";
  const safeLogoUrl = organizationLogoUrl ? safeEmailUrl(organizationLogoUrl) : null;
  const renderedFooter =
    footerHtml ??
    `<p style="margin:0;color:#687078;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:18px;">This automated message was sent by ${escapeEmailHtml(orgName)}.</p>`;
  return `<!doctype html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="x-apple-disable-message-reformatting">
    <meta http-equiv="x-ua-compatible" content="ie=edge">
    <title>${safeHeading}</title>
    <!--[if mso]><noscript><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml></noscript><![endif]-->
    <style>
      table, td { border-collapse: collapse; }
      a { color: #1b4d3e; }
      @media only screen and (max-width: 620px) {
        .email-shell { width: 100% !important; }
        .email-pad { padding-left: 20px !important; padding-right: 20px !important; }
        .email-heading { font-size: 22px !important; line-height: 28px !important; }
      }
    </style>
    <style>
      @media print {
        body, .email-outer { background-color: #ffffff !important; padding: 0 !important; }
        .email-shell { border: 0 !important; border-radius: 0 !important; max-width: none !important; width: 100% !important; }
        .email-pad { padding-left: 0 !important; padding-right: 0 !important; }
      }
    </style>
  </head>
  <body style="background-color:#f4f3f8;margin:0;padding:0;width:100%;word-spacing:normal;">
    <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">${safePreheader}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
    <div class="email-outer" style="background-color:#f4f3f8;padding:16px 12px;">
      <!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="#f4f3f8" style="background-color:#f4f3f8;border-collapse:collapse;width:100%;"><tr><td align="center" style="padding:16px 12px;"><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="600" bgcolor="#ffffff" style="background-color:#ffffff;border:1px solid #dedde5;border-collapse:collapse;width:600px;"><tr><td><![endif]-->
      <div class="email-shell" style="background-color:#ffffff;border:1px solid #dedde5;border-radius:12px;box-sizing:border-box;margin:0 auto;max-width:600px;width:100%;">
        <div class="email-pad" style="border-bottom:1px solid #e8e7ed;padding:16px 32px;">
          <!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr><td style="border-bottom:1px solid #e8e7ed;padding:16px 32px;"><![endif]-->
          <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="border-collapse:collapse;">
            <tr>
              ${
                safeLogoUrl
                  ? `<td style="vertical-align:middle;"><img src="${safeLogoUrl}" alt="${escapeEmailHtml(orgName)}" height="32" style="border:0;display:block;max-height:32px;max-width:120px;width:auto;" /></td>`
                  : `<td bgcolor="#1b4d3e" style="background-color:#1b4d3e;border-radius:6px;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:13px;font-weight:700;line-height:32px;text-align:center;width:32px;">${escapeEmailHtml(orgInitials)}</td>`
              }
              <td style="color:#1b4d3e;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:700;line-height:22px;padding-left:12px;">${escapeEmailHtml(orgName)}</td>
            </tr>
          </table>
          <!--[if mso]></td></tr></table><![endif]-->
        </div>
        <div class="email-pad" style="padding:22px 32px 12px;">
          <!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%"><tr><td style="padding:22px 32px 12px;"><![endif]-->
          <h1 class="email-heading" style="color:#17181d;font-family:Arial,Helvetica,sans-serif;font-size:25px;font-weight:700;letter-spacing:-0.3px;line-height:31px;margin:0 0 16px;">${safeHeading}</h1>
          ${bodyHtml}
          <!--[if mso]></td></tr></table><![endif]-->
        </div>
        <div class="email-pad" style="background-color:#f8f8fa;border-radius:0 0 11px 11px;border-top:1px solid #e8e7ed;padding:14px 32px;">
          <!--[if mso]><table role="presentation" border="0" cellpadding="0" cellspacing="0" width="100%" bgcolor="#f8f8fa"><tr><td bgcolor="#f8f8fa" style="background-color:#f8f8fa;border-top:1px solid #e8e7ed;padding:14px 32px;"><![endif]-->
          ${renderedFooter}
          <!--[if mso]></td></tr></table><![endif]-->
        </div>
      </div>
      <!--[if mso]></td></tr></table></td></tr></table><![endif]-->
    </div>
  </body>
</html>`;
}

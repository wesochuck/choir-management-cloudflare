export function buildMusicPublisherSearchUrl(
  template: string,
  catalogId: string,
  title = "",
): string | null {
  const trimmedTemplate = template.trim();
  const trimmedCatalogId = catalogId.trim();
  const trimmedTitle = title.trim();
  const hasCatalogId = trimmedTemplate.includes("{catalogId}");
  const hasTitle = trimmedTemplate.includes("{title}");
  if (!trimmedTemplate || (!hasCatalogId && !hasTitle)) {
    return null;
  }
  if ((hasCatalogId && !trimmedCatalogId) || (hasTitle && !trimmedTitle)) {
    return null;
  }
  const candidate = trimmedTemplate
    .replaceAll("{catalogId}", encodeURIComponent(trimmedCatalogId))
    .replaceAll("{title}", encodeURIComponent(trimmedTitle));
  try {
    const url = new URL(candidate);
    return url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

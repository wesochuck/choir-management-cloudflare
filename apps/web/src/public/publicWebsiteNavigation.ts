export const BUILT_IN_NAV_KEYS = ["performances", "tickets", "donations", "auditions"] as const;
export type BuiltInNavKey = (typeof BUILT_IN_NAV_KEYS)[number];

export function pageNavKey(pageId: string): string {
  return `page:${pageId}`;
}

export function externalNavKey(linkId: string): string {
  return `ext:${linkId}`;
}

export function sortNavigationByOrder<T extends { readonly navKey: string }>(
  items: readonly T[],
  navigationOrder: readonly string[] | undefined,
): T[] {
  if (!navigationOrder || navigationOrder.length === 0) {
    return [...items];
  }
  const rank = new Map<string, number>();
  navigationOrder.forEach((key, index) => {
    if (!rank.has(key)) {
      rank.set(key, index);
    }
  });
  const fallbackRank = navigationOrder.length;
  return items
    .map((item, originalIndex) => ({
      item,
      order: rank.get(item.navKey) ?? fallbackRank,
      originalIndex,
    }))
    .sort((left, right) => {
      if (left.order !== right.order) return left.order - right.order;
      return left.originalIndex - right.originalIndex;
    })
    .map(({ item }) => item);
}

export function safeExternalWebsiteInfo(
  rawUrl: string | undefined,
): { readonly href: string; readonly hostname: string } | null {
  const trimmed = rawUrl?.trim() ?? "";
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return null;
    }
    return {
      href: parsed.toString(),
      hostname: parsed.hostname.replace(/^www\./i, ""),
    };
  } catch {
    return null;
  }
}

import { describe, expect, it } from "vitest";
import { isKnownAuthenticatedRoute } from "../../auth/postSignIn";
import { organizationFeatures } from "../organizationFeatures/registry";
import { allHelpArticles, glossaryTermById, glossaryTerms, helpArticleBySlug } from "./content";
import { matchContextualHelpArticles, searchHelpArticles } from "./contextMatcher";
import { helpArticleIndex } from "./indexMeta";
import { resolveHelpLink } from "./linkResolver";
import { interpolateHelpText } from "./terminology";
import type { HelpActionItem, HelpViewerContext } from "./types";

const featureIds = new Set(organizationFeatures.map((feature) => feature.id));

const adminViewer: HelpViewerContext = {
  audiences: new Set(["account", "member", "admin", "owner"]),
  isPlatformReadOnly: false,
  modules: [],
  performerLabel: "Singer",
  rosterStructure: "sections_with_parts",
};

const memberViewer: HelpViewerContext = {
  audiences: new Set(["account", "member"]),
  isPlatformReadOnly: false,
  modules: [],
  performerLabel: "Musician",
  rosterStructure: "sections_only",
};

function collectActionItems(): readonly HelpActionItem[] {
  const items: HelpActionItem[] = [];
  for (const article of allHelpArticles) {
    items.push(...article.quickLinks);
    for (const section of article.sections) {
      if (section.actionLinks) items.push(...section.actionLinks);
      for (const step of section.steps ?? []) {
        if (step.action) items.push(step.action);
      }
    }
  }
  for (const term of glossaryTerms) {
    if (term.relatedLinks) items.push(...term.relatedLinks);
  }
  return items;
}

describe("Help System integrity", () => {
  it("keeps indexMeta and full article content in 1:1 sync", () => {
    expect(allHelpArticles.length).toBe(helpArticleIndex.length);
    for (const meta of helpArticleIndex) {
      expect(helpArticleBySlug.has(meta.slug)).toBe(true);
    }
  });

  it("validates every interactive link target against registered features, routes, articles, and glossary terms", () => {
    for (const item of collectActionItems()) {
      const { target } = item;
      if (target.kind === "feature") {
        expect(featureIds.has(target.featureId), `Unknown featureId: ${target.featureId}`).toBe(
          true,
        );
      } else if (target.kind === "route") {
        const pathname = target.href.split(/[?#]/)[0] ?? target.href;
        expect(
          isKnownAuthenticatedRoute(pathname),
          `Unknown authenticated route in help link: ${target.href}`,
        ).toBe(true);
      } else if (target.kind === "article") {
        expect(helpArticleBySlug.has(target.slug), `Unknown article slug: ${target.slug}`).toBe(
          true,
        );
      } else {
        expect(
          glossaryTermById.has(target.termId),
          `Unknown glossary termId: ${target.termId}`,
        ).toBe(true);
      }
    }
  });

  it("validates every relatedSlugs and glossaryTermIds reference", () => {
    for (const article of allHelpArticles) {
      for (const slug of article.relatedSlugs ?? []) {
        expect(helpArticleBySlug.has(slug), `Broken relatedSlug ${slug} in ${article.slug}`).toBe(
          true,
        );
      }
      for (const termId of article.glossaryTermIds ?? []) {
        expect(
          glossaryTermById.has(termId),
          `Broken glossaryTermId ${termId} in ${article.slug}`,
        ).toBe(true);
      }
    }
    for (const term of glossaryTerms) {
      for (const slug of term.relatedArticleSlugs ?? []) {
        expect(
          helpArticleBySlug.has(slug),
          `Broken relatedArticleSlug ${slug} in glossary ${term.id}`,
        ).toBe(true);
      }
    }
  });

  it("avoids forbidden CONTEXT.md terms in user-facing copy", () => {
    const forbidden = [/\btenant\b/i, /\bvoice part\b/i, /\bsuper admin\b/i, /\bidle\b/i];
    const allCopy: string[] = [];
    for (const article of allHelpArticles) {
      allCopy.push(article.title, article.summary);
      for (const section of article.sections) {
        allCopy.push(section.heading, ...section.body);
        if (section.callout) allCopy.push(section.callout.body);
      }
    }
    for (const term of glossaryTerms) {
      allCopy.push(term.term, term.definition);
    }
    for (const text of allCopy) {
      for (const pattern of forbidden) {
        expect(pattern.test(text), `Forbidden term matched ${String(pattern)} in: ${text}`).toBe(
          false,
        );
      }
    }
  });
});

describe("Help linkResolver, contextMatcher & terminology", () => {
  it("interpolates performer and part labels based on Organization settings", () => {
    expect(
      interpolateHelpText("Manage {performers} and {Part} assignments for each {performer}.", {
        performerLabel: "Musician",
        rosterStructure: "sections_only",
      }),
    ).toBe("Manage musicians and Section assignments for each musician.");
  });

  it("resolves disabled modules and restricted roles gracefully", () => {
    const disabledViewer: HelpViewerContext = {
      ...adminViewer,
      modules: [{ enabled: false, id: "ticketing", label: "Ticketing" }],
    };
    const disabledResult = resolveHelpLink(
      "Ticketing",
      { kind: "feature", featureId: "ticketing" },
      disabledViewer,
    );
    expect(disabledResult).toMatchObject({
      canEnableModules: true,
      moduleId: "ticketing",
      status: "module-disabled",
    });

    const restrictedResult = resolveHelpLink(
      "Roster",
      { kind: "feature", featureId: "roster" },
      memberViewer,
    );
    expect(restrictedResult).toMatchObject({
      requiredRoleLabel: "Organization Administrator",
      status: "restricted",
    });
  });

  it("matches contextual guides by exact query and route prefix", () => {
    const folderMatches = matchContextualHelpArticles(
      helpArticleIndex,
      { pathname: "/admin/reports", search: "?tab=music-folders" },
      adminViewer,
    );
    expect(folderMatches[0]?.slug).toBe("music-library-setlists");

    const scheduleMatches = matchContextualHelpArticles(
      helpArticleIndex,
      { pathname: "/schedule", search: "" },
      memberViewer,
    );
    expect(scheduleMatches[0]?.slug).toBe("member-schedule-rsvps");
  });

  it("filters search results by viewer audience", () => {
    const memberResults = searchHelpArticles(helpArticleIndex, "platform", memberViewer);
    expect(memberResults.some((article) => article.slug === "platform-administration")).toBe(false);
  });

  it("matches box-office help on ticketing routes and resolves Box Office action links", () => {
    const boxOfficeViewer: HelpViewerContext = {
      audiences: new Set(["account", "box-office"]),
      isPlatformReadOnly: false,
      modules: [{ enabled: true, id: "ticketing", label: "Ticketing" }],
      performerLabel: "Singer",
      rosterStructure: "sections_with_parts",
    };
    const willCallMatches = matchContextualHelpArticles(
      helpArticleIndex,
      { pathname: "/admin/tickets", search: "" },
      boxOfficeViewer,
    );
    expect(willCallMatches[0]?.slug).toBe("box-office-check-in");
    expect(searchHelpArticles(helpArticleIndex, "gift recipient", boxOfficeViewer)[0]?.slug).toBe(
      "box-office-check-in",
    );
    expect(willCallMatches.some((article) => article.slug === "ticketing-donations-dues")).toBe(
      false,
    );

    const scannerMatches = matchContextualHelpArticles(
      helpArticleIndex,
      { pathname: "/admin/tickets/scan", search: "" },
      boxOfficeViewer,
    );
    expect(searchHelpArticles(helpArticleIndex, "ticket number", boxOfficeViewer)[0]?.slug).toBe(
      "box-office-check-in",
    );
    expect(searchHelpArticles(helpArticleIndex, "door access qr", boxOfficeViewer)[0]?.slug).toBe(
      "box-office-check-in",
    );
    expect(scannerMatches[0]?.slug).toBe("box-office-check-in");

    expect(
      resolveHelpLink("Ticketing", { kind: "feature", featureId: "ticketing" }, boxOfficeViewer),
    ).toMatchObject({ href: "/admin/tickets", status: "available" });
    expect(
      resolveHelpLink(
        "Open Ticket Scanner",
        {
          audience: ["admin", "owner", "box-office"],
          href: "/admin/tickets/scan",
          kind: "route",
          requiredModule: "ticketing",
        },
        boxOfficeViewer,
      ),
    ).toMatchObject({ href: "/admin/tickets/scan", status: "available" });
  });
});

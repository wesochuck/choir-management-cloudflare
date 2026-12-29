import type { GlossaryTerm, HelpArticle } from "../types";
import { adminOperationsArticles } from "./adminOperations";
import { bookkeepingArticles } from "./bookkeeping";
import { gettingStartedAndMemberArticles } from "./gettingStartedAndMember";
import { glossaryTerms } from "./glossary";
import { musicFinanceSettingsArticles } from "./musicFinanceSettings";

export const allHelpArticles: readonly HelpArticle[] = [
  ...gettingStartedAndMemberArticles,
  ...adminOperationsArticles,
  ...musicFinanceSettingsArticles,
  ...bookkeepingArticles,
];

export const helpArticleBySlug: ReadonlyMap<string, HelpArticle> = new Map(
  allHelpArticles.map((article) => [article.slug, article]),
);

export const glossaryTermById: ReadonlyMap<string, GlossaryTerm> = new Map(
  glossaryTerms.map((term) => [term.id, term]),
);

export const glossaryTermByName: ReadonlyMap<string, GlossaryTerm> = new Map(
  glossaryTerms.map((term) => [term.term.toLowerCase(), term]),
);

export { glossaryTerms };

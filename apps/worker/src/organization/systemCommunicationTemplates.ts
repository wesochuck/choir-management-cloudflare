import {
  getSystemCommunicationTemplateByKey,
  getSystemCommunicationTemplateDefault,
  type SystemCommunicationTemplateChannel,
  type SystemCommunicationTemplateDefault,
  type SystemCommunicationTemplateKey,
} from "@choir/domain";

export interface SystemTemplateSqlStorage {
  readonly sql: {
    exec<T extends Record<string, SqlStorageValue> = Record<string, SqlStorageValue>>(
      query: string,
      ...bindings: readonly unknown[]
    ): { readonly toArray: () => T[] };
  };
}

export interface ReadSystemCommunicationTemplateOptions {
  readonly channel?: SystemCommunicationTemplateChannel;
  readonly requireSystem?: boolean;
}

type StoredTemplateRow = Record<string, SqlStorageValue> & {
  readonly channel: SystemCommunicationTemplateChannel;
  readonly contentMarkdown: string;
  readonly id: string;
  readonly subject: string;
  readonly title: string;
};

function queryStoredSystemTemplate(
  storage: SystemTemplateSqlStorage,
  fallback: SystemCommunicationTemplateDefault,
  options?: ReadSystemCommunicationTemplateOptions,
): SystemCommunicationTemplateDefault {
  const requireSystem = options?.requireSystem ?? true;
  const conditions = ["id = ?"];
  const bindings: unknown[] = [fallback.id];
  if (requireSystem) {
    conditions.push("is_system = 1");
  }
  if (options?.channel) {
    conditions.push("channel = ?");
    bindings.push(options.channel);
  }
  const row = storage.sql
    .exec<StoredTemplateRow>(
      `SELECT id, title, channel, subject, content_markdown AS contentMarkdown
       FROM communication_templates
       WHERE ${conditions.join(" AND ")}
       LIMIT 1`,
      ...bindings,
    )
    .toArray()
    .at(0);
  if (!row) return fallback;
  return {
    channel: row.channel,
    contentMarkdown: row.contentMarkdown,
    id: row.id,
    key: fallback.key,
    subject: row.subject,
    title: row.title,
  };
}

export function readSystemCommunicationTemplate(
  storage: SystemTemplateSqlStorage,
  key: SystemCommunicationTemplateKey,
  options?: ReadSystemCommunicationTemplateOptions,
): SystemCommunicationTemplateDefault {
  return queryStoredSystemTemplate(storage, getSystemCommunicationTemplateByKey(key), options);
}

export function readSystemCommunicationTemplateById(
  storage: SystemTemplateSqlStorage,
  templateId: string,
  options?: ReadSystemCommunicationTemplateOptions,
): SystemCommunicationTemplateDefault | null {
  const fallback = getSystemCommunicationTemplateDefault(templateId);
  if (!fallback) return null;
  return queryStoredSystemTemplate(storage, fallback, options);
}

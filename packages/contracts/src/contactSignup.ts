import { z } from "zod";

import { requestIdSchema } from "./primitives";

/** Canonical public signup token length / format (base64url, 192+ bits of entropy). */
export const contactSignupTokenSchema = z
  .string()
  .trim()
  .min(16)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/, "A valid signup token is required.");

export const contactSignupSettingsSchema = z.object({
  enabled: z.boolean(),
  updatedAt: z.iso.datetime().nullable(),
});

export const contactSignupSettingsResponseSchema = contactSignupSettingsSchema.extend({
  requestId: requestIdSchema,
});

export const contactSignupSettingsUpdateRequestSchema = z.object({
  enabled: z.boolean(),
});

export const contactListSignupLinkActionSchema = z.enum(["enable", "disable", "rotate"]);

export const contactListSignupLinkSchema = z.object({
  enabled: z.boolean(),
  listId: z.uuid(),
  token: contactSignupTokenSchema.nullable(),
  updatedAt: z.iso.datetime().nullable(),
});

export const contactListSignupLinkResponseSchema = contactListSignupLinkSchema.extend({
  requestId: requestIdSchema,
});

export const contactListSignupLinkUpdateRequestSchema = z.object({
  action: contactListSignupLinkActionSchema,
});

export const publicContactSignupInfoSchema = z.object({
  enabled: z.literal(true),
  kind: z.enum(["organization", "list"]),
  listDescription: z.string().max(2_000).nullable(),
  listName: z.string().max(200).nullable(),
  organizationName: z.string().max(200),
});

export const publicContactSignupInfoResponseSchema = publicContactSignupInfoSchema.extend({
  requestId: requestIdSchema,
});

export const publicContactSignupSubmitRequestSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "An email address is required.")
    .max(320)
    .refine((value) => z.email().safeParse(value).success, "A valid email address is required."),
  firstName: z.string().trim().max(200).optional(),
  lastName: z.string().trim().max(200).optional(),
  token: contactSignupTokenSchema.optional(),
  turnstileToken: z.string().trim().max(4_096).optional(),
});

export const publicContactSignupSubmitResponseSchema = z.object({
  message: z.string().max(500),
  ok: z.literal(true),
  requestId: requestIdSchema,
});

export type ContactListSignupLink = z.infer<typeof contactListSignupLinkSchema>;
export type ContactListSignupLinkAction = z.infer<typeof contactListSignupLinkActionSchema>;
export type ContactListSignupLinkResponse = z.infer<typeof contactListSignupLinkResponseSchema>;
export type ContactListSignupLinkUpdateRequest = z.infer<
  typeof contactListSignupLinkUpdateRequestSchema
>;
export type ContactSignupSettings = z.infer<typeof contactSignupSettingsSchema>;
export type ContactSignupSettingsResponse = z.infer<typeof contactSignupSettingsResponseSchema>;
export type ContactSignupSettingsUpdateRequest = z.infer<
  typeof contactSignupSettingsUpdateRequestSchema
>;
export type PublicContactSignupInfo = z.infer<typeof publicContactSignupInfoSchema>;
export type PublicContactSignupInfoResponse = z.infer<typeof publicContactSignupInfoResponseSchema>;
export type PublicContactSignupSubmitRequest = z.infer<
  typeof publicContactSignupSubmitRequestSchema
>;
export type PublicContactSignupSubmitResponse = z.infer<
  typeof publicContactSignupSubmitResponseSchema
>;

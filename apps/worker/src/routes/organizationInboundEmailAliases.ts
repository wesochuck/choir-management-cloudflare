import {
  inboundEmailAliasCreateRequestSchema,
  inboundEmailAliasDeleteResponseSchema,
  inboundEmailAliasResponseSchema,
  inboundEmailAliasUpdateRequestSchema,
  inboundEmailAliasesResponseSchema,
  inboundEmailEventsResponseSchema,
} from "@choir/contracts";
import { buildInboundRoutingTag } from "@choir/domain";
import type { Hono } from "hono";
import { z } from "zod";

import {
  deleteInboundAliasRoute,
  upsertInboundAliasRoute,
} from "../organization/inboundEmailRouteRegistry";
import { organizationStoreStub } from "../organization/rpc/client";
import type { WorkerHonoEnvironment } from "./helpers";
import { authorizeCalendarRoute, communicationProblem } from "./helpers";

const aliasIdSchema = z.uuid();
const eventIdQuerySchema = z.uuid();

function inboundBaseAddressFromEnv(value: string | undefined): string | null {
  const parsed = z.string().trim().pipe(z.email()).safeParse(value);
  return parsed.success ? parsed.data.toLowerCase() : null;
}

async function resolveOrganizationSlug(
  db: D1Database,
  organizationId: string,
): Promise<string | null> {
  const row = await db
    .prepare("SELECT slug FROM organizations WHERE id = ? LIMIT 1")
    .bind(organizationId)
    .first<{ readonly slug: string }>();
  const trimmed = row?.slug.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function errorMessageForCode(code: string): string {
  switch (code) {
    case "contact_list_not_found":
      return "The selected contact list was not found.";
    case "event_not_found":
      return "The selected event was not found.";
    case "event_unavailable":
      return "Archived or canceled events cannot be used for an email-in address.";
    case "inbound_alias_limit_reached":
      return "This organization has reached the maximum number of email-in addresses.";
    case "inbound_alias_not_found":
      return "Email-in address not found.";
    case "routing_tag_in_use":
      return "Could not reserve a unique email-in address. Please try again.";
    case "validation_failed":
      return "Check the email-in address fields and try again.";
    default:
      return "Unable to update email-in address right now.";
  }
}

export function registerRoutes(router: Hono<WorkerHonoEnvironment>): void {
  router.get("/api/organization/communications/inbound-aliases", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const rawEventId = context.req.query("eventId");
    let eventId: string | null = null;
    if (rawEventId !== undefined && rawEventId !== "") {
      const parsedEventId = eventIdQuerySchema.safeParse(rawEventId);
      if (!parsedEventId.success) {
        return context.json(
          {
            code: "validation_failed",
            message: "Invalid event filter.",
            requestId: context.get("requestId"),
          },
          400,
        );
      }
      eventId = parsedEventId.data;
    }

    const baseAddress = inboundBaseAddressFromEnv(context.env.INBOUND_EMAIL_BASE_ADDRESS);
    try {
      const result = await organizationStoreStub(
        context.env,
        authorization.organizationId,
      ).listInboundEmailAliases({
        baseAddress,
        eventId,
        organizationId: authorization.organizationId,
      });
      return context.json(
        inboundEmailAliasesResponseSchema.parse({
          aliases: result.aliases,
          configured: baseAddress !== null,
          inboundBaseAddress: baseAddress,
          recentEvents: result.recentEvents,
          requestId: context.get("requestId"),
        }),
      );
    } catch (error: unknown) {
      const problem = communicationProblem(
        error,
        context.get("requestId"),
        "Email-in addresses are temporarily unavailable.",
      );
      return context.json(problem.problem, problem.status);
    }
  });

  router.get("/api/organization/communications/inbound-aliases/events", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const cursor = context.req.query("cursor") ?? null;
    const rawLimit = context.req.query("limit");
    const limit = rawLimit ? Number.parseInt(rawLimit, 10) : 25;
    try {
      const result = await organizationStoreStub(
        context.env,
        authorization.organizationId,
      ).listInboundEmailEvents({
        cursor,
        limit: Number.isFinite(limit) ? limit : 25,
        organizationId: authorization.organizationId,
      });
      return context.json(
        inboundEmailEventsResponseSchema.parse({
          events: result.events,
          nextCursor: result.nextCursor,
          requestId: context.get("requestId"),
        }),
      );
    } catch (error: unknown) {
      const problem = communicationProblem(
        error,
        context.get("requestId"),
        "Email-in activity is temporarily unavailable.",
      );
      return context.json(problem.problem, problem.status);
    }
  });

  router.post("/api/organization/communications/inbound-aliases", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const body: unknown = await context.req.json().catch(() => null);
    const parsed = inboundEmailAliasCreateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid email-in address request.",
          requestId: context.get("requestId"),
        },
        400,
      );
    }

    const baseAddress = inboundBaseAddressFromEnv(context.env.INBOUND_EMAIL_BASE_ADDRESS);
    const organizationSlug = await resolveOrganizationSlug(
      context.env.CONTROL_DB,
      authorization.organizationId,
    );
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const requestId = context.get("requestId");

    // Attempt up to 3 fresh tags if a rare global tag collision occurs in D1.
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const routingTag = buildInboundRoutingTag(parsed.data.label, undefined, organizationSlug);
      const created = await stub.createInboundEmailAlias({
        actorUserId: authorization.userId,
        baseAddress,
        organizationId: authorization.organizationId,
        organizationSlug,
        request: parsed.data,
        requestId,
        routingTag,
      });
      if (!created.ok) {
        return context.json(
          {
            code: created.code,
            message: errorMessageForCode(created.code),
            requestId,
          },
          created.status,
        );
      }

      let routeSync: Awaited<ReturnType<typeof upsertInboundAliasRoute>>;
      try {
        routeSync = await upsertInboundAliasRoute(context.env.CONTROL_DB, {
          aliasId: created.alias.id,
          organizationId: authorization.organizationId,
          routingTag: created.alias.routingTag,
          status: created.alias.enabled ? "active" : "disabled",
        });
      } catch {
        await stub
          .deleteInboundEmailAlias({
            actorUserId: authorization.userId,
            aliasId: created.alias.id,
            organizationId: authorization.organizationId,
            requestId,
          })
          .catch(() => undefined);
        return context.json(
          {
            code: "service_unavailable",
            message: "Email alias routing is temporarily unavailable.",
            requestId,
          },
          503,
        );
      }
      if (routeSync.ok) {
        return context.json(
          inboundEmailAliasResponseSchema.parse({
            alias: created.alias,
            requestId,
          }),
          201,
        );
      }

      // Compensating cleanup in DO before retrying with a fresh random tag.
      await stub.deleteInboundEmailAlias({
        actorUserId: authorization.userId,
        aliasId: created.alias.id,
        organizationId: authorization.organizationId,
        requestId,
      });
    }

    return context.json(
      {
        code: "routing_tag_in_use",
        message: errorMessageForCode("routing_tag_in_use"),
        requestId,
      },
      409,
    );
  });

  router.patch("/api/organization/communications/inbound-aliases/:aliasId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsedId = aliasIdSchema.safeParse(context.req.param("aliasId"));
    if (!parsedId.success) {
      return context.json(
        {
          code: "inbound_alias_not_found",
          message: "Email-in address not found.",
          requestId: context.get("requestId"),
        },
        404,
      );
    }
    const body: unknown = await context.req.json().catch(() => null);
    const parsed = inboundEmailAliasUpdateRequestSchema.safeParse(body);
    if (!parsed.success) {
      return context.json(
        {
          code: "validation_failed",
          message: parsed.error.issues[0]?.message ?? "Invalid email-in address update.",
          requestId: context.get("requestId"),
        },
        400,
      );
    }

    const baseAddress = inboundBaseAddressFromEnv(context.env.INBOUND_EMAIL_BASE_ADDRESS);
    const requestId = context.get("requestId");
    const stub = organizationStoreStub(context.env, authorization.organizationId);
    const beforeList = await stub.listInboundEmailAliases({
      baseAddress,
      eventId: null,
      organizationId: authorization.organizationId,
    });
    const priorAlias = beforeList.aliases.find((alias) => alias.id === parsedId.data);
    const updated = await stub.updateInboundEmailAlias({
      actorUserId: authorization.userId,
      aliasId: parsedId.data,
      baseAddress,
      organizationId: authorization.organizationId,
      request: parsed.data,
      requestId,
    });
    if (!updated.ok) {
      return context.json(
        {
          code: updated.code,
          message: errorMessageForCode(updated.code),
          requestId,
        },
        updated.status,
      );
    }

    let routeSync: Awaited<ReturnType<typeof upsertInboundAliasRoute>>;
    try {
      routeSync = await upsertInboundAliasRoute(context.env.CONTROL_DB, {
        aliasId: updated.alias.id,
        organizationId: authorization.organizationId,
        routingTag: updated.alias.routingTag,
        status: updated.alias.enabled ? "active" : "disabled",
      });
    } catch {
      if (priorAlias) {
        await stub
          .updateInboundEmailAlias({
            actorUserId: authorization.userId,
            aliasId: parsedId.data,
            baseAddress,
            organizationId: authorization.organizationId,
            request: {
              contactListId: priorAlias.contactListId,
              enabled: priorAlias.enabled,
              ...(priorAlias.globalStatuses.length > 0
                ? { globalStatuses: [...priorAlias.globalStatuses] }
                : {}),
              label: priorAlias.label,
              ...(priorAlias.kind === "event_rsvp" ? { rsvpFilter: priorAlias.rsvpFilter } : {}),
              voiceParts: [...priorAlias.voiceParts],
            },
            requestId,
          })
          .catch(() => undefined);
      }
      return context.json(
        {
          code: "service_unavailable",
          message: "Email alias routing is temporarily unavailable.",
          requestId,
        },
        503,
      );
    }
    if (!routeSync.ok) {
      if (priorAlias) {
        await stub.updateInboundEmailAlias({
          actorUserId: authorization.userId,
          aliasId: parsedId.data,
          baseAddress,
          organizationId: authorization.organizationId,
          request: {
            contactListId: priorAlias.contactListId,
            enabled: priorAlias.enabled,
            ...(priorAlias.globalStatuses.length > 0
              ? { globalStatuses: [...priorAlias.globalStatuses] }
              : {}),
            label: priorAlias.label,
            ...(priorAlias.kind === "event_rsvp" ? { rsvpFilter: priorAlias.rsvpFilter } : {}),
            voiceParts: [...priorAlias.voiceParts],
          },
          requestId,
        });
      }
      return context.json(
        {
          code: routeSync.code,
          message: errorMessageForCode(routeSync.code),
          requestId,
        },
        409,
      );
    }

    return context.json(
      inboundEmailAliasResponseSchema.parse({
        alias: updated.alias,
        requestId,
      }),
    );
  });

  router.post(
    "/api/organization/communications/inbound-aliases/:aliasId/rotate",
    async (context) => {
      const authorization = await authorizeCalendarRoute(context, true);
      if (!authorization.ok) {
        return context.json(
          { ...authorization, requestId: context.get("requestId") },
          authorization.status,
        );
      }
      const parsedId = aliasIdSchema.safeParse(context.req.param("aliasId"));
      if (!parsedId.success) {
        return context.json(
          {
            code: "inbound_alias_not_found",
            message: "Email-in address not found.",
            requestId: context.get("requestId"),
          },
          404,
        );
      }
      const baseAddress = inboundBaseAddressFromEnv(context.env.INBOUND_EMAIL_BASE_ADDRESS);
      const organizationSlug = await resolveOrganizationSlug(
        context.env.CONTROL_DB,
        authorization.organizationId,
      );
      const requestId = context.get("requestId");
      const stub = organizationStoreStub(context.env, authorization.organizationId);

      const rotated = await stub.rotateInboundEmailAlias({
        actorUserId: authorization.userId,
        aliasId: parsedId.data,
        baseAddress,
        organizationId: authorization.organizationId,
        organizationSlug,
        requestId,
      });
      if (!rotated.ok) {
        return context.json(
          {
            code: rotated.code,
            message: errorMessageForCode(rotated.code),
            requestId,
          },
          rotated.status,
        );
      }

      let routeSync: Awaited<ReturnType<typeof upsertInboundAliasRoute>>;
      try {
        routeSync = await upsertInboundAliasRoute(context.env.CONTROL_DB, {
          aliasId: rotated.alias.id,
          organizationId: authorization.organizationId,
          routingTag: rotated.alias.routingTag,
          status: rotated.alias.enabled ? "active" : "disabled",
        });
      } catch {
        await stub
          .rotateInboundEmailAlias({
            actorUserId: authorization.userId,
            aliasId: parsedId.data,
            baseAddress,
            nextRoutingTag: rotated.previousRoutingTag,
            organizationId: authorization.organizationId,
            requestId,
          })
          .catch(() => undefined);
        return context.json(
          {
            code: "service_unavailable",
            message: "Email alias routing is temporarily unavailable.",
            requestId,
          },
          503,
        );
      }
      if (!routeSync.ok) {
        await stub.rotateInboundEmailAlias({
          actorUserId: authorization.userId,
          aliasId: parsedId.data,
          baseAddress,
          nextRoutingTag: rotated.previousRoutingTag,
          organizationId: authorization.organizationId,
          requestId,
        });
        return context.json(
          {
            code: routeSync.code,
            message: errorMessageForCode(routeSync.code),
            requestId,
          },
          409,
        );
      }

      return context.json(
        inboundEmailAliasResponseSchema.parse({
          alias: rotated.alias,
          requestId,
        }),
      );
    },
  );

  router.delete("/api/organization/communications/inbound-aliases/:aliasId", async (context) => {
    const authorization = await authorizeCalendarRoute(context, true);
    if (!authorization.ok) {
      return context.json(
        { ...authorization, requestId: context.get("requestId") },
        authorization.status,
      );
    }
    const parsedId = aliasIdSchema.safeParse(context.req.param("aliasId"));
    if (!parsedId.success) {
      return context.json(
        {
          code: "inbound_alias_not_found",
          message: "Email-in address not found.",
          requestId: context.get("requestId"),
        },
        404,
      );
    }
    const requestId = context.get("requestId");
    const deleted = await organizationStoreStub(
      context.env,
      authorization.organizationId,
    ).deleteInboundEmailAlias({
      actorUserId: authorization.userId,
      aliasId: parsedId.data,
      organizationId: authorization.organizationId,
      requestId,
    });
    if (!deleted.ok) {
      return context.json(
        {
          code: deleted.code,
          message: errorMessageForCode(deleted.code),
          requestId,
        },
        deleted.status,
      );
    }

    await deleteInboundAliasRoute(
      context.env.CONTROL_DB,
      authorization.organizationId,
      parsedId.data,
    );

    return context.json(
      inboundEmailAliasDeleteResponseSchema.parse({
        id: parsedId.data,
        requestId,
        status: "deleted",
      }),
    );
  });
}

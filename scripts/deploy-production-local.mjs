#!/usr/bin/env node
// Compatibility entry point. Production always uses the retained staging bytes.
import { pathToFileURL } from "node:url";
import { promoteToProduction } from "./release-promote.mjs";
import {
  activeVersionId as active,
  assertReleaseCheckout as assertCheckout,
  deployVersion as deploy,
  sanitizeExternalOutput,
} from "./release-shared.mjs";
export { assertEmailFeedbackSubscription, assertEmailSendingEnabled } from "./release-promote.mjs";
export { deployTriggers, sanitizeExternalOutput, uploadedVersionId } from "./release-shared.mjs";
export const activeVersionId = (status) => active(status, "production");
export const assertReleaseCheckout = (state) => assertCheckout(state, "production");
export const deployVersion = (id, message, options = {}) =>
  deploy(id, message, { ...options, env: "production" });
export const deployProduction = promoteToProduction;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  deployProduction().catch((error) => {
    console.error(sanitizeExternalOutput(error.message));
    process.exitCode = 1;
  });
}

import type { ContactList, ContactListSignupLinkAction } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { AuthApiError } from "../api/client";
import {
  getOrganizationContactListSignupLink,
  getOrganizationContactSignupSettings,
  updateOrganizationContactListSignupLink,
  updateOrganizationContactSignupSettings,
} from "../api/contactSignup";
import { QRCodeShareCard } from "./QRCodeShareCard";

const ORG_SIGNUP_QUERY_KEY = ["organization", "contact-signup-settings"] as const;
const listSignupQueryKey = (listId: string) =>
  ["organization", "contact-list-signup-link", listId] as const;

export function OrganizationContactSignupCard({ enabled }: { readonly enabled: boolean }) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const settingsQuery = useQuery({
    enabled,
    queryFn: ({ signal }) => getOrganizationContactSignupSettings(signal),
    queryKey: ORG_SIGNUP_QUERY_KEY,
  });

  async function toggleEnabled(nextEnabled: boolean) {
    setBusy(true);
    setError(null);
    try {
      const updated = await updateOrganizationContactSignupSettings(nextEnabled);
      queryClient.setQueryData(ORG_SIGNUP_QUERY_KEY, updated);
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "Could not update the public signup setting. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const signupEnabled = settingsQuery.data?.enabled ?? false;

  return (
    <section className="panel panel--subtle form-stack" aria-labelledby="org-signup-card-title">
      <div className="page-toolbar">
        <div>
          <h3 id="org-signup-card-title">Public email signup</h3>
          <p>
            Share a link or QR code at concerts so people can opt in to email updates. Signups are
            added to Marketing Opt-In.
          </p>
        </div>
        <button
          aria-busy={busy}
          className={signupEnabled ? "button button--secondary" : "button button--primary"}
          disabled={busy || settingsQuery.isLoading || settingsQuery.isError || !settingsQuery.data}
          onClick={() => {
            void toggleEnabled(!signupEnabled);
          }}
          type="button"
        >
          {signupEnabled ? "Disable signup page" : "Enable signup page"}
        </button>
      </div>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {signupEnabled ? (
        <QRCodeShareCard
          description="Scan or visit this link to join your Organization's email list."
          path="/contacts/signup"
          title="Organization email signup"
        />
      ) : null}
    </section>
  );
}

function listSignupNotice(action: ContactListSignupLinkAction): string {
  if (action === "rotate") {
    return "Signup link rotated. Previous QR codes and links will no longer work.";
  }
  return action === "enable" ? "Signup link enabled." : "Signup link disabled.";
}

function ListSignupLinkContent({
  busy,
  isActive,
  isLoading,
  listName,
  onAction,
  token,
}: {
  readonly busy: boolean;
  readonly isActive: boolean;
  readonly isLoading: boolean;
  readonly listName: string | undefined;
  readonly onAction: (action: ContactListSignupLinkAction) => void;
  readonly token: string | null | undefined;
}) {
  if (isLoading) {
    return (
      <p className="notice notice--info" role="status">
        Loading signup link…
      </p>
    );
  }
  if (!isActive || !token) {
    return (
      <p>
        Public signup is currently disabled for this list. Enable it to generate a shareable link
        and QR code.
      </p>
    );
  }
  return (
    <>
      <QRCodeShareCard
        description="Anyone with this link or QR code can subscribe to this list."
        path={`/contacts/signup/${encodeURIComponent(token)}`}
        title={`${listName ?? "Contact list"} signup`}
      />
      <div className="table-actions">
        <button
          aria-busy={busy}
          className="button button--secondary"
          disabled={busy}
          onClick={() => {
            onAction("rotate");
          }}
          type="button"
        >
          Rotate link
        </button>
        <button
          aria-busy={busy}
          className="button button--secondary"
          disabled={busy}
          onClick={() => {
            onAction("disable");
          }}
          type="button"
        >
          Disable link
        </button>
      </div>
    </>
  );
}

function useListDialogFeedback(listId: string | null) {
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [prevListId, setPrevListId] = useState(listId);
  if (listId !== prevListId) {
    setPrevListId(listId);
    if (error !== null) setError(null);
    if (notice !== null) setNotice(null);
  }
  return { error, notice, setError, setNotice };
}

function listDialogMeta(list: ContactList | null) {
  return {
    description: list
      ? `Share a QR code or link so people can sign up for “${list.name}”. Signups are also added to Marketing Opt-In.`
      : "Share a signup link for this contact list.",
    title: list ? `Signup link for ${list.name}` : "List signup link",
  };
}

export function ContactListSignupLinkDialog({
  list,
  onClose,
}: {
  readonly list: ContactList | null;
  readonly onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const { error, notice, setError, setNotice } = useListDialogFeedback(list?.id ?? null);
  const queryListId = list && !list.systemManaged ? list.id : null;

  const linkQuery = useQuery({
    enabled: queryListId !== null,
    queryFn: ({ signal }) => {
      if (!queryListId) {
        return Promise.reject(new Error("Contact list is not available."));
      }
      return getOrganizationContactListSignupLink(queryListId, signal);
    },
    queryKey: listSignupQueryKey(queryListId ?? "none"),
  });

  async function runAction(action: ContactListSignupLinkAction) {
    if (!list) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateOrganizationContactListSignupLink(list.id, action);
      queryClient.setQueryData(listSignupQueryKey(list.id), updated);
      setNotice(listSignupNotice(action));
    } catch (err: unknown) {
      setError(
        err instanceof AuthApiError
          ? err.message
          : "Could not update the signup link. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  const link = linkQuery.data;
  const isActive = Boolean(link?.enabled && link.token);
  const { description, title } = listDialogMeta(list);

  return (
    <Dialog
      description={description}
      onClose={() => {
        if (!busy) onClose();
      }}
      open={list !== null}
      title={title}
    >
      <div className="form-stack">
        {error ? (
          <p className="notice notice--error" role="alert">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="notice notice--success" role="status">
            {notice}
          </p>
        ) : null}
        <ListSignupLinkContent
          busy={busy}
          isActive={isActive}
          isLoading={linkQuery.isLoading}
          listName={list?.name}
          onAction={(action) => {
            void runAction(action);
          }}
          token={link?.token}
        />
        <div className="dialog__actions">
          {!isActive ? (
            <button
              aria-busy={busy}
              className="button button--primary"
              disabled={busy || linkQuery.isLoading}
              onClick={() => {
                void runAction("enable");
              }}
              type="button"
            >
              Enable signup link
            </button>
          ) : null}
          <DialogClose asChild>
            <button className="button button--secondary" disabled={busy} type="button">
              Close
            </button>
          </DialogClose>
        </div>
      </div>
    </Dialog>
  );
}

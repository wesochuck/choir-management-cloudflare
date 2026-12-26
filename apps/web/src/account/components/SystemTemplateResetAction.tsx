import type { CommunicationTemplate } from "@choir/contracts";
import { useConfirmation } from "@choir/ui";
import { useEffect, useRef, useState } from "react";
import { resetOrganizationCommunicationTemplateToSystemDefault } from "../../api/communications";

export function SystemTemplateResetAction({
  disabled = false,
  onReset,
  template,
}: {
  readonly disabled?: boolean;
  readonly onReset: (template: CommunicationTemplate) => void;
  readonly template: CommunicationTemplate;
}) {
  const mountedRef = useRef(true);
  const templateIdRef = useRef(template.id);
  const [resettingTemplateId, setResettingTemplateId] = useState<string | null>(null);
  const [errorState, setErrorState] = useState<{
    readonly message: string;
    readonly templateId: string;
  } | null>(null);
  const { confirm, confirmationDialog } = useConfirmation();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    templateIdRef.current = template.id;
  }, [template.id]);

  if (!template.isSystem) return null;

  const resetting = resettingTemplateId === template.id;
  const error = errorState?.templateId === template.id ? errorState.message : null;

  async function handleReset() {
    const targetTemplateId = template.id;
    const isStillCurrent = () => mountedRef.current && templateIdRef.current === targetTemplateId;
    const confirmed = await confirm({
      confirmLabel: "Reset to system default",
      description:
        "This will replace this Organization's customized subject and message with the current system default. This cannot be undone automatically.",
      destructive: true,
      title: "Reset template to system default?",
    });
    if (!confirmed || !isStillCurrent()) return;

    setResettingTemplateId(targetTemplateId);
    setErrorState(null);
    try {
      const updated = await resetOrganizationCommunicationTemplateToSystemDefault(targetTemplateId);
      if (!isStillCurrent()) return;
      onReset(updated);
    } catch (cause: unknown) {
      if (!isStillCurrent()) return;
      setErrorState({
        message: cause instanceof Error ? cause.message : "The template could not be reset.",
        templateId: targetTemplateId,
      });
    } finally {
      if (isStillCurrent()) {
        setResettingTemplateId((current) => (current === targetTemplateId ? null : current));
      }
    }
  }

  return (
    <div className="system-template-reset-action">
      <button
        aria-busy={resetting}
        className="button button--danger button--sm"
        disabled={disabled || resetting}
        onClick={() => void handleReset()}
        type="button"
      >
        {resetting ? "Resetting…" : "Reset to system default"}
      </button>
      {error ? (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      ) : null}
      {confirmationDialog}
    </div>
  );
}

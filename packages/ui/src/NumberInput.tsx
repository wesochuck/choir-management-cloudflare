import { useState, type ComponentProps } from "react";

type NumberInputProps = Omit<ComponentProps<"input">, "type" | "value" | "defaultValue"> & {
  readonly value: number | string;
};

/** Keeps incomplete input editable; string consumers can also commit an empty value. */
export function NumberInput({ value, onChange, onBlur, ...props }: NumberInputProps) {
  const [editState, setEditState] = useState<{
    readonly draft: string | null;
    readonly ownChange: boolean;
    readonly prevValue: number | string;
  }>({ draft: null, ownChange: false, prevValue: value });

  if (!Object.is(value, editState.prevValue)) {
    setEditState({
      draft: editState.ownChange ? editState.draft : null,
      ownChange: false,
      prevValue: value,
    });
  }

  return (
    <input
      {...props}
      type="number"
      value={editState.draft ?? value}
      onChange={(event) => {
        const nextDraft = event.currentTarget.value;
        const emitsValue =
          typeof value === "string" ||
          (nextDraft !== "" && Number.isFinite(event.currentTarget.valueAsNumber));
        setEditState({ draft: nextDraft, ownChange: emitsValue, prevValue: value });
        if (emitsValue) {
          onChange?.(event);
          queueMicrotask(() => {
            setEditState((current) =>
              current.ownChange ? { ...current, ownChange: false } : current,
            );
          });
        }
      }}
      onBlur={(event) => {
        // Restore the accepted value (including any consumer clamping) when editing ends.
        setEditState({ draft: null, ownChange: false, prevValue: value });
        onBlur?.(event);
      }}
    />
  );
}

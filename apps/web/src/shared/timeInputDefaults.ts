import type { PointerEvent } from "react";

const DEFAULT_NOON_TIME = "12:00";

function todayLocalDate(): string {
  const now = new Date();
  const year = String(now.getFullYear()).padStart(4, "0");
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function defaultNoonInputValue(type: string | undefined): string | null {
  if (type === "time") return DEFAULT_NOON_TIME;
  if (type === "datetime-local") return `${todayLocalDate()}T${DEFAULT_NOON_TIME}`;
  return null;
}

/**
 * Seeds an empty native `time` or `datetime-local` input to 12:00 PM on primary pointer
 * activation so mobile/tablet wheel pickers open consistently at noon instead of the current time.
 */
export function seedEmptyTimeInputToNoon(event: PointerEvent<HTMLInputElement>): void {
  if (event.button !== 0) return;
  const element = event.currentTarget;
  if (element.disabled || element.readOnly || element.value !== "") return;
  const seed = defaultNoonInputValue(element.type);
  if (!seed) return;
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
  if (descriptor?.set) {
    descriptor.set.call(element, seed);
  } else {
    element.value = seed;
  }
  element.dispatchEvent(new Event("input", { bubbles: true }));
}

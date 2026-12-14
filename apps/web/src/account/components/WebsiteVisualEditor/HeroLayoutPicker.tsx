import type { WebsiteHeroLayout } from "@choir/contracts";
import type { ReactNode } from "react";

const heroLayouts: readonly {
  readonly value: WebsiteHeroLayout;
  readonly label: string;
  readonly preview: ReactNode;
}[] = [
  {
    value: "text_over_photo",
    label: "Text over photo",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#1e3a8a" height="48" rx="5" width="88" x="4" y="4" />
        <rect fill="#ffffff" height="6" rx="3" width="44" x="12" y="18" />
        <rect fill="#bfdbfe" height="4" rx="2" width="56" x="12" y="29" />
      </svg>
    ),
  },
  {
    value: "photo_above_text",
    label: "Photo above text",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#93c5fd" height="22" rx="4" width="88" x="4" y="4" />
        <rect fill="#1e293b" height="6" rx="3" width="46" x="4" y="32" />
        <rect fill="#94a3b8" height="4" rx="2" width="64" x="4" y="42" />
      </svg>
    ),
  },
  {
    value: "photo_below_text",
    label: "Photo below text",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#1e293b" height="6" rx="3" width="46" x="4" y="6" />
        <rect fill="#94a3b8" height="4" rx="2" width="64" x="4" y="16" />
        <rect fill="#93c5fd" height="24" rx="4" width="88" x="4" y="26" />
      </svg>
    ),
  },
  {
    value: "photo_beside_text",
    label: "Photo beside text",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#93c5fd" height="44" rx="4" width="40" x="4" y="6" />
        <rect fill="#1e293b" height="6" rx="3" width="38" x="50" y="14" />
        <rect fill="#94a3b8" height="4" rx="2" width="42" x="50" y="25" />
        <rect fill="#94a3b8" height="4" rx="2" width="32" x="50" y="33" />
      </svg>
    ),
  },
  {
    value: "photo_only",
    label: "Photo only",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#93c5fd" height="48" rx="5" width="88" x="4" y="4" />
        <path d="M12 46 L36 24 L54 38 L70 28 L86 46 Z" fill="#2563eb" />
      </svg>
    ),
  },
  {
    value: "text_only",
    label: "Text only",
    preview: (
      <svg aria-hidden="true" viewBox="0 0 96 56">
        <rect fill="#f1f5f9" height="48" rx="5" width="88" x="4" y="4" />
        <rect fill="#1e293b" height="7" rx="3" width="48" x="12" y="16" />
        <rect fill="#94a3b8" height="4" rx="2" width="64" x="12" y="28" />
        <rect fill="#94a3b8" height="4" rx="2" width="52" x="12" y="36" />
      </svg>
    ),
  },
];

export function HeroLayoutPicker({
  value,
  onChange,
}: {
  readonly value: WebsiteHeroLayout;
  readonly onChange: (layout: WebsiteHeroLayout) => void;
}) {
  return (
    <div aria-label="Cover layout" className="website-layout-grid" role="radiogroup">
      {heroLayouts.map((option) => (
        <button
          aria-checked={value === option.value}
          className={`website-layout-option${value === option.value ? " is-selected" : ""}`}
          key={option.value}
          onClick={() => {
            onChange(option.value);
          }}
          role="radio"
          type="button"
        >
          <span className="website-layout-option__thumb">{option.preview}</span>
          <span>{option.label}</span>
        </button>
      ))}
    </div>
  );
}

import { useEffect, useState } from "react";
import type { DonationLevel, DonationPublication, DonationSettings } from "@choir/contracts";
import { isProgramAcceptingAds } from "@choir/domain";
import { money, type DonationSettingsState } from "./types";

type Level = DonationSettings["levels"][number];

interface LevelActions {
  readonly busy: boolean;
  readonly deleteLevel: (levelId: string) => Promise<void>;
  readonly editLevel: (level: DonationLevel | Level) => void;
}

function LevelTable({
  busy,
  deleteLevel,
  editLevel,
  levels,
}: LevelActions & { readonly levels: readonly Level[] }) {
  return (
    <div className="table-scroll donation-level-table-scroll">
      <table className="data-table donation-level-table table--actions">
        <thead>
          <tr>
            <th scope="col">Level</th>
            <th scope="col">Suggested amount</th>
            <th scope="col">Recognition benefit</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {levels.map((level) => (
            <tr key={level.id}>
              <th scope="row">{level.label}</th>
              <td>{money(level.amountCents)}</td>
              <td>{level.benefit || "No benefit specified"}</td>
              <td>
                <div className="table-actions">
                  <button
                    className="text-button"
                    disabled={busy}
                    onClick={() => {
                      editLevel(level);
                    }}
                    type="button"
                  >
                    Edit
                  </button>
                  <button
                    className="text-button text-button--danger"
                    disabled={busy}
                    onClick={() => void deleteLevel(level.id)}
                    type="button"
                  >
                    Delete
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const deadlineFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });

function PublicationStatus({
  publication,
  now,
  onViewPublication,
}: {
  readonly publication: DonationPublication | null | undefined;
  readonly now: number;
  readonly onViewPublication: () => void;
}) {
  const acceptingAds = isProgramAcceptingAds(publication, now);
  const status = acceptingAds
    ? "Accepting ads"
    : publication?.closedAt
      ? "Closed"
      : "Artwork deadline passed";

  return (
    <div className="surface-card form-stack">
      <div className="flex flex-wrap items-start justify-between gap-sm">
        <div>
          <div className="flex flex-wrap items-center gap-xs">
            <h3>{publication?.name ?? "No current publication"}</h3>
            {publication ? (
              <span
                className={
                  acceptingAds
                    ? "status-pill status-pill--success"
                    : "status-pill status-pill--neutral"
                }
              >
                {status}
              </span>
            ) : null}
          </div>
          {publication?.artworkDate ? (
            <p className="field-help">
              Artwork due {deadlineFormat.format(new Date(publication.artworkDate))}
            </p>
          ) : null}
        </div>
        <button className="text-button" onClick={onViewPublication} type="button">
          View publication
        </button>
      </div>
      <p>
        {acceptingAds
          ? "Program ad levels appear on Donate while this publication accepts ads."
          : "Program ad levels are hidden on Donate until a publication accepts ads."}
      </p>
    </div>
  );
}

export function DonationLevelsTab({
  newLevel,
  onViewPublication,
  settingsState,
  ...actions
}: LevelActions & {
  readonly newLevel: () => void;
  readonly onViewPublication: () => void;
  readonly settingsState: DonationSettingsState;
}) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 30_000);
    return () => {
      window.clearInterval(timer);
    };
  }, []);

  if (settingsState.status === "loading") return <p>Loading donation settings…</p>;
  if (settingsState.status === "error") {
    return (
      <p className="notice notice--error" role="alert">
        Donation settings could not be loaded.
      </p>
    );
  }

  const { levels, publication } = settingsState.settings;
  const sorted = levels.toSorted((left, right) => left.amountCents - right.amountCents);
  const adLevels = sorted.filter(({ includesProgramAd }) => includesProgramAd);
  const yearRoundLevels = sorted.filter(({ includesProgramAd }) => !includesProgramAd);
  return (
    <section aria-labelledby="donation-levels-heading" className="donation-section-card">
      <header className="donation-section-card__header">
        <div>
          <h2 id="donation-levels-heading">Donor levels</h2>
          <p>Configure suggested giving tiers and program ad levels.</p>
        </div>
        <div className="donation-section-card__actions">
          <button className="button button--primary button--sm" onClick={newLevel} type="button">
            Add level
          </button>
        </div>
      </header>
      <PublicationStatus
        publication={publication}
        now={now}
        onViewPublication={onViewPublication}
      />

      <section className="form-stack" aria-labelledby="donation-program-ad-levels">
        <h3 id="donation-program-ad-levels">Program ad levels</h3>
        {adLevels.length ? (
          <LevelTable {...actions} levels={adLevels} />
        ) : (
          <p>No program ad levels configured.</p>
        )}
      </section>
      <section className="form-stack" aria-labelledby="donation-year-round-levels">
        <h3 id="donation-year-round-levels">Year-round giving</h3>
        {yearRoundLevels.length ? <LevelTable {...actions} levels={yearRoundLevels} /> : null}
        <div
          className={`flex flex-wrap items-center justify-between gap-xs ${
            yearRoundLevels.length ? "pt-xs" : "border-t border-border pt-sm"
          }`}
        >
          <strong>Custom amount</strong>
          <span className="field-help">Always available</span>
        </div>
      </section>
    </section>
  );
}

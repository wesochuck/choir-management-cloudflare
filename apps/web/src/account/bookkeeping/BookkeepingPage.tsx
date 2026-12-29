import { useState } from "react";

import { ImportTab } from "./ImportTab";
import { ReconcileTab } from "./ReconcileTab";
import { RegisterTab } from "./RegisterTab";
import { ReportsTab } from "./ReportsTab";
import { SettingsTab } from "./SettingsTab";

export type BookkeepingTab = "register" | "import" | "reconcile" | "reports" | "settings";

const TABS: readonly { readonly id: BookkeepingTab; readonly label: string }[] = [
  { id: "register", label: "Register" },
  { id: "import", label: "Import" },
  { id: "reconcile", label: "Reconcile" },
  { id: "reports", label: "Reports" },
  { id: "settings", label: "Settings" },
];

export interface BookkeepingPageProps {
  readonly canUndoReconciliation?: boolean;
  readonly enabled?: boolean;
  readonly initialTab?: BookkeepingTab;
  readonly treasurerOnly?: boolean;
}

export function BookkeepingPage({
  canUndoReconciliation = false,
  enabled = true,
  initialTab = "settings",
  treasurerOnly = false,
}: BookkeepingPageProps) {
  const [activeTab, setActiveTab] = useState<BookkeepingTab>(initialTab);

  if (!enabled) {
    return (
      <section className="panel">
        <div className="section-heading">
          <h2>Bookkeeping is turned off</h2>
          <p className="field-help">
            {treasurerOnly
              ? "An Organization Owner or Administrator can enable the Bookkeeping module in Settings. Your access to Donations, Dues, and the Financial Summary remains available when those modules are enabled."
              : "Enable the Bookkeeping module in Organization Settings → Modules to keep cash-basis books, import bank statements, and prepare Form 990 summaries."}
          </p>
        </div>
      </section>
    );
  }

  return (
    <div className="form-stack">
      <nav aria-label="Bookkeeping sections" className="ticketing-tabs">
        {TABS.map((tab) => (
          <button
            aria-current={activeTab === tab.id ? "page" : undefined}
            className={
              activeTab === tab.id
                ? "ticketing-tabs__tab ticketing-tabs__tab--active"
                : "ticketing-tabs__tab"
            }
            key={tab.id}
            onClick={() => {
              setActiveTab(tab.id);
            }}
            type="button"
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {activeTab === "register" ? (
        <RegisterTab />
      ) : activeTab === "import" ? (
        <ImportTab
          onGoToRegister={() => {
            setActiveTab("register");
          }}
        />
      ) : activeTab === "reconcile" ? (
        <ReconcileTab canUndo={canUndoReconciliation} />
      ) : activeTab === "reports" ? (
        <ReportsTab
          onGoToReconcile={() => {
            setActiveTab("reconcile");
          }}
          onGoToRegister={() => {
            setActiveTab("register");
          }}
          onGoToSettings={() => {
            setActiveTab("settings");
          }}
        />
      ) : (
        <SettingsTab />
      )}
    </div>
  );
}
export default BookkeepingPage;

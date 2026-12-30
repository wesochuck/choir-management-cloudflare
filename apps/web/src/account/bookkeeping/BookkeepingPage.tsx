import { useState } from "react";

import { ImportTab } from "./ImportTab";
import { ReconcileTab } from "./ReconcileTab";
import { RegisterTab } from "./RegisterTab";
import { ReportsTab } from "./ReportsTab";
import { SettingsTab } from "./SettingsTab";
import "./bookkeeping.css";

export type BookkeepingTab = "register" | "import" | "reconcile" | "reports" | "settings";

const GUIDE_STORAGE_KEY = "choir_bookkeeping_guide_hidden_v1";

function readInitialGuideVisible(): boolean {
  try {
    return window.localStorage.getItem(GUIDE_STORAGE_KEY) !== "1";
  } catch {
    return true;
  }
}

const TABS: readonly { readonly id: BookkeepingTab; readonly label: string }[] = [
  { id: "register", label: "Transactions" },
  { id: "import", label: "Import CSV" },
  { id: "reconcile", label: "Reconcile" },
  { id: "reports", label: "Reports" },
  { id: "settings", label: "Settings" },
];

const WORKFLOW_STEPS: readonly {
  readonly cadence: string;
  readonly description: string;
  readonly matchesTabs: readonly BookkeepingTab[];
  readonly number: string;
  readonly targetTab: BookkeepingTab;
  readonly title: string;
}[] = [
  {
    cadence: "Once",
    description: "Set your fiscal year, opening bank balance, and revenue/expense categories.",
    matchesTabs: ["settings"],
    number: "1",
    targetTab: "settings",
    title: "Set up books",
  },
  {
    cadence: "Ongoing",
    description:
      "Online sales arrive automatically. Add expenses here or upload a bank statement in Import CSV.",
    matchesTabs: ["register", "import"],
    number: "2",
    targetTab: "register",
    title: "Track transactions",
  },
  {
    cadence: "Monthly",
    description: "Check your Transactions against your monthly bank statement until it balances.",
    matchesTabs: ["reconcile"],
    number: "3",
    targetTab: "reconcile",
    title: "Reconcile bank",
  },
  {
    cadence: "Anytime",
    description: "View Income & Expense and Form 990 summaries for board meetings or tax prep.",
    matchesTabs: ["reports"],
    number: "4",
    targetTab: "reports",
    title: "Run reports",
  },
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
  initialTab = "register",
  treasurerOnly = false,
}: BookkeepingPageProps) {
  const [activeTab, setActiveTab] = useState<BookkeepingTab>(initialTab);
  const [showGuide, setShowGuide] = useState<boolean>(readInitialGuideVisible);

  const toggleGuide = (next: boolean) => {
    setShowGuide(next);
    try {
      if (next) {
        window.localStorage.removeItem(GUIDE_STORAGE_KEY);
      } else {
        window.localStorage.setItem(GUIDE_STORAGE_KEY, "1");
      }
    } catch {
      // Ignore storage errors in restricted browsing contexts.
    }
  };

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
    <div className="form-stack bookkeeping-workspace">
      <div className="bookkeeping-nav-bar no-print">
        <nav aria-label="Bookkeeping sections" className="ticketing-tabs">
          {TABS.map((tab) => (
            <button
              aria-current={activeTab === tab.id ? "page" : undefined}
              className={activeTab === tab.id ? "is-active" : undefined}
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

        <button
          aria-expanded={showGuide}
          className="bookkeeping-guide-toggle"
          onClick={() => {
            toggleGuide(!showGuide);
          }}
          type="button"
        >
          {showGuide ? "Hide workflow guide" : "How it works"}
        </button>
      </div>

      {showGuide ? (
        <section aria-label="How Bookkeeping works" className="workflow-guide no-print">
          <div className="workflow-guide__header">
            <h2>How Bookkeeping works</h2>
            <span className="field-help">Click any step to jump there.</span>
          </div>
          <div className="workflow-guide__steps">
            {WORKFLOW_STEPS.map((step) => {
              const isCurrent = step.matchesTabs.includes(activeTab);
              return (
                <button
                  className={isCurrent ? "workflow-step is-current" : "workflow-step"}
                  key={step.number}
                  onClick={() => {
                    setActiveTab(step.targetTab);
                  }}
                  type="button"
                >
                  <span className="workflow-step__title">
                    <span>
                      {step.number}. {step.title}
                    </span>
                    <span className="workflow-step__cadence">· {step.cadence}</span>
                  </span>
                  <span className="workflow-step__desc">{step.description}</span>
                </button>
              );
            })}
          </div>
        </section>
      ) : null}

      {activeTab === "register" ? (
        <RegisterTab />
      ) : activeTab === "import" ? (
        <ImportTab
          onGoToRegister={() => {
            setActiveTab("register");
          }}
        />
      ) : activeTab === "reconcile" ? (
        <ReconcileTab
          canUndo={canUndoReconciliation}
          onGoToImport={() => {
            setActiveTab("import");
          }}
          onGoToRegister={() => {
            setActiveTab("register");
          }}
        />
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

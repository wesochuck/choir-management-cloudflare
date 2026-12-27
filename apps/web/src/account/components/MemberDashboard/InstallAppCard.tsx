import { Download, Share, X } from "lucide-react";

import { useInstallPrompt } from "../../../offline/useInstallPrompt";

export function InstallAppCard({
  context = "dashboard",
}: {
  readonly context?: "dashboard" | "practice" | undefined;
}) {
  const { canInstall, dismiss, dismissed, installed, isIosSafari, isStandalone, promptInstall } =
    useInstallPrompt();

  if (isStandalone || installed || dismissed || (!canInstall && !isIosSafari)) {
    return null;
  }

  const description =
    context === "practice"
      ? canInstall
        ? "Install this choir portal for one-tap access to your practice tracks and offline rehearsal playback."
        : "In Safari, tap Share and choose Add to Home Screen for one-tap access and offline rehearsal playback."
      : canInstall
        ? "Install this choir portal for one-tap access to your schedule, RSVPs, and offline practice tracks."
        : "In Safari, tap Share and choose Add to Home Screen for one-tap access and offline practice tracks.";

  return (
    <section aria-label="Install app" className="surface-card install-app-card">
      <div className="install-app-card__content">
        <span aria-hidden="true" className="install-app-card__icon">
          {canInstall ? <Download size={18} /> : <Share size={18} />}
        </span>
        <div className="install-app-card__copy">
          <h2>Add to your home screen</h2>
          <p>{description}</p>
        </div>
      </div>
      <div className="install-app-card__actions">
        {canInstall ? (
          <button
            className="button button--primary button--small"
            onClick={() => {
              void promptInstall();
            }}
            type="button"
          >
            Install app
          </button>
        ) : null}
        <button
          aria-label="Dismiss install app prompt"
          className="button button--secondary button--small"
          onClick={dismiss}
          type="button"
        >
          <X aria-hidden="true" size={14} />
          Not now
        </button>
      </div>
    </section>
  );
}

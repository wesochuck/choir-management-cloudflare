import { QRCodeShareCard } from "../../QRCodeShareCard";

export function DonationPortalTab() {
  return (
    <div className="donation-portal-card">
      <QRCodeShareCard
        asFieldset
        description="Share this page with supporters so they can choose a donation level or enter a custom amount."
        headingInside
        path="/donate"
        title="Public donation page"
      />
    </div>
  );
}

import "../styles/components/ticket-scanner.css";
import type { OrganizationEvent, TicketScanResult, TicketScanRequest } from "@choir/contracts";
import { Dialog, DialogClose } from "@choir/ui";
import { useRef, useState } from "react";

import { AuthApiError } from "../api/client";
import { validateTicketScan } from "../api/ticketing";

import { TicketCamera } from "./TicketCamera";

const storageKey = "ticket-scan-event-id";
const historySize = 50;
const panelTitles = { manual: "Manual entry", history: "Recent scans" };

interface HistoryItem {
  readonly result: TicketScanResult;
  readonly timestamp: number;
}

function extractToken(input: string): string {
  try {
    const url = new URL(input);
    return url.searchParams.get("token") ?? input.trim();
  } catch {
    return input.trim();
  }
}

function invalidReasonText(reason: "not_found" | "not_paid" | "wrong_event"): string {
  if (reason === "not_found") return "Ticket not found or the QR code is not valid.";
  if (reason === "not_paid") return "This ticket has not been paid or has been refunded.";
  return "This ticket is for a different performance.";
}

function HistoryRow({ item }: { readonly item: HistoryItem }) {
  return (
    <div className={`ticket-scan-history-row ${item.result.valid ? "is-valid" : "is-invalid"}`}>
      <strong>{item.result.valid ? "Valid" : "Invalid"}</strong>
      <span>
        {item.result.valid ? item.result.buyerName : invalidReasonText(item.result.reason)}
      </span>
      <time dateTime={new Date(item.timestamp).toISOString()}>
        {new Date(item.timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
      </time>
    </div>
  );
}

function ScanResult({ result }: { readonly result: TicketScanResult }) {
  return (
    <div
      className={
        result.valid
          ? "ticket-scan-result ticket-scan-result--valid"
          : "ticket-scan-result ticket-scan-result--invalid"
      }
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={result.valid ? "M5 12L10 17L20 6" : "M6 6L18 18M18 6L6 18"} />
      </svg>
      <strong>{result.valid ? "Valid ticket" : "Invalid ticket"}</strong>
      <h3>{result.valid ? `Admit ${String(result.quantity)}` : "Do not admit"}</h3>
      {result.valid ? (
        <p>
          <span>Will call</span>
          {result.buyerName}
        </p>
      ) : (
        <p>{invalidReasonText(result.reason)}</p>
      )}
    </div>
  );
}

function preferredEvent() {
  const query = new URLSearchParams(window.location.search).get("eventId");
  if (query) return query;
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

interface ScannerEventOption {
  readonly id: string;
  readonly startsAt: string;
  readonly title: string;
}

function Performance({
  events,
  eventId,
  locked,
  timezone,
  onSelect,
  disabled,
}: {
  readonly events: readonly ScannerEventOption[];
  readonly eventId: string;
  readonly locked?: boolean;
  readonly timezone?: string | undefined;
  readonly onSelect: (id: string) => void;
  readonly disabled: boolean;
}) {
  const selected = events.find((item) => item.id === eventId);
  const format = (event: ScannerEventOption) =>
    new Date(event.startsAt).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: timezone,
    });
  if (locked && selected) {
    return (
      <div className="ticket-scanner__performance ticket-scanner__performance--locked">
        <span>
          {selected.title}
          <small>{format(selected)}</small>
        </span>
      </div>
    );
  }
  return (
    <label className="ticket-scanner__performance">
      <span aria-hidden="true">
        {selected?.title}
        <small>{selected ? format(selected) : "Select a performance"}</small>
      </span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M6 9L12 15L18 9" />
      </svg>
      <select
        aria-label="Performance"
        disabled={disabled}
        value={eventId}
        onChange={(e) => {
          onSelect(e.target.value);
        }}
      >
        {events.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title} — {format(item)}
          </option>
        ))}
      </select>
    </label>
  );
}

function ManualEntry({
  onSubmit,
  eventId,
}: {
  readonly onSubmit: (scan: TicketScanRequest) => void;
  readonly eventId: string;
}) {
  const [value, setValue] = useState("");
  const [credential, setCredential] = useState(false);
  const trimmed = value.trim();
  return (
    <>
      <p>
        {credential
          ? "Paste a signed ticket credential or QR link."
          : "Open the ticket from the confirmation email. Enter the 12 letters and digits under Ticket number."}
      </p>
      <form
        className="ticket-scanner__manual"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(
            credential
              ? { eventId, token: extractToken(trimmed) }
              : { eventId, ticketNumber: trimmed.toLowerCase() },
          );
        }}
      >
        <label className="field">
          {credential ? "Ticket credential" : "Ticket number"}
          <input
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            maxLength={credential ? 4096 : undefined}
            pattern={credential ? undefined : "[a-fA-F0-9]{12}"}
            title={credential ? undefined : "Enter 12 characters using 0–9 and A–F."}
            value={value}
            onChange={(e) => {
              setValue(e.target.value.trim());
            }}
          />
        </label>
        <button className="button button--primary" type="submit" disabled={!trimmed}>
          Validate ticket
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => {
            setCredential(!credential);
            setValue("");
          }}
        >
          {credential ? "Enter ticket number" : "Paste full credential instead"}
        </button>
      </form>
    </>
  );
}

function ScanStatus({
  pending,
  result,
  error,
  camera,
}: {
  readonly pending: boolean;
  readonly result: TicketScanResult | null;
  readonly error: string | null;
  readonly camera: boolean;
}) {
  if (pending) return "Validating ticket…";
  if (result) return <ScanResult result={result} />;
  return error ?? (camera ? null : "Start the camera or enter a ticket number.");
}

function NextAction({
  pending,
  reviewing,
  camera,
  start,
  next,
}: {
  readonly pending: boolean;
  readonly reviewing: boolean;
  readonly camera: boolean;
  readonly start: () => void;
  readonly next: () => void;
}) {
  if (!reviewing && !pending)
    return camera ? null : (
      <button className="button button--primary" type="button" onClick={start}>
        Start camera
      </button>
    );
  return (
    <button className="button button--primary" type="button" disabled={pending} onClick={next}>
      {camera ? "Scan next ticket" : "Enter next ticket"}
    </button>
  );
}

function RecentScans({ history }: { readonly history: readonly HistoryItem[] }) {
  return (
    <div>
      <p>Recent ticket checks on this device during this session.</p>
      {history.length ? (
        history.map((item) => <HistoryRow key={item.timestamp} item={item} />)
      ) : (
        <p>No tickets scanned yet.</p>
      )}
    </div>
  );
}

function ScannerHeader({
  title,
  camera,
  back,
}: {
  readonly title: string;
  readonly camera: boolean;
  readonly back: boolean;
}) {
  return (
    <>
      <strong>{title}</strong>
      <DialogClose asChild>
        <button className="text-button" type="button">
          {back ? "Back" : camera ? "Stop camera" : "Close"}
        </button>
      </DialogClose>
    </>
  );
}

async function runScanValidation(
  validateScan: (scan: TicketScanRequest) => Promise<TicketScanResult>,
  scan: TicketScanRequest,
  onAccessError?: (error: AuthApiError) => void,
): Promise<TicketScanResult> {
  try {
    return await validateScan(scan);
  } catch (err: unknown) {
    if (err instanceof AuthApiError && err.code === "invalid_link") {
      onAccessError?.(err);
      throw err;
    }
    if (err instanceof AuthApiError && err.status === 404) {
      return { valid: false, reason: "not_found" };
    }
    throw err;
  }
}

function resolveScannerEventId(
  availableEvents: readonly ScannerEventOption[],
  lockedEvent: ScannerEventOption | undefined,
  preferred: string | null,
): string {
  if (lockedEvent) return lockedEvent.id;
  return availableEvents.find((item) => item.id === preferred)?.id ?? availableEvents[0]?.id ?? "";
}

export function TicketScanner({
  events = [],
  lockedEvent,
  onAccessError,
  timezone,
  validateScan = validateTicketScan,
}: {
  readonly events?: readonly OrganizationEvent[];
  readonly lockedEvent?: ScannerEventOption | undefined;
  readonly onAccessError?: ((error: AuthApiError) => void) | undefined;
  readonly timezone?: string | undefined;
  readonly validateScan?: ((scan: TicketScanRequest) => Promise<TicketScanResult>) | undefined;
}) {
  const [preferred, setPreferred] = useState(() =>
    lockedEvent ? lockedEvent.id : preferredEvent(),
  );
  const [active, setActive] = useState(false);
  const [camera, setCamera] = useState(false);
  const [panel, setPanel] = useState<"manual" | "history" | null>(null);
  const [history, setHistory] = useState<readonly HistoryItem[]>([]);
  const [result, setResult] = useState<TicketScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const request = useRef(0);
  const availableEvents: readonly ScannerEventOption[] = lockedEvent ? [lockedEvent] : events;
  const eventId = resolveScannerEventId(availableEvents, lockedEvent, preferred);
  function reset() {
    request.current++;
    setResult(null);
    setError(null);
    setPending(false);
    setPanel(null);
  }
  function select(id: string) {
    if (lockedEvent) return;
    reset();
    setPreferred(id);
    try {
      window.localStorage.setItem(storageKey, id);
    } catch {
      /* Storage is optional. */
    }
    const url = new URL(window.location.href);
    url.searchParams.set("eventId", id);
    window.history.replaceState(window.history.state, "", url);
  }
  async function validate(scan: TicketScanRequest) {
    if (pending || !scan.eventId) return;
    const id = ++request.current;
    setActive(true);
    setPanel(null);
    setPending(true);
    setResult(null);
    setError(null);
    try {
      const response = await runScanValidation(validateScan, scan, onAccessError);
      if (request.current !== id) return;
      setResult(response);
      const item = { timestamp: Date.now(), result: response };
      setHistory((current) => [item, ...current].slice(0, historySize));
    } catch (err: unknown) {
      if (request.current === id)
        setError(
          err instanceof AuthApiError ? err.message : "Unable to validate this ticket. Try again.",
        );
    } finally {
      if (request.current === id) setPending(false);
    }
  }
  const selector = (
    <Performance
      events={availableEvents}
      eventId={eventId}
      locked={Boolean(lockedEvent)}
      timezone={timezone}
      onSelect={select}
      disabled={pending}
    />
  );
  const tools = (
    <div className="ticket-scanner__tools">
      <button
        type="button"
        className="text-button"
        disabled={pending}
        onClick={() => {
          setPanel("manual");
        }}
      >
        Manual entry
      </button>
      <button
        type="button"
        className="text-button"
        disabled={pending}
        onClick={() => {
          setPanel("history");
        }}
      >
        Recent scans
      </button>
    </div>
  );
  function start() {
    reset();
    setPreferred(eventId);
    setCamera(true);
    setActive(true);
  }
  if (!eventId)
    return (
      <p className="notice notice--warning" role="status">
        Create a ticketed performance before scanning.
      </p>
    );
  const title = panel ? panelTitles[panel] : "Ticket scanner";
  const reviewing = Boolean(result ?? error);
  return (
    <section className="ticket-scanner" aria-labelledby="ticket-scanner-heading">
      <h3 id="ticket-scanner-heading">Scan tickets</h3>
      {selector}
      <button className="button button--primary" type="button" onClick={start}>
        Start camera
      </button>
      {tools}
      <Dialog
        title={title}
        description="Check one ticket at a time for the selected performance."
        dirty={false}
        open={active || panel !== null}
        className="ticket-scanner-session"
        onClose={() => {
          if (panel !== null) {
            setPanel(null);
            return;
          }
          reset();
          setActive(false);
          setCamera(false);
        }}
        header={<ScannerHeader title={title} camera={camera} back={Boolean(panel && active)} />}
      >
        {panel === "manual" ? (
          <ManualEntry eventId={eventId} onSubmit={(scan) => void validate(scan)} />
        ) : null}
        {panel === "history" ? <RecentScans history={history} /> : null}
        <div className="ticket-scanner__workspace" hidden={panel !== null}>
          {selector}
          <div className="ticket-scanner__stage">
            {camera ? (
              <TicketCamera
                paused={pending || reviewing || panel !== null}
                onRead={(code) => void validate({ eventId, token: extractToken(code) })}
                onError={(message) => {
                  setCamera(false);
                  setError(message);
                }}
              />
            ) : null}
            <div role="status" aria-atomic="true">
              <ScanStatus pending={pending} result={result} error={error} camera={camera} />
            </div>
          </div>
          <NextAction
            pending={pending}
            reviewing={reviewing}
            camera={camera}
            start={start}
            next={() => {
              reset();
              if (!camera) setPanel("manual");
            }}
          />
          {tools}
        </div>
      </Dialog>
    </section>
  );
}

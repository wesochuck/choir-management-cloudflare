import { systemCommunicationTemplateIds } from "@choir/domain";

interface PlaceholderDefinition {
  readonly code: string;
  readonly desc: string;
}

const P_RECIPIENT_NAME: PlaceholderDefinition = {
  code: "{recipientName}",
  desc: "Recipient name on the message",
};
const P_BUYER_NAME: PlaceholderDefinition = {
  code: "{buyerName}",
  desc: "Customer name on the order",
};
const P_EVENT_TITLE: PlaceholderDefinition = {
  code: "{eventTitle}",
  desc: "Performance or concert title",
};
const P_EVENT_DATE: PlaceholderDefinition = {
  code: "{eventDate}",
  desc: "Formatted day of the week, date, and time of the event",
};
const P_VENUE_NAME: PlaceholderDefinition = {
  code: "{venueName}",
  desc: "Performance venue name",
};
const P_VENUE_ADDRESS: PlaceholderDefinition = {
  code: "{venueAddress}",
  desc: "Venue street address and location",
};
const P_EVENT_LOCATION: PlaceholderDefinition = {
  code: "{eventLocation}",
  desc: "Venue and location summary",
};
const P_TICKET_QUANTITY: PlaceholderDefinition = {
  code: "{ticketQuantity}",
  desc: "Number of tickets ordered",
};
const P_TICKET_AMOUNT: PlaceholderDefinition = {
  code: "{ticketAmount}",
  desc: "Total amount charged",
};
const P_TICKET_ORIGINAL_SUBTOTAL: PlaceholderDefinition = {
  code: "{ticketOriginalSubtotal}",
  desc: "Original subtotal before discounts",
};
const P_TICKET_DISCOUNT: PlaceholderDefinition = {
  code: "{ticketDiscount}",
  desc: "Discount savings amount",
};
const P_TICKET_DISCOUNT_CODE: PlaceholderDefinition = {
  code: "{ticketDiscountCode}",
  desc: "Promo or discount code applied",
};
const P_TICKET_SUBTOTAL: PlaceholderDefinition = {
  code: "{ticketSubtotal}",
  desc: "Subtotal after discounts",
};
const P_TICKET_FEE: PlaceholderDefinition = {
  code: "{ticketFee}",
  desc: "Processing fee charged, if any",
};
const P_TICKET_BUNDLE_NAME: PlaceholderDefinition = {
  code: "{ticketBundleName}",
  desc: "Ticket bundle package name",
};
const P_REFUND_AMOUNT: PlaceholderDefinition = {
  code: "{refundAmount}",
  desc: "Refund amount (for refund messages)",
};
const P_REFUND_DATE: PlaceholderDefinition = {
  code: "{refundDate}",
  desc: "Refund processed date and time (for refund messages)",
};
const P_TICKET_LINK: PlaceholderDefinition = {
  code: "{{TICKET_LINK}}",
  desc: "Link to online receipt and admission QR code",
};
const P_TICKET_ORDER_LINK: PlaceholderDefinition = {
  code: "{{TICKET_ORDER_LINK}}",
  desc: "Refund-safe link to order details",
};
const P_TICKET_EVENT_LIST: PlaceholderDefinition = {
  code: "{{TICKET_EVENT_LIST}}",
  desc: "Included concerts in date order, with each title, date and time, venue, and address or event-location fallback",
};

const TICKET_PLACEHOLDERS_BY_TEMPLATE_ID: ReadonlyMap<string, readonly PlaceholderDefinition[]> =
  new Map([
    [
      systemCommunicationTemplateIds.ticketConfirmation,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_VENUE_NAME,
        P_VENUE_ADDRESS,
        P_EVENT_LOCATION,
        P_TICKET_QUANTITY,
        P_TICKET_AMOUNT,
        P_TICKET_ORIGINAL_SUBTOTAL,
        P_TICKET_DISCOUNT,
        P_TICKET_DISCOUNT_CODE,
        P_TICKET_SUBTOTAL,
        P_TICKET_FEE,
        P_TICKET_LINK,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketBundleConfirmation,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        P_TICKET_BUNDLE_NAME,
        P_TICKET_QUANTITY,
        P_TICKET_AMOUNT,
        P_TICKET_ORIGINAL_SUBTOTAL,
        P_TICKET_DISCOUNT,
        P_TICKET_DISCOUNT_CODE,
        P_TICKET_SUBTOTAL,
        P_TICKET_FEE,
        P_TICKET_EVENT_LIST,
        P_TICKET_LINK,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketReminder,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_VENUE_NAME,
        P_VENUE_ADDRESS,
        P_EVENT_LOCATION,
        P_TICKET_QUANTITY,
        P_TICKET_LINK,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketRefund,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_VENUE_NAME,
        P_VENUE_ADDRESS,
        P_EVENT_LOCATION,
        P_TICKET_QUANTITY,
        P_TICKET_AMOUNT,
        P_TICKET_ORIGINAL_SUBTOTAL,
        P_TICKET_DISCOUNT,
        P_TICKET_DISCOUNT_CODE,
        P_TICKET_SUBTOTAL,
        P_TICKET_FEE,
        P_REFUND_AMOUNT,
        P_REFUND_DATE,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketBundleRefund,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        P_TICKET_BUNDLE_NAME,
        P_TICKET_QUANTITY,
        P_TICKET_AMOUNT,
        P_TICKET_ORIGINAL_SUBTOTAL,
        P_TICKET_DISCOUNT,
        P_TICKET_DISCOUNT_CODE,
        P_TICKET_SUBTOTAL,
        P_TICKET_FEE,
        P_REFUND_AMOUNT,
        P_REFUND_DATE,
        P_TICKET_EVENT_LIST,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketGiftConfirmation,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        { code: "{giftRecipientName}", desc: "Recipient name on a gift ticket order" },
        { code: "{giftDeliverySummary}", desc: "How the gift tickets are delivered" },
        { code: "{giftDeliveryNote}", desc: "Next-step delivery instructions for the buyer" },
        { code: "{giftMessage}", desc: "Optional personal message included with a gift" },
        { code: "{giftMessageSection}", desc: "Formatted gift message block when provided" },
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_VENUE_NAME,
        P_VENUE_ADDRESS,
        P_EVENT_LOCATION,
        P_TICKET_QUANTITY,
        P_TICKET_AMOUNT,
        P_TICKET_ORDER_LINK,
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketGiftRecipient,
      [
        P_RECIPIENT_NAME,
        { code: "{buyerName}", desc: "Gift recipient name (legacy alias for {recipientName})" },
        { code: "{giftSenderName}", desc: "Sender name on a gift ticket order" },
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_VENUE_NAME,
        { code: "{giftMessage}", desc: "Optional personal message included with a gift" },
        P_TICKET_QUANTITY,
        { code: "{ticketWord}", desc: "Singular or plural word for ticket(s)" },
        {
          code: "{{GIFT_TICKET_LINK}}",
          desc: "Link for a gift recipient to open their concert tickets",
        },
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketLookup,
      [
        P_RECIPIENT_NAME,
        P_BUYER_NAME,
        { code: "{organizationName}", desc: "Organization display name" },
        {
          code: "{{TICKET_LOOKUP_LIST}}",
          desc: "Upcoming ticket orders and links for Find My Tickets lookup emails",
        },
      ],
    ],
    [
      systemCommunicationTemplateIds.ticketCloseout,
      [
        P_EVENT_TITLE,
        P_EVENT_DATE,
        P_EVENT_LOCATION,
        { code: "{singleTicketPayments}", desc: "Single-event ticket payments credited" },
        { code: "{seasonPassProceeds}", desc: "Season-pass proceeds credited to this concert" },
        { code: "{refunds}", desc: "Refund totals credited to this concert" },
        { code: "{netProceeds}", desc: "Net ticket proceeds before card fees" },
        { code: "{singleEventAdmissions}", desc: "Single-event tickets issued" },
        { code: "{seasonPassAdmissions}", desc: "Season-pass admissions included" },
        { code: "{complimentaryAdmissions}", desc: "Complimentary admissions issued" },
        { code: "{totalAdmissions}", desc: "Total admissions issued or covered" },
        { code: "{checkInsSection}", desc: "Summary of check-ins recorded" },
        { code: "{ticketOrdersUrl}", desc: "Link to ticket orders in Ticketing" },
      ],
    ],
  ]);

export function TicketTemplatePlaceholderGuide({
  onInsertPlaceholder,
  templateId,
}: {
  readonly onInsertPlaceholder: (code: string) => void;
  readonly templateId: string;
}) {
  const placeholders = TICKET_PLACEHOLDERS_BY_TEMPLATE_ID.get(templateId);
  if (!placeholders) return null;

  return (
    <div className="communication-template-placeholders">
      <p className="communication-template-placeholders__heading">Available placeholders</p>
      <p className="communication-template-placeholders__hint">
        Insert placeholders into your message to include dynamic order details:
      </p>
      <div className="communication-template-placeholders__grid">
        {placeholders.map((placeholder) => (
          <button
            className="communication-placeholder-chip"
            key={placeholder.code}
            onClick={() => {
              onInsertPlaceholder(placeholder.code);
            }}
            title={placeholder.desc}
            type="button"
          >
            <code>{placeholder.code}</code>
            <span>{placeholder.desc}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

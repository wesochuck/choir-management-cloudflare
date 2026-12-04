export interface CheckoutDonationSelection {
  readonly amountCents: number;
  readonly recognitionDisplayName: string;
  readonly recognitionOptIn: boolean;
}

export const EMPTY_CHECKOUT_DONATION: CheckoutDonationSelection = {
  amountCents: 0,
  recognitionDisplayName: "",
  recognitionOptIn: false,
};

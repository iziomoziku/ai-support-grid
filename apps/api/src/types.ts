export interface CustomerRequest {
  email: string;
  subject: string;
  message: string;
}

// Resolves to the new ticket's id, or undefined if it could not be saved
export type SaveTicket = (
  ticket: CustomerRequest,
) => Promise<string | undefined>;

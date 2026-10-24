import type { CustomerRequest } from "./types.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_SUBJECT_LENGTH = 255;
const MAX_MESSAGE_LENGTH = 50_000;
const MAX_PROVIDER_MESSAGE_ID_LENGTH = 255;

export const bodyParser = (ticket: CustomerRequest) => {
  const { email, subject, message, provider_message_id } = ticket;

  if (typeof email !== "string" || email.trim().length === 0) {
    return {
      isError: true,
      message: "invalid email",
    };
  }

  if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return {
      isError: true,
      message: "email must be a valid email address",
    };
  }

  if (typeof subject !== "string" || subject.trim().length === 0) {
    return {
      isError: true,
      message: "invalid subject",
    };
  }

  if (subject.length > MAX_SUBJECT_LENGTH) {
    return {
      isError: true,
      message: `subject must be at most ${MAX_SUBJECT_LENGTH} characters`,
    };
  }

  if (typeof message !== "string" || message.trim().length === 0) {
    return {
      isError: true,
      message: "invalid message",
    };
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return {
      isError: true,
      message: `message must be at most ${MAX_MESSAGE_LENGTH} characters`,
    };
  }

  if (
    typeof provider_message_id !== "string" ||
    provider_message_id.trim().length === 0
  ) {
    return {
      isError: true,
      message: "invalid provider_message_id",
    };
  }

  if (provider_message_id.length > MAX_PROVIDER_MESSAGE_ID_LENGTH) {
    return {
      isError: true,
      message: `provider_message_id must be at most ${MAX_PROVIDER_MESSAGE_ID_LENGTH} characters`,
    };
  }

  return {
    isError: false,
    message: "",
  };
};

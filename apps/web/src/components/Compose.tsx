import { useEffect, useRef, useState, type FormEvent } from "react";
import { submitEmail } from "../api.ts";
import { EXAMPLES, type Example } from "../examples.ts";
import { Icon } from "./Icons.tsx";

type Notice = { kind: "error" | "info"; text: string } | null;

const EMPTY = { email: "", subject: "", message: "" };

export const Compose = ({
  example,
  onSent,
}: {
  example?: Example;
  onSent: (ticketId: string) => void;
}) => {
  const [fields, setFields] = useState(() => (example ? { ...example } : EMPTY));
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const firstField = useRef<HTMLInputElement>(null);

  // Identifies this email to the API. It stays the same while the email is
  // unchanged, so sending it again is rejected instead of saved twice.
  const messageId = useRef<string | null>(null);

  useEffect(() => {
    firstField.current?.focus();
  }, []);

  const update = (next: Partial<typeof EMPTY>) => {
    setFields((current) => ({ ...current, ...next }));
    messageId.current = null;
    setNotice(null);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    messageId.current ??= `ui-${crypto.randomUUID()}`;
    setSending(true);
    setNotice(null);
    const result = await submitEmail({
      email: fields.email,
      subject: fields.subject,
      message: fields.message,
      provider_message_id: messageId.current,
    });
    setSending(false);

    switch (result.kind) {
      case "created":
        onSent(result.ticketId);
        return;
      case "duplicate":
        setNotice({ kind: "info", text: "This email was already sent, so no second ticket was created." });
        return;
      case "invalid":
        setNotice({ kind: "error", text: `The API rejected this email: ${result.message}.` });
        return;
      case "server_error":
        setNotice({ kind: "error", text: "The API could not finish this request. Send again to retry the same email." });
        return;
      case "unreachable":
        setNotice({ kind: "error", text: "No answer from the API. Check that it is running, then send again." });
        return;
    }
  };

  return (
    <div className="compose">
      <div className="page-head">
        <p className="eyebrow">New email</p>
        <h1>Write as a customer</h1>
        <p className="lede">
          The email goes through the real pipeline. A draft reply is written, but nothing is sent.
        </p>
      </div>

      <div className="examples" aria-label="Fill in an example">
        <span className="examples-label">Examples:</span>
        {EXAMPLES.map((item) => (
          <button
            key={item.label}
            type="button"
            className="chip"
            aria-pressed={fields.email === item.email && fields.message === item.message}
            onClick={() => update({ email: item.email, subject: item.subject, message: item.message })}
          >
            {item.label}
          </button>
        ))}
      </div>

      <form className="card compose-form" onSubmit={send}>
        <fieldset disabled={sending}>
          <div className="field">
            <label htmlFor="email">From</label>
            <input
              ref={firstField}
              id="email"
              type="email"
              required
              maxLength={254}
              placeholder="customer@example.com"
              autoComplete="off"
              value={fields.email}
              onChange={(event) => update({ email: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="subject">Subject</label>
            <input
              id="subject"
              type="text"
              required
              maxLength={255}
              autoComplete="off"
              value={fields.subject}
              onChange={(event) => update({ subject: event.target.value })}
            />
          </div>
          <div className="field">
            <label htmlFor="message">Message</label>
            <textarea
              id="message"
              required
              rows={9}
              maxLength={50_000}
              value={fields.message}
              onChange={(event) => update({ message: event.target.value })}
            />
          </div>
          <div className="form-actions">
            <button type="submit" className="button primary">
              <Icon name="send" size={18} />
              {sending ? "Sending…" : "Send email"}
            </button>
            {notice && (
              <p className={`form-notice ${notice.kind}`} role="status">
                {notice.text}
              </p>
            )}
          </div>
        </fieldset>
      </form>
    </div>
  );
};

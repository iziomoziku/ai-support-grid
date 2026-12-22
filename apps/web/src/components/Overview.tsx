import { EXAMPLES, type Example } from "../examples.ts";
import { Icon } from "./Icons.tsx";
import { Pipeline } from "./Pipeline.tsx";

const POINTS = [
  {
    title: "Nothing is lost",
    text: "The ticket is saved in Postgres before it is queued. Failed jobs retry with backoff, and every status change is recorded.",
  },
  {
    title: "Answers come from policy",
    text: "The AI service searches the company's policies with pgvector and only cites sections it actually retrieved.",
  },
  {
    title: "Nothing is sent",
    text: "The AI only writes drafts, and none are emailed to the customer. Questions the policies don't answer are flagged instead of guessed.",
  },
];

export const Overview = ({
  onCompose,
}: {
  onCompose: (example?: Example) => void;
}) => (
  <div className="overview">
    <section className="hero">
      <p className="eyebrow">Event-driven AI support pipeline</p>
      <h1>Customer emails in. Grounded drafts out.</h1>
      <p className="lede">
        Send a test email and watch it travel through the system: an API, a queue, a worker and a
        retrieval-backed AI service. It comes out as a draft reply that cites company policy. The
        draft is saved, never sent.
      </p>
      <div className="hero-actions">
        <button type="button" className="button primary" onClick={() => onCompose()}>
          <Icon name="send" size={18} />
          Send a test email
        </button>
        <span className="hero-note">Draft-only. No real email is sent.</span>
      </div>
      <div className="examples" aria-label="Start from an example">
        <span className="examples-label">Or try an example:</span>
        {EXAMPLES.map((example) => (
          <button key={example.label} type="button" className="chip" onClick={() => onCompose(example)}>
            {example.label}
          </button>
        ))}
      </div>
    </section>

    <section className="card" aria-labelledby="how-heading">
      <h2 id="how-heading" className="card-title">
        How a ticket moves
      </h2>
      <Pipeline showDescriptions />
    </section>

    <section className="points" aria-label="Design choices">
      {POINTS.map((point) => (
        <div key={point.title} className="point">
          <h3>{point.title}</h3>
          <p>{point.text}</p>
        </div>
      ))}
    </section>
  </div>
);

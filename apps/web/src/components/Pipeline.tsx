import { formatDuration } from "../format.ts";
import { STAGES, type StageId, type StageState, type Timing } from "../pipeline.ts";
import { Icon } from "./Icons.tsx";

const STATE_LABEL: Record<StageState, string> = {
  done: "done",
  active: "working",
  waiting: "not reached yet",
  failed: "failed here",
};

export const Pipeline = ({
  states,
  timings,
  showDescriptions = false,
}: {
  states?: Record<StageId, StageState>;
  timings?: Timing[];
  showDescriptions?: boolean;
}) => (
  <div className="pipeline">
    <ol className="stages" aria-label="Path through the system">
      {STAGES.map((stage, index) => {
        const state = states?.[stage.id] ?? "idle";
        const next = STAGES[index + 1];
        const nextState = next ? (states?.[next.id] ?? "idle") : null;
        const link =
          nextState === null
            ? null
            : state === "done" && (nextState === "done" || nextState === "failed")
              ? "done"
              : (state === "done" || state === "active") && nextState === "active"
                ? "flowing"
                : "idle";
        return (
          <li key={stage.id} className="stage" data-state={state} data-link={link ?? undefined}>
            <span className="stage-node">
              <Icon name={state === "done" ? "check" : state === "failed" ? "alert" : stage.id} />
            </span>
            <span className="stage-name">{stage.name}</span>
            <span className="stage-tech">{stage.tech}</span>
            {showDescriptions && <span className="stage-description">{stage.description}</span>}
            {states && <span className="visually-hidden">: {STATE_LABEL[state as StageState]}</span>}
          </li>
        );
      })}
    </ol>

    {timings && (
      <dl className="timings">
        {timings.map((timing) => (
          <div key={timing.label} className="timing" data-live={timing.live || undefined}>
            <dt>{timing.label}</dt>
            <dd>{timing.ms === null ? "—" : formatDuration(timing.ms)}</dd>
          </div>
        ))}
      </dl>
    )}
  </div>
);

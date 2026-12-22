import type { StageId } from "../pipeline.ts";

const paths: Record<StageId | "check" | "alert" | "plus" | "back" | "send", string> = {
  api: "M7.5 5 3 10l4.5 5M12.5 5 17 10l-4.5 5",
  database:
    "M4 5.5C4 4.1 6.7 3 10 3s6 1.1 6 2.5S13.3 8 10 8 4 6.9 4 5.5ZM4 5.5v9C4 15.9 6.7 17 10 17s6-1.1 6-2.5v-9M4 10c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5",
  queue: "M3.5 5.5h13M3.5 10h13M3.5 14.5h8",
  worker:
    "M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7ZM10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M4.7 15.3l1.4-1.4M13.9 6.1l1.4-1.4",
  ai: "M10 2.5 11.6 7.4 16.5 9 11.6 10.6 10 15.5 8.4 10.6 3.5 9 8.4 7.4ZM15.5 13.5l.6 1.9 1.9.6-1.9.6-.6 1.9-.6-1.9-1.9-.6 1.9-.6Z",
  draft: "M5.5 2.5h6l3.5 3.5v11.5h-9.5ZM11.5 2.5V6H15M8 10h5M8 13h5",
  check: "M4.5 10.5 8 14l7.5-8",
  alert: "M10 6v4.5M10 13.5v.01M10 2.5 18 17H2Z",
  plus: "M10 4v12M4 10h12",
  back: "M12 4.5 6.5 10l5.5 5.5",
  send: "M3 10 17 3l-4 14-3-6-7-1Z",
};

export const Icon = ({ name, size = 20 }: { name: keyof typeof paths; size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 20 20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={paths[name]} />
  </svg>
);

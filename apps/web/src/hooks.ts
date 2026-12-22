import { useEffect, useRef, useState } from "react";

// The current time, refreshed every `intervalMs` while intervalMs is not null
export const useNow = (intervalMs: number | null) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (intervalMs === null) return;
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
};

// Keeps the latest value in a ref, so effects can call it without restarting
export const useLatest = <T,>(value: T) => {
  const ref = useRef(value);
  ref.current = value;
  return ref;
};

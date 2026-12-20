import { useEffect, useState } from "react";

/**
 * Current time, refreshed at the start of every minute, so booking dates and
 * delivery windows close on time in a tab that stays open.
 */
export const useNow = (): Date => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: number | undefined;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setNow(new Date());
          schedule();
        },
        60_000 - (Date.now() % 60_000) + 50
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);
  return now;
};

import { useCallback, useEffect, useRef, useState } from "react";

export function useCopyFeedback(durationMs = 1400) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  const copy = useCallback(
    (key: string, text: string) => {
      navigator.clipboard?.writeText(text).catch(() => {});
      setCopiedKey(key);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
        timerRef.current = null;
      }, durationMs);
    },
    [durationMs]
  );

  return { copiedKey, copy };
}

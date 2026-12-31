import { useCallback, useEffect, useRef, useState } from 'react';

const cancelled = (error) => error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError';

/**
 * Loads once for the given keys and again on `reload()`. What is on screen stays while a list is
 * searched or paged; a skeleton is only for the first answer (`data === null`).
 */
export function useLoad(load, keys) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, error: null, loading: true }));
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setState({ data, error: null, loading: false }); },
      (error) => { if (!controller.signal.aborted && !cancelled(error)) setState((current) => ({ ...current, error, loading: false })); },
    );
    return () => controller.abort();
  }, [...keys, tick]);
  const reload = useCallback(() => setTick((value) => value + 1), []);
  const setData = useCallback((data) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}

/** One write at a time, so a double press sends once. Resolves to the answer, or `undefined` when refused. */
export function useAction() {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = useCallback(async (action) => {
    if (inFlight.current) return undefined;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      return (await action()) ?? true;
    } catch (requestError) {
      setError(requestError);
      return undefined;
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);
  const clear = useCallback(() => setError(null), []);
  return { busy, error, run, clear };
}

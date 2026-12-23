import React, { useCallback, useEffect, useState } from 'react';
import { Alert } from '@grafana/ui';
import { errorText } from '../api';

/** Loads data and reloads it on demand or every refreshMs. */
export function useLoad<T>(load: () => Promise<T>, refreshMs = 0) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const reload = useCallback(
    () =>
      load()
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e) => setError(errorText(e))),
    [load]
  );
  useEffect(() => {
    reload();
    if (!refreshMs) {
      return;
    }
    const timer = setInterval(reload, refreshMs);
    return () => clearInterval(timer);
  }, [reload, refreshMs]);
  return { data, error, reload };
}

export function LoadError({ error }: { error: string }) {
  return error ? <Alert title={error} severity="error" /> : null;
}

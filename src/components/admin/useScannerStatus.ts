import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api';

export type ScannerWorkerHealth = 'ok' | 'degraded' | 'error' | 'offline' | 'idle' | 'unconfigured';

export interface ScannerWorkerTelemetry {
  configured: boolean;
  online: boolean;
  health?: ScannerWorkerHealth;
  reason?: string;
  billingIssue?: boolean;
  issue?: string | null;
  loggedLast24h: number;
  worker: {
    worker_id: string;
    status: string;
    feed_label: string;
    last_heartbeat_at: string;
    last_transcript_at: string | null;
    last_incident_at: string | null;
    chunks_processed: number;
    transcripts_count: number;
    incidents_logged: number;
    filtered_out_of_bounds: number;
    last_error: string | null;
  } | null;
}

export interface ScannerStatusState {
  loading: boolean;
  data: ScannerWorkerTelemetry | null;
  recheck: () => void;
}

/**
 * Live police scanner auto-logger telemetry from `GET /api/scanner/ingest`.
 * Used by both Admin → System (health badge + diagnostics) and Ops Center
 * (outage banner when automated ingestion stalls or hits billing errors).
 */
export function useScannerStatus(enabled: boolean, pollMs = 0): ScannerStatusState {
  const [nonce, setNonce] = useState(0);
  const [fetched, setFetched] = useState<{ nonce: number; data: ScannerWorkerTelemetry | null }>({
    nonce: -1,
    data: null,
  });

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    const load = () => {
      apiFetch<ScannerWorkerTelemetry>('/api/scanner/ingest')
        .then((data) => {
          if (!cancelled) setFetched({ nonce, data });
        })
        .catch(() => {
          if (!cancelled) setFetched((prev) => ({ nonce, data: prev.data }));
        });
    };

    load();

    if (!pollMs || pollMs < 15_000) {
      return () => {
        cancelled = true;
      };
    }

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, pollMs);

    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [enabled, nonce, pollMs]);

  const recheck = useCallback(() => setNonce((n) => n + 1), []);

  if (!enabled) return { loading: false, data: null, recheck };
  return {
    loading: fetched.nonce !== nonce,
    data: fetched.data,
    recheck,
  };
}

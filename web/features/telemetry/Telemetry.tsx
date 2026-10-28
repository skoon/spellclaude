'use client';

import { createContext, useCallback, useContext, type ReactNode } from 'react';
import type { TelemetryRecord } from '@/lib/telemetry';

type Draft = TelemetryRecord extends infer R ? (R extends TelemetryRecord ? Omit<R, 'at'> : never) : never;

/**
 * Records playtest measures from anywhere below the provider. The shell wraps
 * only the expedition in one, so practice and component tests record nothing.
 */
const TelemetryContext = createContext<((record: TelemetryRecord) => void) | null>(null);

export function TelemetryProvider({ record, children }: { record: (r: TelemetryRecord) => void; children: ReactNode }) {
  return <TelemetryContext.Provider value={record}>{children}</TelemetryContext.Provider>;
}

export function useTelemetry(): (draft: Draft) => void {
  const record = useContext(TelemetryContext);
  return useCallback((draft: Draft) => record?.({ ...draft, at: new Date().toISOString() } as TelemetryRecord), [record]);
}

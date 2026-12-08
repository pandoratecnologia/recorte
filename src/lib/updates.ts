import { useEffect, useState } from 'react';
import { bridge, type UpdateState } from './platform';

// Estado das atualizações do app de Windows (vem do processo principal do Electron).
// No navegador e em versões antigas do app, `canUpdate` é false e nada aparece.

export const canUpdate = !!bridge?.getUpdateState;

let current: UpdateState | null = null;
const subscribers = new Set<(s: UpdateState) => void>();

function publish(s: UpdateState) {
  current = s;
  for (const fn of subscribers) fn(s);
}

if (canUpdate) {
  bridge!.onUpdateState?.(publish);
  bridge!.getUpdateState!().then(publish).catch(() => {});
}

export function useUpdateState(): UpdateState | null {
  const [s, setS] = useState(current);
  useEffect(() => {
    subscribers.add(setS);
    if (current) setS(current);
    return () => {
      subscribers.delete(setS);
    };
  }, []);
  return s;
}

export async function checkForUpdates(): Promise<UpdateState | null> {
  if (!bridge?.checkForUpdates) return null;
  const s = await bridge.checkForUpdates();
  publish(s);
  return s;
}

export function installUpdate() {
  bridge?.installUpdate?.();
}

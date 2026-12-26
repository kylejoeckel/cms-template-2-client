import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { demoTransport } from '../ble/demo';
import { bleTransport } from '../ble/device';
import { Garage, IDLE } from './garage';
import { locate } from './location';

export const garage = new Garage(AsyncStorage, { ble: bleTransport, demo: demoTransport }, Date.now, locate);
export const useGarage = () => useSyncExternalStore(garage.subscribe, garage.getState, garage.getState);

export function useScooter(id: string) {
  const { scooters, live } = useGarage();
  return { scooter: scooters.find((s) => s.id === id), live: live[id] ?? IDLE };
}

/** Re-renders periodically so readings visibly go stale even when nothing arrives. */
export function useNow(ms = 500) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

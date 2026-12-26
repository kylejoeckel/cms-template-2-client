import type { Scanner, Transport } from './types';

// The browser build exists only to preview the interface with demo scooters.
const MESSAGE = 'Bluetooth needs the phone app. Try the demo here instead.';
export const scanner: Scanner = {
  scan(_onFound, onError) {
    const t = setTimeout(() => onError(MESSAGE), 0);
    return () => clearTimeout(t);
  },
};
export const bleTransport: Transport = { open: () => Promise.reject(new Error(MESSAGE)) };

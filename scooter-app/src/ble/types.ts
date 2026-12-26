export interface Link {
  write(bytes: number[]): Promise<void>;
  close(): void;
}
export interface LinkEvents {
  onData(bytes: number[]): void;
  onClosed(reason: string): void;
  onLog(line: string): void;
}
export interface Found {
  id: string;
  name: string;
  rssi: number | null;
  likely: boolean;
}
export interface Transport {
  open(id: string, events: LinkEvents): Promise<Link>;
}
export interface Scanner {
  /** Returns a function that stops scanning. */
  scan(onFound: (d: Found) => void, onError: (message: string) => void): () => void;
}

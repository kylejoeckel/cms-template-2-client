import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type TextProps } from 'react-native';

export const C = { bg: '#F5F4F8', card: '#FFFFFF', ink: '#1B1928', dim: '#625F72', line: '#E3E1EA', accent: '#5B3FD9', bad: '#B3261E', good: '#0B7A5B' };

export const Title = (p: TextProps) => <Text accessibilityRole="header" {...p} style={[s.title, p.style]} />;
export const Body = (p: TextProps) => <Text {...p} style={[s.body, p.style]} />;
export const Dim = (p: TextProps) => <Text {...p} style={[s.dim, p.style]} />;
export const Card = ({ children }: { children: ReactNode }) => <View style={s.card}>{children}</View>;

export function Button({ label, onPress, disabled, kind = 'main' }: { label: string; onPress(): void; disabled?: boolean; kind?: 'main' | 'quiet' | 'danger' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [s.button, kind === 'main' ? s.main : s.quiet, (pressed || disabled) && { opacity: disabled ? 0.4 : 0.7 }]}
    >
      <Text style={[s.buttonText, { color: kind === 'main' ? '#fff' : kind === 'danger' ? C.bad : C.accent }]}>{label}</Text>
    </Pressable>
  );
}

export const s = StyleSheet.create({
  page: { padding: 16, gap: 14, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 18, gap: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 20, fontWeight: '700', color: C.ink },
  body: { fontSize: 16, lineHeight: 22, color: C.ink },
  dim: { fontSize: 14, lineHeight: 20, color: C.dim },
  big: { fontSize: 40, fontWeight: '700', color: C.ink, fontVariant: ['tabular-nums'] },
  error: { color: C.bad },
  button: { minHeight: 48, borderRadius: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  main: { backgroundColor: C.accent },
  quiet: { backgroundColor: '#EFEDF6' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, fontSize: 16, color: C.ink },
  dot: { width: 14, height: 14, borderRadius: 7 },
});

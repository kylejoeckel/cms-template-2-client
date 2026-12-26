import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { garage } from '../core/store';
import { C } from '../ui/kit';

export default function Layout() {
  useEffect(() => {
    garage.load().then(() => garage.connectAll());
  }, []);
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ contentStyle: { backgroundColor: C.bg }, headerStyle: { backgroundColor: C.bg }, headerShadowVisible: false, headerTintColor: C.ink }}>
        <Stack.Screen name="index" options={{ title: 'Scooters' }} />
        <Stack.Screen name="add" options={{ title: 'Add a scooter', presentation: 'modal' }} />
        <Stack.Screen name="scooter/[id]" options={{ title: '' }} />
      </Stack>
    </>
  );
}

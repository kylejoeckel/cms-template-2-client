import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { scanner } from '../ble/device';
import type { Found } from '../ble/types';
import { garage, useGarage } from '../core/store';
import { Body, Button, Card, Dim, s, Title } from '../ui/kit';

export default function Add() {
  const { scooters } = useGarage();
  const [found, setFound] = useState<Record<string, Found>>({});
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => scanner.scan((d) => setFound((f) => ({ ...f, [d.id]: d })), setError), [attempt]);

  const fresh = Object.values(found)
    .filter((d) => !scooters.some((x) => x.id === d.id))
    .sort((a, b) => (b.rssi ?? -999) - (a.rssi ?? -999));
  const shown = fresh.filter((d) => showAll || d.likely);
  const pick = (d: Found) => {
    garage.add(d.id, d.name);
    garage.connect(d.id);
    router.back();
  };
  return (
    <ScrollView contentContainerStyle={s.page}>
      <Body>Turn the scooter on and hold your phone near it. If you have two, turn on one at a time so you know which is which.</Body>
      {error ? (
        <Card>
          <Body style={s.error}>{error}</Body>
          <Button kind="quiet" label="Try again" onPress={() => { setError(null); setAttempt((n) => n + 1); }} />
        </Card>
      ) : (
        <View style={s.row}>
          <ActivityIndicator />
          <Dim>Looking for scooters…</Dim>
        </View>
      )}
      {shown.map((d) => (
        <Card key={d.id}>
          <View style={s.between}>
            <View style={{ flexShrink: 1 }}>
              <Title>{d.name}</Title>
              {d.rssi !== null && <Dim>{d.rssi > -60 ? 'Very close' : d.rssi > -80 ? 'Nearby' : 'Farther away'}</Dim>}
            </View>
            <Button label="Add" onPress={() => pick(d)} />
          </View>
        </Card>
      ))}
      {!error && !showAll && <Button kind="quiet" label="Don't see it? Show every Bluetooth device" onPress={() => setShowAll(true)} />}
    </ScrollView>
  );
}

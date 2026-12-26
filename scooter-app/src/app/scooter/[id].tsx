import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { askForLocation } from '../../core/location';
import { MAX_LIMIT_KMH } from '../../core/protocol';
import { whyNotControl, whyNotWhileMoving } from '../../core/safety';
import { garage, useNow, useScooter } from '../../core/store';
import type { Sighting } from '../../core/garage';
import { toKmh, toMph } from '../../core/units';
import { ago, speedText, statusText } from '../../ui/format';
import { Body, Button, Card, Dim, s, Title } from '../../ui/kit';

function openMap({ latitude, longitude }: Sighting) {
  const at = `${latitude},${longitude}`;
  Linking.openURL(Platform.OS === 'android' ? `geo:${at}?q=${at}` : `https://maps.apple.com/?ll=${at}&q=${at}`).catch(() => {});
}

export default function Scooter() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { scooter, live } = useScooter(id);
  const now = useNow();
  const [showLog, setShowLog] = useState(false);
  const [locationNote, setLocationNote] = useState<string | null>(null);
  if (!scooter) return null;

  const safety = garage.safety(id);
  const noControl = whyNotControl(safety);
  const notStopped = whyNotWhileMoving(safety, now);
  const connected = live.status === 'connected';
  // Until the scooter reports its own ceiling, offer only modest speeds.
  const ceiling = Math.min(live.limitCeilingKmh ?? 25, MAX_LIMIT_KMH);
  const limits = [4, 6, 8, 10, 12, 15, 18, 20].filter((mph) => Math.round(toKmh(mph)) <= ceiling);

  const remove = () => {
    const go = () => {
      router.back();
      garage.remove(id);
    };
    if (Platform.OS === 'web') return go();
    Alert.alert(`Remove ${scooter.name}?`, 'This only removes it from the app. The scooter keeps its current settings.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: go },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={s.page} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: scooter.name }} />
      <Card>
        <Dim>{statusText(live)}</Dim>
        {connected && (
          <View style={[s.row, { gap: 36 }]}>
            <View><Text style={s.big}>{live.battery ?? '–'}%</Text><Dim>Battery{live.volts ? `, ${live.volts.toFixed(1)} V` : ''}</Dim></View>
            <View><Text style={s.big}>{speedText(live, scooter, now)}</Text><Dim>mph</Dim></View>
          </View>
        )}
        {connected && live.speedAt === null && <Dim>Waiting for readings. If none arrive, this model may need more support.</Dim>}
        {live.busy && <Body accessibilityLiveRegion="polite">{live.busy}</Body>}
        {live.notice && <Body accessibilityLiveRegion="polite">{live.notice}</Body>}
        {live.error && <Body accessibilityLiveRegion="polite" style={s.error}>{live.error}</Body>}
        {live.status === 'off' && <Button label="Connect" onPress={() => garage.connect(id)} />}
        {live.status === 'connecting' && <Button kind="quiet" label="Cancel" onPress={() => garage.disconnect(id)} />}
      </Card>

      {connected && !scooter.verified && (
        <Card>
          <Title>Check the speed first</Title>
          <Body>Controls stay off until you know this app reads the scooter correctly. Have an adult walk or ride it slowly, and compare the speed here with the scooter's display.</Body>
          {live.peakRaw === 0 ? (
            <Dim>Waiting for the scooter to move…</Dim>
          ) : (
            <>
              <Dim>Fastest since connecting: {toMph(live.peakRaw * scooter.speedScale).toFixed(1)} mph</Dim>
              <Button label="The speeds match" onPress={() => garage.update(id, { verified: true })} />
              <Button
                kind="quiet"
                label={scooter.speedScale === 0.01 ? 'Shows 10 times too low' : 'Shows 10 times too high'}
                onPress={() => garage.update(id, { speedScale: scooter.speedScale === 0.01 ? 0.1 : 0.01 })}
              />
              <Dim>If it's wrong in some other way, leave controls off and share the diagnostics below.</Dim>
            </>
          )}
        </Card>
      )}

      {connected && scooter.verified && (
        <>
          <Card>
            <Title>Lock</Title>
            {live.locked !== true && <Button label="Lock" disabled={!!notStopped || !!live.busy} onPress={() => garage.setLocked(id, true)} />}
            {live.locked !== false && <Button label="Unlock" disabled={!!noControl || !!live.busy} onPress={() => garage.setLocked(id, false)} />}
            <Dim>{live.locked !== true && notStopped ? notStopped : 'This may not hold while the scooter is off. Use a physical lock too.'}</Dim>
          </Card>
          <Card>
            <Title>Speed limit</Title>
            <Body>{live.limitKmh === null ? 'Choose a limit to see what the scooter accepts.' : `Set to about ${Math.round(toMph(live.limitKmh))} mph`}</Body>
            <View style={[s.row, { flexWrap: 'wrap' }]}>
              {limits.map((mph) => (
                <Button key={mph} kind="quiet" label={`${mph} mph`} disabled={!!notStopped || !!live.busy} onPress={() => garage.setSpeedLimit(id, Math.round(toKmh(mph)))} />
              ))}
            </View>
            <Dim>{notStopped ?? 'This may apply only to the fastest riding mode. Test it yourself before your child rides.'}</Dim>
          </Card>
        </>
      )}

      <Card>
        <Title>Last in range</Title>
        {scooter.lastSeen ? (
          <>
            <Body>
              {ago(scooter.lastSeen.at, now)}
              {scooter.lastSeen.accuracyM ? `, within about ${Math.max(10, Math.round(scooter.lastSeen.accuracyM * 3.281))} feet of your phone's position` : ''}
            </Body>
            <Button kind="quiet" label="Open in Maps" onPress={() => openMap(scooter.lastSeen!)} />
          </>
        ) : (
          <Body>No place saved yet.</Body>
        )}
        <Button
          kind="quiet"
          label="Allow location"
          onPress={async () => setLocationNote((await askForLocation()) ? 'Location is on. A place is saved while the app is open and connected.' : 'Location is off. You can allow it in your phone settings.')}
        />
        {locationNote && <Body>{locationNote}</Body>}
        <Dim>This is where your phone was when it last heard the scooter, not live tracking. To find a scooter that is off or has been moved, hide a separate tracker on it. Places stay on this phone.</Dim>
      </Card>

      <Card>
        <Title>Name</Title>
        <TextInput
          key={id}
          accessibilityLabel="Scooter name"
          style={s.input}
          defaultValue={scooter.name}
          maxLength={30}
          returnKeyType="done"
          onEndEditing={(e) => e.nativeEvent.text.trim() && garage.update(id, { name: e.nativeEvent.text.trim() })}
        />
        {connected && <Button kind="quiet" label="Disconnect" onPress={() => garage.disconnect(id)} />}
        <Button kind="danger" label="Remove scooter" onPress={remove} />
      </Card>

      <Card>
        <Button kind="quiet" label={showLog ? 'Hide diagnostics' : 'Show diagnostics'} onPress={() => setShowLog(!showLog)} />
        {showLog && (
          <>
            <Button kind="quiet" label="Share diagnostics" onPress={() => void Share.share({ message: live.log.join('\n') || 'No messages yet.' }).catch(() => {})} />
            <Text selectable style={{ fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace', fontSize: 11 }}>{live.log.slice(-30).join('\n') || 'No messages yet.'}</Text>
          </>
        )}
      </Card>
    </ScrollView>
  );
}

import { router } from 'expo-router';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { garage, useGarage, useNow } from '../core/store';
import { ago, speedText, statusText } from '../ui/format';
import { Body, Button, Card, Dim, s, Title } from '../ui/kit';

export default function Home() {
  const { loaded, scooters, live } = useGarage();
  const now = useNow();
  if (!loaded) return null;
  const demo = () => {
    garage.add('demo-1', 'Demo scooter 1', true);
    garage.add('demo-2', 'Demo scooter 2', true);
    garage.connectAll();
  };
  return (
    <ScrollView contentContainerStyle={s.page}>
      {scooters.length === 0 && (
        <Card>
          <Title>Add your first scooter</Title>
          <Body>Turn the scooter on, keep it nearby, and close any other app that connects to it.</Body>
          <Button label="Add a scooter" onPress={() => router.push('/add')} />
          <Button kind="quiet" label="Try it with demo scooters" onPress={demo} />
        </Card>
      )}
      {scooters.map((sc) => {
        const l = live[sc.id] ?? garage.live(sc.id);
        return (
          <Card key={sc.id}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${sc.name}`} onPress={() => router.push({ pathname: '/scooter/[id]', params: { id: sc.id } })} style={{ gap: 12 }}>
              <View style={s.between}>
                <View style={[s.row, { flexShrink: 1 }]}>
                  <View style={[s.dot, { backgroundColor: sc.color }]} />
                  <Title style={{ flexShrink: 1 }}>{sc.name}</Title>
                </View>
                <Dim>Details ›</Dim>
              </View>
              <Dim>{statusText(l)}</Dim>
              {l.status === 'connected' && (
                <View style={[s.row, { gap: 36 }]}>
                  <View>
                    <Text style={s.big}>{l.battery ?? '–'}%</Text>
                    <Dim>Battery</Dim>
                  </View>
                  <View>
                    <Text style={s.big}>{speedText(l, sc, now)}</Text>
                    <Dim>mph{sc.verified ? '' : ' (not checked)'}</Dim>
                  </View>
                </View>
              )}
              {l.status === 'off' && sc.lastSeen && <Dim>Last in range {ago(sc.lastSeen.at, now)}</Dim>}
            </Pressable>
            {l.error && <Body style={s.error}>{l.error}</Body>}
            {l.status === 'off' && <Button kind="quiet" label="Connect" onPress={() => garage.connect(sc.id)} />}
          </Card>
        );
      })}
      {scooters.length > 0 && <Button label="Add a scooter" onPress={() => router.push('/add')} />}
    </ScrollView>
  );
}

import * as Location from 'expo-location';

/** Reads the phone's position only if already allowed. Permission is requested from the scooter screen. */
export async function locate() {
  const { granted } = await Location.getForegroundPermissionsAsync();
  if (!granted) return null;
  const { coords } = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
  return { latitude: coords.latitude, longitude: coords.longitude, accuracyM: coords.accuracy };
}

export async function askForLocation(): Promise<boolean> {
  return (await Location.requestForegroundPermissionsAsync()).granted;
}

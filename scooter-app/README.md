# Scooter Garage (working title)

Phone app (Expo / React Native) for managing several Bluetooth scooters at once. Self-contained: it shares nothing with the website template in the parent folder and can be moved to its own repository.

**Not yet tested on a real scooter.** The message format comes from public notes on related scooters (Bluetooth service `FEE0` or `FFF0`).

## Run on an iPhone (Mac with Xcode)

    npm install
    npx expo run:ios --device

Expo Go will not work because the app uses native Bluetooth. `npm run web` previews the interface with demo scooters only.

    npm test
    npm run typecheck

## Layout

- `src/core/protocol.ts`: message encoding and decoding
- `src/core/safety.ts`: rules for when a command may be sent
- `src/core/garage.ts`: saved scooters, one independent connection each
- `src/ble/`: real Bluetooth, plus the demo scooter
- `src/app/`: screens

## Safety rules to keep

- Controls stay off until an adult has compared the speed reading with the scooter's display.
- Locking and speed-limit changes need two seconds of current, unbroken zero-speed readings.
- Commands are sent once and count as done only when the scooter confirms.
- Do not add settings that get around the scooter's built-in maximum speed.

## Before the App Store

- Confirm it works on real scooters
- Choose the final name and icon, and the bundle ID in `app.json` (it cannot change after the first release)
- Avoid scooter brand names in the app's name or icon
- Publish a privacy policy page

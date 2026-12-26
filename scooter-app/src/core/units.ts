const KM_PER_MILE = 1.609344;
export const toMph = (kmh: number) => kmh / KM_PER_MILE;
export const toKmh = (mph: number) => mph * KM_PER_MILE;

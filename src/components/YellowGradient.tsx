import { View } from 'react-native';

/*
 * A yellow gradient built from plain Views, so it needs no extra package.
 * Fills its parent (put it inside a view with overflow: 'hidden' and a border radius).
 */

const STOPS = [
  [254, 243, 199], // #FEF3C7 light
  [252, 211, 77], // #FCD34D
  [245, 158, 11], // #F59E0B deep
];
const DARK_STOPS = [
  [120, 53, 15], // #78350F
  [180, 83, 9], // #B45309
  [245, 158, 11], // #F59E0B
];

const STRIPS = 24;

const mix = (stops: number[][], t: number) => {
  const pos = t * (stops.length - 1);
  const i = Math.min(Math.floor(pos), stops.length - 2);
  const f = pos - i;
  const a = stops[i];
  const b = stops[i + 1];
  const c = a.map((v, k) => Math.round(v + (b[k] - v) * f));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

export default function YellowGradient({ dark = false }: { dark?: boolean }) {
  const stops = dark ? DARK_STOPS : STOPS;
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row' }}
    >
      {Array.from({ length: STRIPS }).map((_, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: mix(stops, i / (STRIPS - 1)) }} />
      ))}
    </View>
  );
}
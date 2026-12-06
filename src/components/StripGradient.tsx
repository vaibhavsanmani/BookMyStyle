import { View } from 'react-native';

// Dependency-free vertical/diagonal-ish gradient made of thin strips (no expo-linear-gradient needed).
function hexToRgb(h: string) {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export default function StripGradient({
  from,
  to,
  steps = 24,
  horizontal = true,
}: {
  from: string;
  to: string;
  steps?: number;
  horizontal?: boolean;
}) {
  const a = hexToRgb(from);
  const b = hexToRgb(to);
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: horizontal ? 'row' : 'column' }}
    >
      {Array.from({ length: steps }).map((_, i) => {
        const t = i / (steps - 1);
        const c = a.map((v, k) => Math.round(v + (b[k] - v) * t));
        return <View key={i} style={{ flex: 1, backgroundColor: `rgb(${c[0]},${c[1]},${c[2]})` }} />;
      })}
    </View>
  );
}
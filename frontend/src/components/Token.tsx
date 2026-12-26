/** The queue token, drawn as the paper ticket patients already know. */
import { StyleSheet, Text, View } from 'react-native';

import { color, font } from '@/theme';

export function Token({ value, size = 'md', active, behind = color.surface }: { value: string; size?: 'md' | 'xl'; active?: boolean; behind?: string }) {
  const big = size === 'xl';
  const h = big ? 120 : 46;
  const notch = big ? 22 : 12;
  const bg = active ? color.teal : color.blueSoft;
  return (
    <View accessibilityLabel={`Token ${value}`} style={{ height: h, minWidth: big ? 180 : 64, backgroundColor: bg, borderRadius: big ? 10 : 5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: big ? 34 : 14 }}>
      <View style={[s.notch, { width: notch, height: notch, borderRadius: notch / 2, left: -notch / 2, top: (h - notch) / 2, backgroundColor: behind }]} />
      <View style={[s.notch, { width: notch, height: notch, borderRadius: notch / 2, right: -notch / 2, top: (h - notch) / 2, backgroundColor: behind }]} />
      <Text style={{ fontFamily: font.bold, fontSize: big ? 64 : 20, lineHeight: big ? 72 : 26, color: active ? '#FFFFFF' : color.blue }}>{value}</Text>
    </View>
  );
}
const s = StyleSheet.create({ notch: { position: 'absolute' } });

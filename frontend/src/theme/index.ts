/** Design tokens. Atkinson Hyperlegible keeps 0/O and 1/l/I distinct, which matters in doses and phone numbers. */
import { Platform, type ViewStyle } from 'react-native';

export const color = {
  bg: '#F2F6F8',
  surface: '#FFFFFF',
  sunken: '#EAF0F3',
  ink: '#12303F',
  inkSoft: '#47616F',
  line: '#D3DEE4',
  deep: '#0F3347',
  deepLine: '#28495C',
  onDeep: '#FFFFFF',
  onDeepSoft: '#B9CEDA',
  blue: '#1B5E9E',
  bluePressed: '#154B7F',
  blueSoft: '#E3EEF7',
  teal: '#0B746F',
  tealSoft: '#DCF0EE',
  amber: '#835300',
  amberSoft: '#FAEFD6',
  red: '#A62F27',
  redSoft: '#FBE8E6',
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
/** Controls are squarer than sheets; tickets have their own notched shape. */
export const radius = { control: 6, panel: 10, sheet: 14 } as const;

export const font = {
  regular: 'AHN-Regular',
  medium: 'AHN-Medium',
  semibold: 'AHN-SemiBold',
  bold: 'AHN-Bold',
} as const;

export const type = {
  display: { fontFamily: font.bold, fontSize: 28, lineHeight: 34 },
  title: { fontFamily: font.bold, fontSize: 20, lineHeight: 26 },
  heading: { fontFamily: font.semibold, fontSize: 17, lineHeight: 23 },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: font.semibold, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: font.regular, fontSize: 14, lineHeight: 20 },
  label: { fontFamily: font.medium, fontSize: 14, lineHeight: 20 },
} as const;

export const TOUCH = 44;
export const WIDE = 900;

export const focusRing: ViewStyle =
  Platform.OS === 'web' ? ({ outlineColor: color.blue, outlineOffset: 2 } as ViewStyle) : {};

import { AtkinsonHyperlegibleNext_400Regular } from '@expo-google-fonts/atkinson-hyperlegible-next/400Regular';
import { AtkinsonHyperlegibleNext_500Medium } from '@expo-google-fonts/atkinson-hyperlegible-next/500Medium';
import { AtkinsonHyperlegibleNext_600SemiBold } from '@expo-google-fonts/atkinson-hyperlegible-next/600SemiBold';
import { AtkinsonHyperlegibleNext_700Bold } from '@expo-google-fonts/atkinson-hyperlegible-next/700Bold';
import { useFonts } from 'expo-font';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { OverlayProvider } from '@/components/Overlay';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ClinicProvider } from '@/context/ClinicContext';
import { AppNavigator } from '@/navigation/AppNavigator';
import { ChangePasswordScreen, LockScreen, LoginScreen, OfflineScreen, SetupScreen } from '@/screens/AuthScreens';
import { color } from '@/theme';

function Root() {
  const { status, session, locked } = useAuth();
  if (status === 'loading') {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: color.deep }}><ActivityIndicator size="large" color="#FFFFFF" accessibilityLabel="Loading" /></View>;
  }
  if (status === 'offline') return <OfflineScreen />;
  if (status === 'setup') return <SetupScreen />;
  if (!session) return <LoginScreen />;
  if (session.user.must_change_password) return <ChangePasswordScreen />;
  if (locked) return <LockScreen />;
  return <ClinicProvider clinic={session.clinic}><AppNavigator key={session.user.id} /></ClinicProvider>;
}

export default function App() {
  const [ready, failed] = useFonts({
    'AHN-Regular': AtkinsonHyperlegibleNext_400Regular,
    'AHN-Medium': AtkinsonHyperlegibleNext_500Medium,
    'AHN-SemiBold': AtkinsonHyperlegibleNext_600SemiBold,
    'AHN-Bold': AtkinsonHyperlegibleNext_700Bold,
  });
  if (!ready && !failed) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <OverlayProvider><AuthProvider><Root /></AuthProvider></OverlayProvider>
    </SafeAreaProvider>
  );
}

/**
 * Holds the session token only. Clinical records are never written to the device.
 * Phones use the system keychain. Browsers have no equivalent, so the token goes to
 * localStorage and the server ends the session after SESSION_HOURS.
 */
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const web = Platform.OS === 'web';

export async function getItem(key: string): Promise<string | null> {
  try {
    return web ? window.localStorage.getItem(key) : await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}
export async function setItem(key: string, value: string | null): Promise<void> {
  try {
    if (web) {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } else if (value === null) await SecureStore.deleteItemAsync(key);
    else await SecureStore.setItemAsync(key, value);
  } catch {
    // Private windows can refuse storage; the session then lasts until the tab closes.
  }
}

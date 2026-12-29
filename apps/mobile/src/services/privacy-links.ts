import { Linking } from 'react-native';
import { PUBLIC_PRIVACY_POLICY_URL } from '@calos/shared';

/**
 * Open the public HTTPS privacy policy webpage in the device browser.
 * Calls `Linking.openURL` directly (avoiding Android 11+ `canOpenURL` false negatives)
 * and returns false on failure so callers can show a user-friendly alert without crashing.
 */
export async function openPublicPrivacyPolicy(): Promise<boolean> {
  try {
    await Linking.openURL(PUBLIC_PRIVACY_POLICY_URL);
    return true;
  } catch {
    return false;
  }
}

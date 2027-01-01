import AsyncStorage from "@react-native-async-storage/async-storage";

const DEVICE = "syncmenu.tap.device";
const SESSION = "syncmenu.tap.session";
const STAFF = "syncmenu.tap.staff";

export interface SavedStaff {
  name: string;
}

export async function readDevice(): Promise<string | null> {
  return AsyncStorage.getItem(DEVICE);
}

export async function writeDevice(token: string | null) {
  if (token) await AsyncStorage.setItem(DEVICE, token);
  else await AsyncStorage.removeItem(DEVICE);
}

export async function readSession(): Promise<{ token: string; staff: SavedStaff } | null> {
  const token = await AsyncStorage.getItem(SESSION);
  const name = await AsyncStorage.getItem(STAFF);
  if (!token) return null;
  return { token, staff: { name: name ?? "Staff" } };
}

export async function writeSession(session: { token: string; staff: SavedStaff } | null) {
  if (!session) {
    await AsyncStorage.multiRemove([SESSION, STAFF]);
    return;
  }
  await AsyncStorage.multiSet([
    [SESSION, session.token],
    [STAFF, session.staff.name],
  ]);
}

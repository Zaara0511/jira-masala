import { AppwriteEmulator } from "../emulator/appwrite-emulator";

/** The single emulator instance shared by the setup file and the tests. */
export const emulator = new AppwriteEmulator();

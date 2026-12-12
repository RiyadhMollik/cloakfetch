import { createCloakClient, obfuscate } from "cloakfetch/client";
import type { actions } from "../server/actions"; // type-only import

export const secureFetch = createCloakClient<typeof actions>({
  codec: obfuscate(import.meta.env.VITE_CLOAK_KEY || "change-this-string"),
});

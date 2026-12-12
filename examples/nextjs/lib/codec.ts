import { obfuscate } from "cloakfetch/client";

export const codec = obfuscate(process.env.NEXT_PUBLIC_CLOAK_KEY || "change-this-string");

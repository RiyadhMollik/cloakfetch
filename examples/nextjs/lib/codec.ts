import { secureCodec } from "cloakfetch/client";

export const codec = secureCodec(process.env.NEXT_PUBLIC_CLOAK_KEY || "change-this-string");

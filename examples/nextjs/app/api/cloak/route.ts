import { createCloakRoute } from "cloakfetch/next";
import { actions } from "@/lib/actions";
import { codec } from "@/lib/codec";

export const { POST } = createCloakRoute({
  actions,
  codec,
  rateLimit: { max: 60, windowMs: 60_000 },
});

"use server";

import { headers } from "next/headers";
import { createCloakActionHandler } from "cloakfetch/next";
import { actions } from "@/lib/actions";
import { codec } from "@/lib/codec";

const handle = createCloakActionHandler({ actions, codec, rateLimit: { max: 60, trustProxy: true } });

/** One Server Action for every interactive call. Shows up as a POST to the page URL, not an /api URL. */
export async function cloakAction(payload: unknown) {
  return handle(payload, await headers());
}

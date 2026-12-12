import { createCloakClient } from "cloakfetch/client";
import type { actions } from "./actions"; // type-only: no server code in the bundle
import { codec } from "./codec";

export const secureFetch = createCloakClient<typeof actions>({ codec });

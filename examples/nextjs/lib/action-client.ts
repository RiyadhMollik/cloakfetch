import { createCloakActionClient } from "cloakfetch/client";
import { cloakAction } from "@/app/cloak-action";
import type { actions } from "./actions"; // type-only
import { codec } from "./codec";

export const secureAction = createCloakActionClient<typeof actions>(cloakAction, { codec });

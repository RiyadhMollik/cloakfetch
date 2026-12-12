import "server-only";
import { createCloakServer } from "cloakfetch/next";
import { actions } from "./actions";

/** Use in Server Components: data is rendered into the HTML, no browser request. */
export const cloak = createCloakServer(actions);

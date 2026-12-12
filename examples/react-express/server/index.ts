import express from "express";
import { cloakMiddleware, secureCodec } from "cloakfetch/server";
import { actions } from "./actions";

const app = express();
app.post(
  "/api/cloak",
  cloakMiddleware({
    actions,
    codec: secureCodec(process.env.CLOAK_KEY || "change-this-string"),
    rateLimit: { max: 60 },
  }),
);

const port = Number(process.env.PORT) || 3001;
app.listen(port, () => console.log(`cloakfetch proxy on http://localhost:${port}`));

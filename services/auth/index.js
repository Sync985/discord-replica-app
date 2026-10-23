import "../common/env.js";
import { startService } from "../common/start.js";
import router from "./routes.js";

// console.log(router)

startService({
  router,
  port: Number(process.env.PORT_AUTH ?? process.env.PORT_SQL ?? 3000),
  host: "0.0.0.0",
}).catch((error) => {
  console.error("Auth service failed to start:", error);
  process.exitCode = 1;
});

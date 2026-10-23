import "../common/env.js";
import { startService } from "../common/start.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_ROLE ?? 3004),
  mongo: true,
}).catch((error) => {
  console.error("Role service failed to start:", error);
  process.exitCode = 1;
});

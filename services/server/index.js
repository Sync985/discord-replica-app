import "../common/env.js";
import { startService } from "../common/start.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_SERVER ?? 3002),
  mongo: true,
}).catch((error) => {
  console.error("Server service failed to start:", error);
  process.exitCode = 1;
});

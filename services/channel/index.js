import "../common/env.js";
import { startService } from "../common/start.js";
import router from "./routes.js";

startService({
  router,
  port: Number(process.env.PORT_CHANNEL ?? 3003),
  mongo: true,
}).catch((error) => {
  console.error("Channel service failed to start:", error);
  process.exitCode = 1;
});

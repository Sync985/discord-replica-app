import "./env.js";
import mongoose from "mongoose";
import { connectMongo } from "../connection/config.js";
import { createApp } from "./http.js";

export async function startService({
  router,
  port,
  mongo,
  socketIo = false,
  jsonLimit = "1mb",
  initialize,
  configureServer,
}) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid service port: ${port}`);
  }

  try {
    if (mongo) {
      await connectMongo();
    }
  } catch (error) {
    if (mongo) {
      try {
        await mongoose.disconnect();
      } catch (disconnectError) {
        console.error("Failed to disconnect MongoDB after startup failure:", disconnectError);
      }
    }
    throw error;
  }

  let stopServices;
  let stopServer;
  let serviceContext;
  let server;

  try {
    if (initialize) {
      const initialized = await initialize();
      if (typeof initialized === "function") {
        stopServices = initialized;
      } else if (initialized) {
        stopServices = initialized.stop;
        serviceContext = initialized.context;
      }
    }
    server = createApp(router, { socketIo, jsonLimit });
    if (configureServer) {
      stopServer = await configureServer(server, serviceContext);
    }
    server.listen(port, "0.0.0.0", () => {
      console.log(`${router.serviceName} service listening on port ${port}`);
    });
  } catch (error) {
    if (stopServer) {
      await stopServer();
    }
    if (server?.io) {
      server.io.close();
    }
    if (stopServices) {
      await stopServices();
    }
    if (mongo) {
      await mongoose.disconnect();
    }
    throw error;
  }

  let shutdownPromise;
  const shutdown = () => {
    if (!shutdownPromise) {
      shutdownPromise = (async () => {
        if (server.io) {
          await new Promise((resolve) => server.io.close(resolve));
        } else {
          await new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
          });
        }
        if (stopServer) {
          await stopServer();
        }
        if (stopServices) {
          await stopServices();
        }
        if (mongo) {
          await mongoose.disconnect();
        }
      })();
    }
    return shutdownPromise;
  };

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      shutdown().catch((error) => {
        console.error(`Failed to shut down ${router.serviceName} service:`, error);
        process.exitCode = 1;
      });
    });
  }

  return server;
}

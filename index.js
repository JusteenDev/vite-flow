import path from "path";
import fs from "fs";
import serveStatic from "serve-static";
import { fileURLToPath } from "url";
import { Server as SocketIOServer } from "socket.io";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const COLORS = {
  cyan: "\x1b[36m",
  yellow: "\x1b[33m",
  red: "\x1b[31m",
  reset: "\x1b[0m",
};

function log(...args) {
  const now = new Date();
  const time = now.toLocaleTimeString("en-PH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const timestamp = `${COLORS.cyan}${time}${COLORS.reset}`;
  const tag = `${COLORS.yellow}[flow]${COLORS.reset}`;
  console.log(`${timestamp} ${tag}`, ...args);
}

function logError(...args) {
  const now = new Date();
  const time = now.toLocaleTimeString("en-PH", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  const timestamp = `${COLORS.cyan}${time}${COLORS.reset}`;
  const tag = `${COLORS.red}[flow]${COLORS.reset}`;
  console.error(`${timestamp} ${tag}`, ...args);
}

function parseImports(content) {
  const importRegex = /import\s+[^'"]*['"](.+)['"]/g;
  const imports = [];
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

function generateTrace(projectRoot) {
  const srcDir = path.join(projectRoot, "src");
  const nodes = new Set();
  const edges = [];

  const walk = (dir) => {
    for (const file of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, file);
      if (fs.statSync(fullPath).isDirectory()) {
        walk(fullPath);
      } else if (/\.(jsx?|tsx?)$/.test(file)) {
        const relativePath = path.relative(srcDir, fullPath);
        const id = relativePath.replace(/\\/g, "/");
        nodes.add(id);

        const content = fs.readFileSync(fullPath, "utf-8");
        const imports = parseImports(content);
        for (const imported of imports) {
          if (imported.startsWith(".")) {
            let importedPath = path
              .normalize(path.join(path.dirname(id), imported))
              .replace(/\\/g, "/");
            let exists = false;
            let resolvedPath = importedPath;
            if (/\.(js|jsx|ts|tsx)$/.test(importedPath)) {
              exists = fs.existsSync(path.join(srcDir, importedPath));
            } else {
              const exts = [".js", ".jsx", ".ts", ".tsx"];
              for (const ext of exts) {
                const testPath = importedPath + ext;
                if (fs.existsSync(path.join(srcDir, testPath))) {
                  exists = true;
                  resolvedPath = testPath;
                  break;
                }
              }
            }
            if (exists) {
              edges.push({ from: id, to: resolvedPath });
              nodes.add(resolvedPath);
            }
          }
        }
      }
    }
  };

  walk(srcDir);

  const steps = [...nodes].map((id) => ({
    id,
    label: id.split("/").pop(),
    next: edges.filter((edge) => edge.from === id).map((edge) => edge.to),
  }));

  return {
    updated: new Date().toISOString(),
    steps,
  };
}

export default function flowPlugin() {
  let currentTrace = {};
  let serverRoot = "";
  let io = null;
  const uiDistPath = path.resolve(__dirname, "ui/dist");

  function loadTrace() {
    try {
      const trace = generateTrace(serverRoot);
      currentTrace = trace;
      log("Trace generated from src/");
      if (io) {
        io.emit("flow:traceUpdate", currentTrace);
      }
    } catch (err) {
      logError("Error generating trace:", err);
      currentTrace = { error: "Failed to generate trace" };
    }
  }

  return {
    name: "flow",

    configResolved(config) {
      serverRoot = config.root;
    },

    configureServer(server) {
      // Initialize socket.io
      const httpServer = server.httpServer;
      if (httpServer) {
        io = new SocketIOServer(httpServer, {
          path: "/__flow/socket.io",
          cors: {
            origin: "*", // Allow all origins — for dev only
            methods: ["GET", "POST"],
          },
        });

        io.on("connection", (socket) => {
          socket.emit("flow:traceUpdate", currentTrace);
        });

        // Log UI URL after server is listening
        httpServer.on("listening", () => {
          const info = httpServer.address();
          let address, port;
          if (typeof info === "string") {
            address = info;
            port = 0;
          } else if (info) {
            address = info.address;
            port = info.port;
          } else {
            address = "localhost";
            port = server.config.server.port || 5173;
          }
          const protocol = server.config.server.https ? "https" : "http";
          let host = address;
          if (host === "::" || host === "0.0.0.0") host = "localhost";
          const url = `${protocol}://localhost:${port}`;
          log(
            `flow UI is available at ${COLORS.cyan}${url}/__flow/${COLORS.reset}`
          );
        });
      }

      // Initial load
      loadTrace();

      // Watch changes
      const watchPath = path.join(serverRoot, "src");
      fs.watch(watchPath, { recursive: true }, () => {
        loadTrace();
      });

      // Serve API for UI
      server.middlewares.use("/api/trace", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(currentTrace));
      });

      // Serve built UI from dist/
      server.middlewares.use(
        "/__flow/",
        serveStatic(uiDistPath, {
          index: ["index.html"],
        })
      );
    },
  };
}

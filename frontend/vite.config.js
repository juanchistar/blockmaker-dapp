import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";

function contractEnvSyncPlugin() {
  return {
    name: "contract-env-sync",
    configureServer(server) {
      server.middlewares.use("/api/contract-address", (req, res) => {
        const envPath = path.resolve(process.cwd(), ".env");
        const deployedJsonPath = path.resolve(process.cwd(), "deployed-contract.json");

        if (req.method === "GET") {
          let address = "0x0000000000000000000000000000000000000000";
          if (fs.existsSync(deployedJsonPath)) {
            try {
              const data = JSON.parse(fs.readFileSync(deployedJsonPath, "utf8"));
              if (data.address) address = data.address;
            } catch {}
          }
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ address }));
          return;
        }

        if (req.method === "POST") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk.toString();
          });
          req.on("end", () => {
            try {
              const { address, txHash, deployer } = JSON.parse(body || "{}");
              if (address && address.startsWith("0x") && address.length === 42) {
                fs.writeFileSync(
                  deployedJsonPath,
                  JSON.stringify(
                    {
                      address,
                      txHash: txHash || "",
                      deployer: deployer || "",
                      network: "Soneium Minato Testnet (1946)",
                      deployedAt: new Date().toISOString(),
                    },
                    null,
                    2
                  ),
                  "utf8"
                );

                if (fs.existsSync(envPath)) {
                  let envContent = fs.readFileSync(envPath, "utf8");
                  if (envContent.includes("VITE_CONTRACT_ADDRESS=")) {
                    envContent = envContent.replace(
                      /VITE_CONTRACT_ADDRESS=.*/g,
                      `VITE_CONTRACT_ADDRESS=${address}`
                    );
                  } else {
                    envContent += `\nVITE_CONTRACT_ADDRESS=${address}\n`;
                  }
                  fs.writeFileSync(envPath, envContent, "utf8");
                }
              }
              res.setHeader("Content-Type", "application/json");
              res.end(JSON.stringify({ ok: true, address }));
            } catch (err) {
              res.statusCode = 500;
              res.end(JSON.stringify({ ok: false, error: err.message }));
            }
          });
          return;
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), contractEnvSyncPlugin()],
  server: {
    port: 5173,
    host: true,
  },
});

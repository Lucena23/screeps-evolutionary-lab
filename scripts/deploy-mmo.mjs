import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const sourceFile = path.resolve("dist/main.js");
if (!fs.existsSync(sourceFile)) {
  console.error(
    "[deploy:mmo] Erro: dist/main.js nao encontrado. Rode 'npm run build' antes.",
  );
  process.exit(1);
}

const defaultMmoDir = path.join(
  process.env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"),
  "Screeps",
  "scripts",
  "screeps.com",
  "default",
);

const targetDir = process.env.SCREEPS_LOCAL_SCRIPTS_DIR?.trim() || defaultMmoDir;
if (!fs.existsSync(targetDir)) {
  console.error(
    `[deploy:mmo] Pasta do cliente Screeps nao encontrada: ${targetDir}`,
  );
  console.error(
    "[deploy:mmo] Abra o cliente Screeps (Script -> Open local folder) ou defina SCREEPS_LOCAL_SCRIPTS_DIR.",
  );
  process.exit(1);
}

const targetFile = path.join(targetDir, "main.js");
fs.copyFileSync(sourceFile, targetFile);

const stat = fs.statSync(targetFile);
console.log(
  `[deploy:mmo] OK! dist/main.js (${stat.size} bytes) copiado para: ${targetFile}`,
);
console.log(
  "[deploy:mmo] O cliente Screeps sincroniza a pasta local automaticamente (ou clique no ✓ se o editor estiver aberto).",
);

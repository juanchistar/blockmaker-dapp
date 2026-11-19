const hre = require("hardhat");

async function main() {
  const signers = await hre.ethers.getSigners();
  if (!signers || signers.length === 0) {
    console.error(
      "\n[ERROR] No se encontró ninguna cuenta configurada para Soneium Minato.\n" +
        "Por favor, agrega tu PRIVATE_KEY en el archivo /contracts/.env:\n" +
        "PRIVATE_KEY=tu_clave_privada_de_metamask\n"
    );
    process.exit(1);
  }

  const [deployer] = signers;
  const balance = await hre.ethers.provider.getBalance(deployer.address);
  console.log("\n==================================================");
  console.log("Desplegando DesignRegistry3D en Soneium Minato Testnet");
  console.log("Cuenta Tesorería / Deployer:", deployer.address);
  console.log("Saldo ETH:", hre.ethers.formatEther(balance), "ETH");
  console.log("==================================================\n");

  const DesignRegistry3D = await hre.ethers.getContractFactory("DesignRegistry3D");
  const contract = await DesignRegistry3D.deploy();
  console.log("Esperando confirmación de la transacción de despliegue...");
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log("\n✅ Contrato DesignRegistry3D desplegado exitosamente!");
  console.log("Dirección del nuevo contrato:", contractAddress);
  console.log(
    "Explorador Blockscout: https://soneium-minato.blockscout.com/address/" + contractAddress
  );
  console.log("\nPara verificarlo en Blockscout ejecuta:");
  console.log(`npx hardhat verify --network soneiumMinato ${contractAddress}\n`);
  console.log("Recuerda actualizar VITE_CONTRACT_ADDRESS en Vercel / .env del frontend con:");
  console.log(`VITE_CONTRACT_ADDRESS=${contractAddress}\n`);
}

main().catch((error) => {
  console.error("Error durante el despliegue:", error);
  process.exitCode = 1;
});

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
  console.log(
    "Desplegando DesignRegistry3D con la cuenta (Tesorería BlockMaker):",
    deployer.address
  );

  const DesignRegistry3D = await hre.ethers.getContractFactory("DesignRegistry3D");
  const contract = await DesignRegistry3D.deploy();
  await contract.waitForDeployment();

  const contractAddress = await contract.getAddress();
  console.log("DesignRegistry3D desplegado en Soneium Minato:", contractAddress);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

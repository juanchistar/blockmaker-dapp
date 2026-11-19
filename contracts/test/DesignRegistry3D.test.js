const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DesignRegistry3D", function () {
  let registry;
  let owner;
  let creator;
  let buyer;
  let other;

  beforeEach(async function () {
    [owner, creator, buyer, other] = await ethers.getSigners();
    const DesignRegistry3D = await ethers.getContractFactory("DesignRegistry3D");
    registry = await DesignRegistry3D.connect(owner).deploy();
    await registry.waitForDeployment();
  });

  it("Debe registrar un diseño 3D con ERC-1155 y regalías ERC-2981", async function () {
    const metadataURI = "ipfs://QmTestModelMetadataCID";
    const price = ethers.parseEther("1.0");
    const royaltyBps = 500; // 5%
    const initialSupply = 1;

    await expect(
      registry.connect(creator).createDesign(metadataURI, price, initialSupply, royaltyBps)
    )
      .to.emit(registry, "DesignCreated")
      .withArgs(1, creator.address, price, metadataURI, royaltyBps, initialSupply);

    expect(await registry.uri(1)).to.equal(metadataURI);
    expect(await registry.balanceOf(creator.address, 1)).to.equal(1n);

    // Verificar regalías ERC-2981
    const salePrice = ethers.parseEther("10.0");
    const [receiver, royaltyAmount] = await registry.royaltyInfo(1, salePrice);
    expect(receiver).to.equal(creator.address);
    expect(royaltyAmount).to.equal(ethers.parseEther("0.5"));
  });

  it("Debe dividir el pago en 2.5% para la tesorería (owner) y 97.5% para el creador", async function () {
    const metadataURI = "ipfs://QmTestModelMetadataCID";
    const price = ethers.parseEther("1.0"); // 1 ETH por licencia

    await registry.connect(creator).createDesign(metadataURI, price, 1, 500);

    const expectedFee = ethers.parseEther("0.025"); // 2.5%
    const expectedCreatorProceeds = ethers.parseEther("0.975"); // 97.5%

    await expect(
      registry.connect(buyer).buyDesign(1, 1, { value: price })
    ).to.changeEtherBalances(
      [buyer, owner, creator],
      [-price, expectedFee, expectedCreatorProceeds]
    );

    expect(await registry.balanceOf(buyer.address, 1)).to.equal(1n);
  });

  it("Debe revertir con DesignNotFound al intentar comprar un token inexistente", async function () {
    const price = ethers.parseEther("1.0");
    await expect(
      registry.connect(buyer).buyDesign(999, 1, { value: price })
    ).to.be.revertedWithCustomError(registry, "DesignNotFound").withArgs(999);
  });

  it("Debe permitir moderación administrativa por el owner para suspender modelos", async function () {
    const metadataURI = "ipfs://QmCopyrightInfringing";
    const price = ethers.parseEther("0.5");
    await registry.connect(creator).createDesign(metadataURI, price, 1, 0);

    // Owner suspende el modelo
    await expect(registry.connect(owner).setDesignStatusByAdmin(1, false))
      .to.emit(registry, "DesignModerated")
      .withArgs(1, false, owner.address);

    const design = await registry.designs(1);
    expect(design.active).to.be.false;

    // Intento de compra debe fallar con DesignNotActive
    await expect(
      registry.connect(buyer).buyDesign(1, 1, { value: price })
    ).to.be.revertedWithCustomError(registry, "DesignNotActive").withArgs(1);
  });

  it("Debe permitir al owner actualizar el fee con límite máximo de 10%", async function () {
    // 3% = 300 bps
    await expect(registry.connect(owner).setMarketplaceFee(300))
      .to.emit(registry, "MarketplaceFeeUpdated")
      .withArgs(250, 300);

    expect(await registry.marketplaceFee()).to.equal(300n);

    // Intentar fijar fee superior a 10% (1001) debe revertir
    await expect(
      registry.connect(owner).setMarketplaceFee(1001)
    ).to.be.revertedWithCustomError(registry, "FeeTooHigh").withArgs(1001, 1000);
  });

  it("Debe bloquear renounceOwnership para proteger la tesorería", async function () {
    await expect(
      registry.connect(owner).renounceOwnership()
    ).to.be.revertedWithCustomError(registry, "RenounceOwnershipDisabled");
  });

  it("Debe soportar paginación con getDesignsPaginated y getAllDesigns", async function () {
    const price = ethers.parseEther("0.1");
    await registry.connect(creator).createDesign("ipfs://1", price, 1, 0);
    await registry.connect(creator).createDesign("ipfs://2", price, 1, 0);
    await registry.connect(creator).createDesign("ipfs://3", price, 1, 0);

    // getAllDesigns
    const all = await registry.getAllDesigns();
    expect(all.length).to.equal(3);

    // getDesignsPaginated
    const [page1, nextOffset1, total] = await registry.getDesignsPaginated(0, 2);
    expect(page1.length).to.equal(2);
    expect(nextOffset1).to.equal(2n);
    expect(total).to.equal(3n);

    const [page2, nextOffset2] = await registry.getDesignsPaginated(2, 2);
    expect(page2.length).to.equal(1);
    expect(nextOffset2).to.equal(3n);
  });
});

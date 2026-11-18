const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("DesignRegistry3D", function () {
  let registry;
  let owner;
  let creator;
  let buyer;

  beforeEach(async function () {
    [owner, creator, buyer] = await ethers.getSigners();
    const DesignRegistry3D = await ethers.getContractFactory("DesignRegistry3D");
    registry = await DesignRegistry3D.connect(owner).deploy();
    await registry.waitForDeployment();
  });

  it("Debe registrar un diseño 3D con ERC-1155 y regalías ERC-2981", async function () {
    const metadataURI = "ipfs://QmTestModelMetadataCID";
    const price = ethers.parseEther("1.0");
    const royaltyBps = 500; // 5%

    await expect(
      registry.connect(creator).createDesign(metadataURI, price, 1, royaltyBps)
    )
      .to.emit(registry, "DesignCreated")
      .withArgs(1, creator.address, price, metadataURI, royaltyBps);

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
});

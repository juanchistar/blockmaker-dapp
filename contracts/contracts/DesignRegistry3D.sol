// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/token/common/ERC2981.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title DesignRegistry3D
 * @notice Marketplace y registro descentralizado de modelos 3D (STL, 3MF, OpenSCAD) en Soneium.
 * @dev Implementa ERC-1155 para múltiples licencias por modelo y ERC-2981 para regalías on-chain.
 *      Aplica una comisión fija de marketplace del 2.5% (250 bps) enviada a la tesorería (owner),
 *      transfiriendo el 97.5% restante directamente al creador del diseño.
 */
contract DesignRegistry3D is ERC1155, ERC2981, Ownable, ReentrancyGuard {
    /// @notice Denominador en basis points (100% = 10000)
    uint256 public constant FEE_DENOMINATOR = 10000;

    /// @notice Comisión del marketplace BlockMaker: 2.5% (250 basis points)
    uint256 public marketplaceFee = 250;

    /// @notice Contador incremental de IDs de diseños 3D
    uint256 private _nextTokenId = 1;

    struct Design {
        uint256 tokenId;
        address payable creator;
        uint256 price;          // Precio por licencia en wei
        string metadataURI;     // URI de IPFS del JSON de metadatos
        uint96 royaltyBps;      // Regalías ERC-2981 en basis points (ej. 500 = 5%)
        uint256 totalMinted;    // Total de licencias emitidas
        bool active;            // Estado de venta en el marketplace
    }

    /// @notice Mapeo de tokenId a la información del diseño 3D
    mapping(uint256 => Design) public designs;

    // Eventos
    event DesignCreated(
        uint256 indexed tokenId,
        address indexed creator,
        uint256 price,
        string metadataURI,
        uint96 royaltyBps
    );

    event DesignPurchased(
        uint256 indexed tokenId,
        address indexed buyer,
        address indexed creator,
        uint256 amount,
        uint256 totalPrice,
        uint256 feeAmount,
        uint256 creatorProceeds
    );

    event DesignStatusUpdated(uint256 indexed tokenId, bool active, uint256 newPrice);

    constructor() ERC1155("") Ownable(msg.sender) {}

    /**
     * @notice Registra y acuña un nuevo modelo 3D en BlockMaker.
     * @param metadataURI URI de IPFS que apunta al JSON con título, autor y CID del archivo 3D.
     * @param price Precio de cada licencia en wei.
     * @param initialSupply Cantidad inicial de licencias para el creador (puede ser 1 o más).
     * @param royaltyBps Regalías para mercado secundario en basis points (máx. 2000 = 20%).
     */
    function createDesign(
        string memory metadataURI,
        uint256 price,
        uint256 initialSupply,
        uint96 royaltyBps
    ) external returns (uint256) {
        require(bytes(metadataURI).length > 0, "Metadata URI vacia");
        require(price > 0, "El precio debe ser mayor a 0");
        require(royaltyBps <= 2000, "Regalias exceden el maximo de 20%");

        uint256 tokenId = _nextTokenId++;
        uint256 mintAmount = initialSupply > 0 ? initialSupply : 1;

        designs[tokenId] = Design({
            tokenId: tokenId,
            creator: payable(msg.sender),
            price: price,
            metadataURI: metadataURI,
            royaltyBps: royaltyBps,
            totalMinted: mintAmount,
            active: true
        });

        // Configura regalías on-chain ERC-2981 para este tokenId
        _setTokenRoyalty(tokenId, msg.sender, royaltyBps);

        // Acuña las licencias iniciales al creador
        _mint(msg.sender, tokenId, mintAmount, "");

        emit DesignCreated(tokenId, msg.sender, price, metadataURI, royaltyBps);
        return tokenId;
    }

    /**
     * @notice Compra una o más licencias de un diseño 3D.
     * @dev Retiene automáticamente el 2.5% (marketplaceFee) y lo envía a owner() (tesorería BlockMaker).
     *      Transfiere el 97.5% restante directamente a la wallet del creador.
     * @param tokenId ID del diseño 3D a adquirir.
     * @param amount Cantidad de licencias a comprar.
     */
    function buyDesign(uint256 tokenId, uint256 amount) external payable nonReentrant {
        Design storage design = designs[tokenId];
        require(design.active, "Diseno no disponible para compra");
        require(amount > 0, "La cantidad debe ser mayor a 0");

        uint256 totalPrice = design.price * amount;
        require(msg.value == totalPrice, "Monto de ETH enviado incorrecto");

        // Cálculo exacto de comisión (2.5%) y ganancia del creador (97.5%)
        uint256 feeAmount = (totalPrice * marketplaceFee) / FEE_DENOMINATOR;
        uint256 creatorProceeds = totalPrice - feeAmount;

        // 1. Actualizar estado y acuñar licencia(s) ERC-1155 al comprador
        design.totalMinted += amount;
        _mint(msg.sender, tokenId, amount, "");

        // 2. Transferir 2.5% a la tesorería de BlockMaker (owner del contrato)
        (bool feeSuccess, ) = payable(owner()).call{value: feeAmount}("");
        require(feeSuccess, "Fallo al enviar comision a la tesoreria");

        // 3. Transferir 97.5% directo al creador del diseño
        (bool creatorSuccess, ) = design.creator.call{value: creatorProceeds}("");
        require(creatorSuccess, "Fallo al enviar pago al creador");

        emit DesignPurchased(
            tokenId,
            msg.sender,
            design.creator,
            amount,
            totalPrice,
            feeAmount,
            creatorProceeds
        );
    }

    /**
     * @notice Permite al creador actualizar el precio o estado activo de su diseño.
     */
    function updateDesign(uint256 tokenId, uint256 newPrice, bool active) external {
        Design storage design = designs[tokenId];
        require(design.creator == msg.sender, "Solo el creador puede modificar el diseno");
        require(newPrice > 0, "El precio debe ser mayor a 0");

        design.price = newPrice;
        design.active = active;

        emit DesignStatusUpdated(tokenId, active, newPrice);
    }

    /**
     * @notice Devuelve la URI de metadatos IPFS específica de un tokenId.
     */
    function uri(uint256 tokenId) public view override returns (string memory) {
        require(designs[tokenId].creator != address(0), "El diseno no existe");
        return designs[tokenId].metadataURI;
    }

    /**
     * @notice Devuelve todos los diseños registrados para alimentar el Marketplace del frontend.
     */
    function getAllDesigns() external view returns (Design[] memory) {
        uint256 total = _nextTokenId - 1;
        Design[] memory items = new Design[](total);
        for (uint256 i = 0; i < total; i++) {
            items[i] = designs[i + 1];
        }
        return items;
    }

    /**
     * @notice Devuelve el número total de diseños registrados.
     */
    function totalDesigns() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    /**
     * @dev Resolución de herencia múltiple entre ERC1155 y ERC2981.
     */
    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC1155, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}

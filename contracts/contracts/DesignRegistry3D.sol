// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import "@openzeppelin/contracts/token/common/ERC2981.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/**
 * @title DesignRegistry3D
 * @notice Marketplace descentralizado y registro de modelos 3D en Soneium Minato.
 * @dev Implementa ERC-1155, ERC-2981, protección anti-reentrancy y pagos seguros.
 */
contract DesignRegistry3D is ERC1155, ERC2981, Ownable, ReentrancyGuard {
    // --- ERRORES PERSONALIZADOS (Ahorro de Gas y Diagnóstico Limpio) ---
    error EmptyMetadataURI();
    error InvalidPrice();
    error RoyaltyExceedsMax(uint96 provided, uint96 maxAllowed);
    error InitialSupplyExceedsLimit(uint256 provided, uint256 maxAllowed);
    error DesignNotFound(uint256 tokenId);
    error DesignNotActive(uint256 tokenId);
    error InvalidAmount();
    error IncorrectPayment(uint256 sent, uint256 required);
    error NotDesignCreator();
    error FeeTooHigh(uint256 fee, uint256 maxFee);
    error RenounceOwnershipDisabled();
    error NoWithdrawFundsAvailable();
    error TransferFailed();
    error InvalidPaginationParameters();

    // --- CONSTANTES ---
    uint256 public constant FEE_DENOMINATOR = 10000;
    uint256 public constant MAX_MARKETPLACE_FEE = 1000; // Máximo 10%
    uint256 public constant MAX_INITIAL_SUPPLY = 1_000_000; // Tope anti-spam

    /// @notice Comisión del marketplace en basis points (2.5% = 250 bps)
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

    /// @notice Mapeo de tokenId a datos del diseño
    mapping(uint256 => Design) public designs;

    /// @notice Saldo de pagos en custodia (patrón Pull Payment si una transferencia directa falla)
    mapping(address => uint256) public pendingWithdrawals;

    // --- EVENTOS ---
    event DesignCreated(
        uint256 indexed tokenId,
        address indexed creator,
        uint256 price,
        string metadataURI,
        uint96 royaltyBps,
        uint256 initialSupply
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
    event DesignModerated(uint256 indexed tokenId, bool active, address moderatedBy);
    event MarketplaceFeeUpdated(uint256 oldFee, uint256 newFee);
    event FundsWithdrawn(address indexed recipient, uint256 amount);

    constructor() ERC1155("") Ownable(msg.sender) {}

    /**
     * @notice Registra y acuña un nuevo modelo 3D en BlockMaker.
     */
    function createDesign(
        string memory metadataURI,
        uint256 price,
        uint256 initialSupply,
        uint96 royaltyBps
    ) external returns (uint256) {
        if (bytes(metadataURI).length == 0) revert EmptyMetadataURI();
        if (price == 0) revert InvalidPrice();
        if (royaltyBps > 2000) revert RoyaltyExceedsMax(royaltyBps, 2000);
        if (initialSupply > MAX_INITIAL_SUPPLY) {
            revert InitialSupplyExceedsLimit(initialSupply, MAX_INITIAL_SUPPLY);
        }

        uint256 tokenId = _nextTokenId;
        unchecked {
            _nextTokenId++;
        }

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

        // Configura regalías ERC-2981 para mercados secundarios
        _setTokenRoyalty(tokenId, msg.sender, royaltyBps);

        // Acuña licencias iniciales al creador
        _mint(msg.sender, tokenId, mintAmount, "");

        emit DesignCreated(tokenId, msg.sender, price, metadataURI, royaltyBps, mintAmount);
        return tokenId;
    }

    /**
     * @notice Compra licencias de un diseño 3D con distribución segura de ETH.
     */
    function buyDesign(uint256 tokenId, uint256 amount) external payable nonReentrant {
        Design storage design = designs[tokenId];
        
        // 1. Verificación de existencia del token antes del estado activo
        if (design.creator == address(0)) revert DesignNotFound(tokenId);
        if (!design.active) revert DesignNotActive(tokenId);
        if (amount == 0) revert InvalidAmount();

        uint256 totalPrice = design.price * amount;
        if (msg.value != totalPrice) revert IncorrectPayment(msg.value, totalPrice);

        uint256 feeAmount = (totalPrice * marketplaceFee) / FEE_DENOMINATOR;
        uint256 creatorProceeds = totalPrice - feeAmount;

        // 2. Efectos en el estado contable antes de interacciones externas
        design.totalMinted += amount;

        // 3. Acuñar las licencias al comprador
        _mint(msg.sender, tokenId, amount, "");

        // 4. Distribución segura de ETH (Pull Payment de respaldo si el receptor falla)
        _safeTransferEth(owner(), feeAmount);
        _safeTransferEth(design.creator, creatorProceeds);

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
     * @dev Envío de ETH que no interrumpe la compra si el receptor es un contrato que revierte.
     */
    function _safeTransferEth(address recipient, uint256 amount) internal {
        if (amount == 0) return;
        (bool success, ) = payable(recipient).call{value: amount}("");
        if (!success) {
            // Si el destinatario rechaza el ETH (ej. contrato sin receive), los fondos se retienen para su retiro seguro
            pendingWithdrawals[recipient] += amount;
        }
    }

    /**
     * @notice Permite a cualquier creador o al owner retirar fondos acumulados si su wallet rechazó la transferencia directa.
     */
    function withdrawPendingFunds() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NoWithdrawFundsAvailable();

        pendingWithdrawals[msg.sender] = 0;
        (bool success, ) = payable(msg.sender).call{value: amount}("");
        if (!success) revert TransferFailed();

        emit FundsWithdrawn(msg.sender, amount);
    }

    /**
     * @notice Permite al creador actualizar precio y disponibilidad de su modelo.
     */
    function updateDesign(uint256 tokenId, uint256 newPrice, bool active) external {
        Design storage design = designs[tokenId];
        if (design.creator == address(0)) revert DesignNotFound(tokenId);
        if (design.creator != msg.sender) revert NotDesignCreator();
        if (newPrice == 0) revert InvalidPrice();

        design.price = newPrice;
        design.active = active;

        emit DesignStatusUpdated(tokenId, active, newPrice);
    }

    /**
     * @notice Moderación administrativa: permite a BlockMaker suspender modelos con reportes de copyright o DMCA.
     */
    function setDesignStatusByAdmin(uint256 tokenId, bool active) external onlyOwner {
        Design storage design = designs[tokenId];
        if (design.creator == address(0)) revert DesignNotFound(tokenId);

        design.active = active;
        emit DesignModerated(tokenId, active, msg.sender);
    }

    /**
     * @notice Permite a la administración ajustar la comisión del marketplace con un tope máximo del 10%.
     */
    function setMarketplaceFee(uint256 newFee) external onlyOwner {
        if (newFee > MAX_MARKETPLACE_FEE) revert FeeTooHigh(newFee, MAX_MARKETPLACE_FEE);
        uint256 oldFee = marketplaceFee;
        marketplaceFee = newFee;
        emit MarketplaceFeeUpdated(oldFee, newFee);
    }

    /**
     * @notice Impide abandonar la administración para no perder la tesorería de comisiones.
     */
    function renounceOwnership() public view override onlyOwner {
        revert RenounceOwnershipDisabled();
    }

    function uri(uint256 tokenId) public view override returns (string memory) {
        if (designs[tokenId].creator == address(0)) revert DesignNotFound(tokenId);
        return designs[tokenId].metadataURI;
    }

    /**
     * @notice Devuelve todos los diseños registrados (conservado para compatibilidad con el frontend actual).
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
     * @notice Lectura paginada para escalabilidad futura ante miles de modelos.
     * @param offset Índice de inicio (0 basado).
     * @param limit Cantidad máxima de modelos a retornar.
     */
    function getDesignsPaginated(
        uint256 offset,
        uint256 limit
    ) external view returns (Design[] memory, uint256 nextOffset, uint256 total) {
        total = _nextTokenId - 1;
        if (offset >= total) {
            return (new Design[](0), total, total);
        }

        uint256 end = offset + limit;
        if (end > total) {
            end = total;
        }

        uint256 count = end - offset;
        Design[] memory items = new Design[](count);
        for (uint256 i = 0; i < count; i++) {
            items[i] = designs[offset + i + 1];
        }

        return (items, end, total);
    }

    function totalDesigns() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    function supportsInterface(
        bytes4 interfaceId
    ) public view override(ERC1155, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}

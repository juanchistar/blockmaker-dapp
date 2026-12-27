import React, { useState, useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import imageCompression from "browser-image-compression";
import { useAccount, useWriteContract, usePublicClient, useChainId, useSwitchChain } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { parseEther } from "viem";
import toast from "react-hot-toast";
import {
  Upload,
  FileCode2,
  CheckCircle2,
  Sparkles,
  ExternalLink,
  AlertCircle,
  Wand2,
  Cpu,
  ImagePlus,
  X,
  Box,
  Camera,
  Loader2,
  ShoppingBag,
  AlertTriangle,
  RefreshCw,
  Wallet,
  ShieldCheck,
  Eye,
  Download,
} from "lucide-react";
import ModelViewer from "./ModelViewer";
import {
  uploadDesignToIPFS,
  validate3DFile,
  validatePhotoFile,
  resolveIpfsUrl,
} from "../services/pinataService";
import {
  validate3DFileSecurity,
  validatePhotoFileSecurity,
  sanitizeTextInput,
} from "../utils/fileSecurityValidator";
import { createSampleStlFile, fetchSampleStlFile } from "../utils/stlGenerator";
import {
  CONTRACT_ADDRESS,
  DESIGN_REGISTRY_ABI,
  isValidContractAddress,
  publicSoneiumClient,
} from "../config/contract";
import { soneiumMinato } from "../config/wagmi";
import { syncLeaderboardActivity } from "../services/leaderboardSync";
import {
  switchToSoneiumMinato,
  SONEIUM_MINATO_CHAIN_ID,
} from "../utils/networkSwitch";
import { useEthPrice } from "../hooks/useEthPrice";
import { useAuth } from "../context/AuthContext";
import { supabase, isSupabaseConfigured } from "../services/supabaseClient";
import { computeFileSha256 } from "../utils/fileHash";

export default function MintingView({
  contractAddress = CONTRACT_ADDRESS,
  onDesignMinted,
}) {
  const { t } = useTranslation();
  const { formatUsd } = useEthPrice();
  const navigate = useNavigate();
  const isContractDeployed = isValidContractAddress(contractAddress);
  const { address, isConnected } = useAccount();
  const {
    user: googleUser,
    isGoogleAuthenticated,
    displayName: googleDisplayName,
    signInWithGoogle,
    refreshHybridProfile,
  } = useAuth();
  const isWeb2Mode = Boolean(!isConnected && isGoogleAuthenticated);
  const [accessMode, setAccessMode] = useState("preview_only"); // "preview_only" | "personal_free"
  const [fileSha256, setFileSha256] = useState("");
  const [savedAsWeb2, setSavedAsWeb2] = useState(false);
  const chainId = useChainId();
  const { switchChainAsync, isPending: isSwitchingChain } = useSwitchChain();
  const isWrongNetwork = Boolean(
    isConnected && chainId && chainId !== SONEIUM_MINATO_CHAIN_ID
  );
  const publicClient = usePublicClient({ chainId: soneiumMinato.id });

  const [file, setFile] = useState(null);
  const [fileFormat, setFileFormat] = useState("STL");
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);

  // Estado para fotos reales del producto impreso
  const [photoFiles, setPhotoFiles] = useState([]);
  const [photoPreviews, setPhotoPreviews] = useState([]);
  const [previewTab, setPreviewTab] = useState("3d"); // "3d" | "photos"
  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [isCompressingPhotos, setIsCompressingPhotos] = useState(false);
  const [isDraggingPhotos, setIsDraggingPhotos] = useState(false);

  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState("");
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [layerHeight, setLayerHeight] = useState("0.20 mm");
  const [customLayerHeight, setCustomLayerHeight] = useState("");
  const [infill, setInfill] = useState("20%");
  const [customInfill, setCustomInfill] = useState("");
  const [priceEth, setPriceEth] = useState("0.02");
  const [initialSupply, setInitialSupply] = useState("10");
  const [royaltyPercent, setRoyaltyPercent] = useState("5");

  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isMinting, setIsMinting] = useState(false);
  const [txHash, setTxHash] = useState("");
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [ipfsResult, setIpfsResult] = useState(null);
  const [mintedTokenId, setMintedTokenId] = useState(null);

  // Caché de CIDs en memoria para no re-subir lo que ya quedó en IPFS si falla un paso posterior
  const [pinnedProgress, setPinnedProgress] = useState({
    modelFileId: null,
    modelResult: null,
    uploadedPhotos: [],
    metadataResult: null,
  });

  const { writeContractAsync, error: contractError } = useWriteContract();

  const handleResetForm = () => {
    setFile(null);
    setFileFormat("STL");
    setPhotoFiles([]);
    setPhotoPreviews([]);
    setPreviewTab("3d");
    setActivePhotoIndex(0);
    setTitle("");
    setDescription("");
    setCategory("");
    setLayerHeight("0.20 mm");
    setCustomLayerHeight("");
    setInfill("20%");
    setCustomInfill("");
    setPriceEth("0.02");
    setInitialSupply("10");
    setRoyaltyPercent("5");
    setStatusMessage("");
    setErrorMessage("");
    setIsMinting(false);
    setTxHash("");
    setIsConfirmed(false);
    setIpfsResult(null);
    setMintedTokenId(null);
    setAccessMode("preview_only");
    setFileSha256("");
    setSavedAsWeb2(false);
    setPinnedProgress({
      modelFileId: null,
      modelResult: null,
      uploadedPhotos: [],
      metadataResult: null,
    });
    if (address) {
      setAuthor(`${address.slice(0, 6)}...${address.slice(-4)}`);
    } else if (googleDisplayName) {
      setAuthor(googleDisplayName);
    } else {
      setAuthor("");
    }
  };

  // Autocompletar dirección de wallet o nombre Google como autor
  useEffect(() => {
    if (address && !author) {
      setAuthor(`${address.slice(0, 6)}...${address.slice(-4)}`);
    } else if (!address && googleDisplayName && !author) {
      setAuthor(googleDisplayName);
    }
  }, [address, googleDisplayName, author]);

  // Generar URLs de vista previa para las fotos seleccionadas
  useEffect(() => {
    const urls = photoFiles.map((f) => URL.createObjectURL(f));
    setPhotoPreviews(urls);
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [photoFiles]);

  const handleFileChange = async (selectedFile) => {
    setErrorMessage("");
    setIpfsResult(null);
    setPinnedProgress((prev) => ({
      ...prev,
      modelFileId: null,
      modelResult: null,
      metadataResult: null,
    }));
    if (!selectedFile) return;

    try {
      // Validación estricta de peso (<= 150 MB), Magic Bytes y estructura STL/3MF
      const ext = await validate3DFileSecurity(selectedFile);
      setFile(selectedFile);
      setFileFormat(ext);
      setPreviewTab("3d");

      // Solo autocompletar el título si el usuario aún no ingresó un nombre en DESIGN TITLE
      if (!title || title.trim().length === 0) {
        const cleanName = selectedFile.name
          .replace(/\.[^/.]+$/, "")
          .replace(/[-_+]/g, " ");
        setTitle(sanitizeTextInput(cleanName));
      }
      toast.success(
        `Modelo 3D (.${ext}) cargado: ${selectedFile.name}`,
        { icon: "📦" }
      );
    } catch (err) {
      console.error("Error en validación de archivo 3D:", err);
      setErrorMessage(err.message);
      toast.error(err.message);
      setFile(null);
    }
  };

  const handlePhotoSelect = async (selectedList) => {
    setErrorMessage("");
    if (!selectedList || selectedList.length === 0) return;

    try {
      const incoming = Array.from(selectedList);
      // Validar tipos de archivos con Magic Bytes (JPEG, PNG, WEBP)
      for (const img of incoming) {
        await validatePhotoFileSecurity(img);
      }

      setIsCompressingPhotos(true);
      const compressingToastId = toast.loading(
        t("upload.compressingToast")
      );

      const compressionOptions = {
        maxSizeMB: 1, // Tamaño máximo de 1 MB (1024 KB)
        maxWidthOrHeight: 1920,
        useWebWorker: true,
      };

      const compressedFiles = await Promise.all(
        incoming.map(async (imgFile) => {
          const originalSizeKb = (imgFile.size / 1024).toFixed(2);
          console.log(
            `[Compresión de Imagen] Archivo: "${imgFile.name}" | Peso original: ${originalSizeKb} KB (${imgFile.size} bytes)`
          );

          try {
            const compressedBlob = await imageCompression(
              imgFile,
              compressionOptions
            );
            const finalFile = new File([compressedBlob], imgFile.name, {
              type: compressedBlob.type || imgFile.type,
              lastModified: Date.now(),
            });

            const compressedSizeKb = (finalFile.size / 1024).toFixed(2);
            const reduction = (
              ((imgFile.size - finalFile.size) / imgFile.size) *
              100
            ).toFixed(1);

            console.log(
              `[Compresión de Imagen] Archivo: "${imgFile.name}" | Peso resultante: ${compressedSizeKb} KB (${finalFile.size} bytes) | Reducción: ${reduction}%`
            );

            return finalFile;
          } catch (compErr) {
            console.warn(
              `[Compresión de Imagen] Error al comprimir "${imgFile.name}", se utilizará el archivo original:`,
              compErr
            );
            console.log(
              `[Compresión de Imagen] Peso resultante (sin cambios): ${originalSizeKb} KB`
            );
            return imgFile;
          }
        })
      );

      toast.dismiss(compressingToastId);
      toast.success(t("upload.compressedToast"), {
        icon: "⚡",
      });

      setPhotoFiles((prev) => {
        const combined = [...prev, ...compressedFiles].slice(0, 4);
        return combined;
      });
    } catch (err) {
      setErrorMessage(err.message);
      toast.error(err.message);
    } finally {
      setIsCompressingPhotos(false);
    }
  };

  const handleRemovePhoto = (index) => {
    setPhotoFiles((prev) => prev.filter((_, i) => i !== index));
    if (activePhotoIndex >= index && activePhotoIndex > 0) {
      setActivePhotoIndex((prev) => prev - 1);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const droppedFile = e.dataTransfer?.files?.[0];
    if (droppedFile) {
      handleFileChange(droppedFile);
    }
  };

  const handlePhotoDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingPhotos(false);
    if (isCompressingPhotos) return;
    const droppedFiles = e.dataTransfer?.files;
    if (droppedFiles && droppedFiles.length > 0) {
      handlePhotoSelect(droppedFiles);
    }
  };

  const handleLoadSampleStl = async () => {
    try {
      const sampleFile = await fetchSampleStlFile(
        "soneiumLogo",
        "soneium_logo.stl"
      );
      handleFileChange(sampleFile);
      setTitle("Logo Oficial Soneium 3D");
      if (!author) setAuthor(address || "BlockMaker_Creator");
      setDescription(
        "Emblema oficial de Soneium modelado en 3D para validación de impresión y registro ERC-1155 en Soneium Minato."
      );
    } catch (err) {
      console.error("[MintingView] Error al cargar STL de muestra:", err);
      toast.error("No se pudo cargar el archivo STL de muestra.");
    }
  };

  const normalizePriceEth = (value) => {
    let normalized = String(value ?? "").trim().replace(",", ".");
    if (normalized.startsWith(".")) normalized = `0${normalized}`;
    if (normalized.endsWith(".")) normalized = normalized.slice(0, -1);
    return normalized;
  };

  const normalizedPriceEth = normalizePriceEth(priceEth);
  const numericPrice = normalizedPriceEth ? Number(normalizedPriceEth) : 0;
  const isPriceValid = Number.isFinite(numericPrice) && numericPrice > 0;

  const handlePriceChange = (e) => {
    const raw = e.target.value;
    if (raw === "" || /^\d*([.,]\d{0,6})?$/.test(raw)) {
      setPriceEth(raw);
    }
  };

  const handleUploadAndMint = async (e) => {
    e.preventDefault();
    setErrorMessage("");
    setStatusMessage("");
    setIsConfirmed(false);
    setSavedAsWeb2(false);
    setTxHash("");

    // =========================================================================
    // RAMA WEB2: Creador Clásico (Google · Sin Wallet) -> IPFS + SHA-256 + Supabase public.models
    // =========================================================================
    if (!isConnected || !address) {
      if (!isGoogleAuthenticated || !googleUser?.id) {
        toast.error(t("wallet.connect"));
        return;
      }

      if (!file) {
        setErrorMessage(t("mint.errors.noFile"));
        toast.error(t("mint.errors.noFile"));
        return;
      }
      if (photoFiles.length === 0) {
        setErrorMessage(t("upload.photoRequired"));
        toast.error(t("upload.photoRequired"));
        return;
      }
      if (!title.trim() || !author.trim()) {
        setErrorMessage(t("mint.errors.noTitle"));
        toast.error(t("mint.errors.noTitle"));
        return;
      }
      if (!category || category === "") {
        setErrorMessage(t("mint.errors.noCategory"));
        toast.error(t("mint.errors.noCategory"));
        return;
      }
      if (!description || description.trim().length < 50) {
        setErrorMessage(t("mint.errors.shortDescription"));
        toast.error(t("mint.errors.shortDescription"));
        return;
      }
      if (!isSupabaseConfigured() || !supabase) {
        setErrorMessage(t("auth.supabaseUnavailable"));
        toast.error(t("auth.supabaseUnavailable"));
        return;
      }

      const web2ToastId = toast.loading(t("web2Upload.hashingFile"));
      setIsMinting(true);

      try {
        const safeTitle = sanitizeTextInput(title);
        const safeAuthor = sanitizeTextInput(author);
        const safeDescription = sanitizeTextInput(description);
        const safeCategory = sanitizeTextInput(category);
        const resolvedLayerHeight =
          layerHeight === "custom"
            ? customLayerHeight.trim() || "0.20 mm"
            : layerHeight;
        const resolvedInfill =
          infill === "custom"
            ? `${Math.min(100, Math.max(0, parseInt(customInfill, 10) || 10))}%`
            : infill || "20%";
        const printSettings = {
          layerHeight: resolvedLayerHeight,
          infill: resolvedInfill,
        };
        const ipRights = {
          origin: "original",
          derivatives: "restricted",
          license: "personal",
        };

        // 1. Calcular huella SHA-256 del archivo 3D
        setStatusMessage(t("web2Upload.hashingFile"));
        const sha256Hex = await computeFileSha256(file);
        setFileSha256(sha256Hex);

        // 2. Subir archivo 3D + fotos + metadata JSON a Pinata IPFS
        const result = await uploadDesignToIPFS({
          file,
          photoFiles,
          title: safeTitle,
          author: safeAuthor,
          description: safeDescription,
          category: safeCategory,
          royaltyPercent: "0",
          printSettings,
          ipRights,
          existingUploads: pinnedProgress,
          onProgressUpdate: (progress) => {
            setPinnedProgress((prev) => ({ ...prev, ...progress }));
          },
          onStatusChange: (msg) => {
            setStatusMessage(msg);
            toast.loading(msg, { id: web2ToastId });
          },
        });

        setIpfsResult(result);
        setPinnedProgress((prev) => ({
          ...prev,
          modelFileId: result.modelFileId,
          modelResult: result.modelResult,
          uploadedPhotos: result.uploadedPhotos,
          metadataResult: result.metadataResult,
        }));

        // 3. Registrar en Supabase public.models respetando RLS (auth_user_id + onchain_status: 'pending_onchain')
        setStatusMessage(t("web2Upload.savingSupabase"));
        toast.loading(t("web2Upload.savingSupabase"), { id: web2ToastId });

        const chosenAccessMode =
          accessMode === "personal_free" ? "personal_free" : "preview_only";

        const { data: insertedModel, error: insertErr } = await supabase
          .from("models")
          .insert({
            auth_user_id: googleUser.id,
            wallet_address: null,
            title: safeTitle,
            description: safeDescription,
            category: safeCategory,
            file_format: result.format || fileFormat,
            file_size: file.size || 0,
            original_file_name: file.name,
            ipfs_cid: result.modelCid,
            metadata_cid: result.metadataCid || null,
            photo_cids: result.photoCids || [],
            file_hash: sha256Hex,
            onchain_status: "pending_onchain",
            access_mode: chosenAccessMode,
            print_settings: printSettings,
          })
          .select("id")
          .single();

        if (insertErr) {
          console.error("[MintingView] Error insertando en public.models:", insertErr);
          throw new Error(insertErr.message || t("web2Upload.supabaseSaveError"));
        }

        // Sumar +100 pts a points_pending del perfil Web2 (airdrop_eligible sigue false hasta vincular wallet)
        try {
          const { data: lbRow } = await supabase
            .from("leaderboard")
            .select("points_pending")
            .eq("auth_user_id", googleUser.id)
            .maybeSingle();
          const nextPending = (Number(lbRow?.points_pending) || 0) + 100;
          await supabase
            .from("leaderboard")
            .update({
              points_pending: nextPending,
              updated_at: new Date().toISOString(),
            })
            .eq("auth_user_id", googleUser.id);
          refreshHybridProfile();
        } catch (pendingErr) {
          console.warn("[MintingView] No se pudo actualizar points_pending:", pendingErr);
        }

        setSavedAsWeb2(true);
        setIsConfirmed(true);
        setStatusMessage(t("web2Upload.web2SuccessTitle"));
        toast.success(t("web2Upload.web2SuccessTitle"), { id: web2ToastId });

        const ipfsPhotos = (
          result.photoGatewayUrls?.length > 0
            ? result.photoGatewayUrls
            : result.photoUris || result.photoCids || []
        )
          .map((u) => resolveIpfsUrl(u))
          .filter(Boolean);

        const createdId = insertedModel?.id || `web2-${Date.now()}`;
        setMintedTokenId(createdId);

        if (onDesignMinted) {
          onDesignMinted({
            tokenId: createdId,
            title: safeTitle,
            author: safeAuthor,
            creatorAddress: "",
            authUserId: googleUser.id,
            description: safeDescription,
            priceEth: "0",
            royaltyBps: 0,
            totalMinted: 0,
            format: result.format || fileFormat,
            fileSize: file.size || 0,
            licenseType: chosenAccessMode === "personal_free" ? "Personal Free" : "Preview Only",
            onchainStatus: "pending_onchain",
            accessMode: chosenAccessMode,
            fileHash: sha256Hex,
            ipRights: result.ipRights || ipRights,
            category: safeCategory,
            trending: false,
            originalFileName: file.name,
            modelCid: result.modelCid,
            modelUrl: resolveIpfsUrl(result.modelCid) || result.modelGatewayUrl,
            image: ipfsPhotos[0] || "",
            photoCids: result.photoCids || [],
            photoUris: result.photoUris || [],
            photos: ipfsPhotos,
            metadataUri: result.metadataUri || result.metadataIpfsUri,
            color: "#06B6D4",
            isDemo: false,
            ownedByCurrentUser: true,
          });
        }
      } catch (err) {
        console.error("[MintingView] Error en subida Web2:", err);
        setStatusMessage("");
        setErrorMessage(err.message || t("web2Upload.supabaseSaveError"));
        toast.error(err.message || t("web2Upload.supabaseSaveError"), {
          id: web2ToastId,
        });
      } finally {
        setIsMinting(false);
      }
      return;
    }

    if (isWrongNetwork) {
      toast.error(t("wallet.wrongNetworkBanner"));
      try {
        await switchToSoneiumMinato({ switchChainAsync });
        toast.success(t("wallet.networkSwitched"));
      } catch (err) {
        if (err?.code !== 4001 && !err?.message?.includes("rejected")) {
          toast.error(t("wallet.networkSwitchError"));
        }
      }
      return;
    }

    if (!file) {
      setErrorMessage(t("mint.errors.noFile"));
      toast.error(t("mint.errors.noFile"));
      return;
    }
    if (photoFiles.length === 0) {
      setErrorMessage(t("upload.photoRequired"));
      toast.error(t("upload.photoRequired"));
      return;
    }
    if (!title.trim() || !author.trim()) {
      setErrorMessage(t("mint.errors.noTitle"));
      toast.error(t("mint.errors.noTitle"));
      return;
    }

    if (!category || category === "") {
      setErrorMessage(t("mint.errors.noCategory"));
      toast.error(t("mint.errors.noCategory"));
      return;
    }

    if (!description || description.trim().length < 50) {
      setErrorMessage(t("mint.errors.shortDescription"));
      toast.error(t("mint.errors.shortDescription"));
      return;
    }

    if (!isPriceValid) {
      const invalidPriceMsg = t("mint.errors.invalidPrice");
      setErrorMessage(invalidPriceMsg);
      toast.error(invalidPriceMsg);
      return;
    }

    const toastId = toast.loading(t("mint.waitingConfirmation"));
    setIsMinting(true);

    try {
      const safeTitle = sanitizeTextInput(title);
      const safeAuthor = sanitizeTextInput(author);
      const safeDescription = sanitizeTextInput(description);
      const safeCategory = sanitizeTextInput(category);
      const resolvedLayerHeight =
        layerHeight === "custom"
          ? (customLayerHeight.trim() || "0.20 mm")
          : layerHeight;
      const resolvedInfill =
        infill === "custom"
          ? `${Math.min(100, Math.max(0, parseInt(customInfill, 10) || 10))}%`
          : (infill || "20%");
      const printSettings = {
        layerHeight: resolvedLayerHeight,
        infill: resolvedInfill,
      };
      const ipRights = {
        origin: "original",
        derivatives: "restricted",
        license: "personal",
      };

      // Fase 2: Subir archivo 3D + fotos reales a Pinata, generar JSON de metadatos y subir JSON a IPFS (reutilizando CIDs ya anclados en memoria)
      const result = await uploadDesignToIPFS({
        file,
        photoFiles,
        title: safeTitle,
        author: safeAuthor,
        description: safeDescription,
        category: safeCategory,
        royaltyPercent,
        printSettings,
        ipRights,
        existingUploads: pinnedProgress,
        onProgressUpdate: (progress) => {
          setPinnedProgress((prev) => ({
            ...prev,
            ...progress,
          }));
        },
        onStatusChange: (msg) => {
          setStatusMessage(msg);
          toast.loading(msg, { id: toastId });
        },
      });

      setIpfsResult(result);
      setPinnedProgress((prev) => ({
        ...prev,
        modelFileId: result.modelFileId,
        modelResult: result.modelResult,
        uploadedPhotos: result.uploadedPhotos,
        metadataResult: result.metadataResult,
      }));

      // Fase 1 + 3: Si el contrato está desplegado y la wallet conectada, acuñar en Soneium Minato
      let onChainTokenId = null;
      const finalMetadataUri = result.metadataUri || result.metadataIpfsUri;

      if (isContractDeployed && isConnected) {
        setStatusMessage(t("mint.waitingWallet"));
        toast.loading(t("mint.waitingConfirmation"), { id: toastId });

        const royaltyBps = Math.round((parseFloat(royaltyPercent) || 5) * 100);
        const hash = await writeContractAsync({
          address: contractAddress,
          abi: DESIGN_REGISTRY_ABI,
          functionName: "createDesign",
          args: [
            finalMetadataUri,
            parseEther(normalizedPriceEth),
            BigInt(parseInt(initialSupply, 10) || 1),
            royaltyBps,
          ],
        });

        setTxHash(hash);
        setStatusMessage(t("mint.txSent"));
        toast.loading(t("mint.miningBlock"), { id: toastId });

        try {
          await publicSoneiumClient.waitForTransactionReceipt({ hash });
          const allDesigns = await publicSoneiumClient.readContract({
            address: contractAddress,
            abi: DESIGN_REGISTRY_ABI,
            functionName: "getAllDesigns",
          });
          if (Array.isArray(allDesigns) && allDesigns.length > 0) {
            const latest = allDesigns[allDesigns.length - 1];
            if (latest?.tokenId !== undefined) {
              onChainTokenId = Number(latest.tokenId);
            }
          }
        } catch (chainErr) {
          console.warn("[MintingView] Error al esperar recibo o leer latest tokenId:", chainErr);
          if (publicClient) {
            try {
              await publicClient.waitForTransactionReceipt({ hash });
            } catch {}
          }
        }

        setIsConfirmed(true);
        setStatusMessage(t("mint.success"));
        toast.success(t("mint.txSuccess"), { id: toastId });

        // Sincronizar minteo (+100 puntos y +1 mints_count) en la tabla leaderboard de Supabase
        if (address) {
          syncLeaderboardActivity({
            walletAddress: address,
            type: "mint",
            points: 100,
            txHash: hash || null,
          });

          // Disparo desacoplado para activar bono de referido tras confirmar el primer minteo
          try {
            if (localStorage.getItem("blockmaker_ref_used") !== "1") {
              const pendingReferrer = localStorage.getItem("blockmaker_referrer");
              if (
                pendingReferrer &&
                pendingReferrer.toLowerCase() !== address.toLowerCase()
              ) {
                syncLeaderboardActivity({
                  walletAddress: address,
                  type: "register_referral",
                  referee: address,
                  referrer: pendingReferrer,
                  hasMinted: true,
                  txHash: hash || null,
                }).then((refRes) => {
                  if (refRes?.success) {
                    localStorage.removeItem("blockmaker_referrer");
                    localStorage.setItem("blockmaker_ref_used", "1");
                    toast.success(
                      "¡Bono de bienvenida por referido activado por tu primer Mint! +75 pts",
                      { icon: "🎁" }
                    );
                  } else if (refRes?.alreadyReferred) {
                    localStorage.removeItem("blockmaker_referrer");
                    localStorage.setItem("blockmaker_ref_used", "1");
                  }
                });
              }
            }
          } catch (refErr) {
            console.warn("[MintingView] Error al procesar referido post-mint:", refErr);
          }
        }
      } else {
        setIsConfirmed(true);
        setStatusMessage(t("mint.ipfsPinnedOnly"));
        toast.success(t("mint.txSuccess"), { id: toastId });
      }

      const createdTokenId = onChainTokenId ?? Date.now();
      setMintedTokenId(createdTokenId);

      // Resolver únicamente URLs reales de IPFS (nunca blob: ni objetos File locales)
      const ipfsPhotos = (
        result.photoGatewayUrls?.length > 0
          ? result.photoGatewayUrls
          : (result.photoUris || result.photoCids || [])
      )
        .map((u) => resolveIpfsUrl(u))
        .filter(Boolean);

      // Agregar al catálogo local para visualización y descarga inmediata en el Marketplace
      if (onDesignMinted) {
        onDesignMinted({
          tokenId: createdTokenId,
          title: safeTitle,
          author: safeAuthor,
          creatorAddress: address || "",
          description:
            safeDescription ||
            "Diseño 3D subido a Pinata IPFS desde BlockMaker Studio.",
          priceEth: normalizedPriceEth,
          royaltyBps: Math.round((parseFloat(royaltyPercent) || 5) * 100),
          totalMinted: parseInt(initialSupply, 10) || 1,
          format: result.format,
          fileSize: file.size || 0,
          licenseType: "ERC-1155",
          ipRights: result.ipRights || ipRights,
          category: safeCategory,
          trending: true,
          originalFileName: file.name,
          modelCid: result.modelCid,
          modelUrl: resolveIpfsUrl(result.modelCid) || result.modelGatewayUrl,
          image: ipfsPhotos[0] || "",
          photoCids: result.photoCids || [],
          photoUris: result.photoUris || [],
          photos: ipfsPhotos,
          metadataUri: finalMetadataUri,
          color: "#6366F1",
          isDemo: !isContractDeployed,
          ownedByCurrentUser: true,
        });
      }
    } catch (err) {
      console.error("Error durante el Minting:", err);
      // Limpiar inmediatamente el estado en curso de "Paso 2/3..." para que no quede pegado como activo
      setStatusMessage("");

      const isMaxUses =
        err.code === "MAX_USES_EXCEEDED" ||
        err.status === 403 ||
        err.message?.includes("MAX_USES_EXCEEDED") ||
        err.message?.includes("usage limit") ||
        err.rawMessage?.includes("MAX_USES_EXCEEDED") ||
        err.rawMessage?.includes("usage limit");

      if (isMaxUses) {
        setErrorMessage(t("mint.errors.pinataMaxUses"));
        toast.error(t("mint.errors.pinataMaxUses"), { id: toastId, duration: 6000 });
      } else {
        setErrorMessage(
          err.shortMessage || err.message || t("mint.txCancelled")
        );
        toast.error(t("mint.txCancelled"), { id: toastId });
      }
    } finally {
      setIsMinting(false);
    }
  };

  const creatorNet = (isPriceValid ? numericPrice * 0.975 : 0).toFixed(4);
  const blockMakerFee = (isPriceValid ? numericPrice * 0.025 : 0).toFixed(4);
  const priceUsdEstimate = isPriceValid ? formatUsd(numericPrice) : null;
  const creatorNetUsd = isPriceValid ? formatUsd(numericPrice * 0.975) : null;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Columna Izquierda: Formulario de Subida a Pinata y Acuñación ERC-1155 */}
      <div className="lg:col-span-7 rounded-3xl bg-gray-900 p-6 sm:p-8 shadow-xl space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2">
          <div>
            <h2 className="text-xl font-bold text-white flex items-center gap-2">
              <Cpu className="w-5 h-5 text-indigo-400" />
              <span>{t("mint.studioTitle")}</span>
            </h2>
            <p className="text-xs text-gray-400 mt-1">
              {t("mint.studioSubtitle")}
            </p>
          </div>

          <button
            type="button"
            onClick={handleLoadSampleStl}
            disabled={isMinting || isConfirmed}
            className={`self-start sm:self-auto px-3.5 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-300 text-xs font-medium transition flex items-center gap-1.5 ${
              isMinting || isConfirmed ? "opacity-40 cursor-not-allowed" : ""
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>{t("upload.loadSample")}</span>
          </button>
        </div>

        {/* Selector claro de modalidad cuando no hay wallet conectada */}
        {!isConnected && (
          <div className="rounded-2xl bg-gray-950/90 border border-gray-800 p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-sm font-bold text-white">
                  {t("web2Upload.chooseModeTitle")}
                </h3>
                <p className="text-xs text-gray-400 mt-0.5">
                  {t("web2Upload.chooseModeSubtitle")}
                </p>
              </div>
              {isWeb2Mode && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/35 text-[11px] font-semibold text-cyan-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>{t("web2Upload.classicActiveBadge")}</span>
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Opción 1: Web3 (Wallet · Soneium Minato 1946) */}
              <div className="p-4 rounded-xl bg-indigo-950/30 border border-indigo-500/35 flex flex-col justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-indigo-300 text-xs font-bold">
                    <Wallet className="w-4 h-4 shrink-0" />
                    <span>{t("web2Upload.web3Title")}</span>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    {t("web2Upload.web3Desc")}
                  </p>
                </div>
                <ConnectButton.Custom>
                  {({ openConnectModal }) => (
                    <button
                      type="button"
                      onClick={openConnectModal}
                      className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition flex items-center justify-center gap-1.5"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                      <span>{t("web2Upload.web3Cta")}</span>
                    </button>
                  )}
                </ConnectButton.Custom>
              </div>

              {/* Opción 2: Creador Clásico (Google · Sin Wallet) */}
              <div
                className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                  isWeb2Mode
                    ? "bg-cyan-950/30 border-cyan-500/50"
                    : "bg-gray-900/80 border-gray-700/70"
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-cyan-300 text-xs font-bold">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{t("web2Upload.classicTitle")}</span>
                  </div>
                  <p className="text-[11px] text-gray-400 leading-relaxed">
                    {t("web2Upload.classicDesc")}
                  </p>
                </div>
                {isWeb2Mode ? (
                  <div className="py-2 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold flex items-center justify-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span className="truncate">{googleDisplayName || googleUser?.email}</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={signInWithGoogle}
                    className="w-full py-2 px-3 rounded-lg bg-white hover:bg-gray-100 text-gray-900 text-xs font-semibold transition flex items-center justify-center gap-2"
                  >
                    <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                      <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.3h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.64Z" />
                      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.95-2.91l-3.87-3c-1.07.72-2.45 1.15-4.08 1.15-3.14 0-5.8-2.12-6.75-4.97H1.25v3.1A12 12 0 0 0 12 24Z" />
                      <path fill="#FBBC05" d="M5.25 14.27A7.22 7.22 0 0 1 4.87 12c0-.79.14-1.56.38-2.27V6.63H1.25A12 12 0 0 0 0 12c0 1.94.46 3.77 1.25 5.37l4-3.1Z" />
                      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.23 0 12 0A12 12 0 0 0 1.25 6.63l4 3.1C6.2 6.87 8.86 4.75 12 4.75Z" />
                    </svg>
                    <span>{t("web2Upload.classicCta")}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleUploadAndMint} className="space-y-5">
          {isConfirmed && (
            <div className="p-3.5 rounded-2xl bg-emerald-950/40 border border-emerald-500/30 text-emerald-200 text-xs flex items-center gap-2.5 animate-fadeIn">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{t("mint.completedNotice")}</span>
            </div>
          )}

          <fieldset disabled={isMinting || isConfirmed} className="space-y-5">
          {/* 1. Título del Diseño (Punto 1 - Arriba de todo) */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300 mb-1.5">
              {t("mint.designTitle")}
            </label>
            <input
              type="text"
              required
              placeholder={t("mint.designTitlePlaceholder")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500 shadow-sm transition"
            />
          </div>

          {/* 2. Dropzone de Archivo 3D con soporte Click + Drag & Drop (Punto 2) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label
                htmlFor="3d-model-file-input"
                className="block text-xs font-semibold uppercase tracking-wider text-slate-300 cursor-pointer"
              >
                {t("upload.title")}
              </label>
              {file && (
                <span className="text-[11px] font-medium text-emerald-400">
                  .{fileFormat} · {(file.size / 1024).toFixed(1)} KB
                </span>
              )}
            </div>

            <label
              htmlFor="3d-model-file-input"
              id="model-dropzone"
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(true);
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!e.currentTarget.contains(e.relatedTarget)) {
                  setIsDragging(false);
                }
              }}
              onDrop={handleDrop}
              className={`flex flex-col items-center justify-center w-full h-32 rounded-2xl border-2 border-dashed transition cursor-pointer p-4 text-center select-none ${
                isDragging
                  ? "border-indigo-400 bg-indigo-950/60 scale-[1.01] shadow-lg shadow-indigo-500/20 ring-2 ring-indigo-500/30"
                  : "border-slate-700 hover:border-indigo-500 bg-slate-900/60 hover:bg-slate-900/90"
              }`}
            >
              <Upload
                className={`w-6 h-6 mb-1.5 transition pointer-events-none ${
                  isDragging ? "text-indigo-300 scale-110" : "text-indigo-400"
                }`}
              />
              {file ? (
                <div className="space-y-0.5 pointer-events-none">
                  <p className="text-sm font-semibold text-emerald-400">
                    {file.name}
                  </p>
                  <p className="text-xs text-slate-400">
                    {(file.size / 1024).toFixed(1)} KB · {t("upload.format")} .{fileFormat} · {t("upload.previewing")}
                  </p>
                </div>
              ) : (
                <div className="space-y-0.5 pointer-events-none">
                  <p className="text-sm font-medium text-slate-200">
                    {isDragging
                      ? "Soltar archivo 3D aquí (.STL, .3MF, .SCAD)"
                      : t("upload.dropzone")}
                  </p>
                  <p className="text-xs text-slate-400">
                    {t("upload.dropzoneHint")}
                  </p>
                </div>
              )}
              <input
                ref={fileInputRef}
                id="3d-model-file-input"
                type="file"
                accept=".stl,.3mf,.scad,.STL,.3MF,.SCAD"
                onClick={(e) => {
                  e.target.value = "";
                }}
                onChange={(e) => {
                  const selected = e.target.files?.[0];
                  if (selected) {
                    handleFileChange(selected);
                  }
                }}
                className="hidden"
              />
            </label>
          </div>

          {/* 3. Carga de Fotos Reales del Producto Impreso (Punto 3 con soporte Drag & Drop) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!isCompressingPhotos) setIsDraggingPhotos(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setIsDraggingPhotos(false);
            }}
            onDrop={handlePhotoDrop}
            className={`p-2.5 rounded-2xl transition border ${
              isDraggingPhotos
                ? "border-cyan-400 bg-cyan-950/20 ring-2 ring-cyan-500/30"
                : "border-transparent"
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-300">
                {t("upload.photosTitle")}
              </label>
              <span
                className={`text-[11px] font-medium ${
                  photoFiles.length === 0 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {t("upload.photosCount", { count: photoFiles.length })}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {photoPreviews.map((url, idx) => (
                <div
                  key={url}
                  onClick={() => {
                    setActivePhotoIndex(idx);
                    setPreviewTab("photos");
                  }}
                  className="relative h-24 rounded-xl overflow-hidden border border-slate-700 group cursor-pointer bg-slate-900"
                >
                  <img
                    src={url}
                    alt={t("upload.photoN", { n: idx + 1 })}
                    className="w-full h-full object-cover group-hover:scale-105 transition"
                  />
                  <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/70 text-[10px] text-white">
                    {idx === 0 ? t("upload.cover") : t("upload.photoN", { n: idx + 1 })}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleRemovePhoto(idx);
                    }}
                    className="absolute top-1 right-1 p-1 rounded-full bg-rose-600/90 text-white hover:bg-rose-500 transition"
                    title={t("upload.removePhoto")}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}

              {photoFiles.length < 4 && (
                <label
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isCompressingPhotos) setIsDraggingPhotos(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsDraggingPhotos(false);
                  }}
                  onDrop={handlePhotoDrop}
                  className={`flex flex-col items-center justify-center h-24 rounded-xl border-2 border-dashed transition p-2 text-center ${
                    isCompressingPhotos
                      ? "border-slate-700 opacity-60 cursor-wait pointer-events-none"
                      : isDraggingPhotos
                      ? "border-cyan-400 bg-cyan-950/60 scale-[1.02] cursor-copy shadow-lg shadow-cyan-500/20"
                      : "border-slate-700 hover:border-cyan-500 bg-slate-900/50 hover:bg-slate-900 cursor-pointer"
                  }`}
                >
                  {isCompressingPhotos ? (
                    <>
                      <Loader2 className="w-5 h-5 text-cyan-400 mb-1 animate-spin" />
                      <span className="text-[11px] font-medium text-slate-300">
                        {t("upload.compressing")}
                      </span>
                      <span className="text-[10px] text-cyan-400">
                        {t("upload.compressingHint")}
                      </span>
                    </>
                  ) : (
                    <>
                      <ImagePlus className={`w-5 h-5 mb-1 transition ${isDraggingPhotos ? "text-cyan-300 scale-110" : "text-cyan-400"}`} />
                      <span className="text-[11px] font-medium text-slate-300">
                        {isDraggingPhotos ? "Soltar fotos aquí" : t("upload.addPhoto")}
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {isDraggingPhotos ? "JPG, PNG, WebP" : t("upload.photoFormats")}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    disabled={isCompressingPhotos}
                    onClick={(e) => {
                      e.target.value = "";
                    }}
                    onChange={(e) => handlePhotoSelect(e.target.files)}
                    className="hidden"
                  />
                </label>
              )}
            </div>

            {photoFiles.length === 0 && (
              <p className="text-[11px] text-amber-400 mt-2 flex items-center gap-1.5">
                <span>⚠️</span>
                <span>{t("upload.photoRequired")}</span>
              </p>
            )}
          </div>

          {/* 4. Autor y Categoría */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t("mint.author")}
              </label>
              <input
                type="text"
                required
                placeholder={t("mint.authorPlaceholder")}
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t("mint.category")}
              </label>
              <select
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
              >
                <option value="" disabled hidden>
                  {t("mint.selectCategory")}
                </option>
                <option value="Hogar">{t("mint.categories.home")}</option>
                <option value="Juguetes y juegos">{t("mint.categories.toys")}</option>
                <option value="Herramientas">{t("mint.categories.tools")}</option>
                <option value="Pasatiempo y DIY">{t("mint.categories.diy")}</option>
                <option value="Arte">{t("mint.categories.art")}</option>
              </select>
            </div>
          </div>

          {/* Descripción */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-medium text-slate-300">
                {t("mint.description")}
              </label>
              <span
                className={`text-[10px] font-mono ${
                  description.trim().length < 50
                    ? "text-amber-400"
                    : "text-emerald-400"
                }`}
              >
                {t("mint.minChars", { count: description.trim().length })}
              </span>
            </div>
            <textarea
              rows={3}
              required
              placeholder={t("mint.descriptionPlaceholder")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
            />
          </div>

          {/* 5. Perfil de Impresión / Altura de Capa y Relleno */}
          <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-200">
                {t("mint.printProfile")}
              </label>
              <span className="text-[10px] text-indigo-400 font-mono font-medium">
                {layerHeight === "custom" ? (customLayerHeight || "0.20 mm") : layerHeight} · {infill === "custom" ? `${customInfill || "10"}%` : infill} infill
              </span>
            </div>

            <div className="space-y-3.5">
              {/* Altura de Capa (Layer Height) ordenada de menor a mayor */}
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                  {t("mint.layerHeight")}
                </label>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                  {[
                    { label: "0.08", val: "0.08 mm", hint: "Extra Fine" },
                    { label: "0.12", val: "0.12 mm", hint: "Ultra" },
                    { label: "0.16", val: "0.16 mm", hint: "Fine" },
                    { label: "0.20", val: "0.20 mm", hint: "Std" },
                    { label: "0.24", val: "0.24 mm", hint: "Draft+" },
                    { label: "0.28", val: "0.28 mm", hint: "Draft" },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setLayerHeight(opt.val)}
                      className={`py-2 px-1 rounded-xl text-xs font-semibold flex flex-col items-center transition border ${
                        layerHeight === opt.val
                          ? "bg-indigo-600/30 border-indigo-500 text-indigo-200 shadow-sm shadow-indigo-500/20"
                          : "bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                      }`}
                    >
                      <span className="font-mono text-xs font-bold">{opt.label}</span>
                      <span className="text-[9px] opacity-75">{opt.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Relleno (Infill) con presets y opción Personalizado / Custom */}
              <div>
                <label className="block text-[11px] font-medium text-slate-400 mb-1.5">
                  {t("mint.infill")}
                </label>
                <div className="grid grid-cols-5 gap-1.5">
                  {["15%", "20%", "40%", "100%"].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setInfill(opt)}
                      className={`py-2 px-1 rounded-xl text-xs font-semibold flex flex-col items-center transition border ${
                        infill === opt
                          ? "bg-cyan-600/30 border-cyan-500 text-cyan-200 shadow-sm shadow-cyan-500/20"
                          : "bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                      }`}
                    >
                      <span className="font-mono text-xs font-bold">{opt}</span>
                      <span className="text-[9px] opacity-75">{opt === "100%" ? "Sólido" : "Infill"}</span>
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() => {
                      setInfill("custom");
                      if (!customInfill) setCustomInfill("10");
                    }}
                    className={`py-2 px-1 rounded-xl text-xs font-semibold flex flex-col items-center transition border ${
                      infill === "custom"
                        ? "bg-cyan-600/30 border-cyan-500 text-cyan-200 shadow-sm shadow-cyan-500/20"
                        : "bg-slate-950/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                    }`}
                  >
                    <span className="font-mono text-xs font-bold">
                      {infill === "custom" && customInfill ? `${customInfill}%` : t("mint.custom", { defaultValue: "Custom" })}
                    </span>
                    <span className="text-[9px] opacity-75">{t("mint.custom", { defaultValue: "Manual" })}</span>
                  </button>
                </div>

                {/* Campo numérico cuando se selecciona Personalizado */}
                {infill === "custom" && (
                  <div className="mt-2.5 p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-3 animate-fadeIn">
                    <span className="text-[11px] text-slate-400">
                      {t("mint.customInfill", { defaultValue: "Relleno exacto (0 - 100%):" })}
                    </span>
                    <div className="relative flex items-center w-28">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        placeholder="10"
                        value={customInfill}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/[^0-9]/g, "");
                          if (raw === "") {
                            setCustomInfill("");
                          } else {
                            const val = Math.min(100, Math.max(0, parseInt(raw, 10)));
                            setCustomInfill(String(val));
                          }
                        }}
                        className="w-full px-3 py-1.5 pr-7 rounded-lg bg-slate-900 border border-slate-700 text-white text-xs font-mono text-center focus:outline-none focus:border-cyan-500"
                      />
                      <span className="absolute right-2.5 text-xs text-slate-400 font-mono font-semibold pointer-events-none">
                        %
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Parámetros Económicos (Web3) o Modo de Acceso (Creador Clásico Web2) */}
          {isWeb2Mode ? (
            <div className="p-4 rounded-2xl bg-slate-900/90 border border-cyan-500/30 space-y-3">
              <label className="block text-xs font-semibold text-cyan-300 uppercase tracking-wider">
                {t("web2Upload.accessModeTitle")}
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setAccessMode("preview_only")}
                  className={`p-3.5 rounded-xl border text-left transition space-y-1 ${
                    accessMode === "preview_only"
                      ? "bg-cyan-500/15 border-cyan-400 text-white shadow-sm"
                      : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Eye className="w-4 h-4 text-cyan-400 shrink-0" />
                    <span>{t("web2Upload.previewOnlyTitle")}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t("web2Upload.previewOnlyDesc")}
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setAccessMode("personal_free")}
                  className={`p-3.5 rounded-xl border text-left transition space-y-1 ${
                    accessMode === "personal_free"
                      ? "bg-emerald-500/15 border-emerald-400 text-white shadow-sm"
                      : "bg-slate-950/70 border-slate-800 text-slate-300 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center gap-2 text-xs font-bold">
                    <Download className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>{t("web2Upload.personalFreeTitle")}</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    {t("web2Upload.personalFreeDesc")}
                  </p>
                </button>
              </div>

              {accessMode === "personal_free" && (
                <div className="p-3 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-xs flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="font-medium">{t("web2Upload.personalFreeWarning")}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Parámetros Económicos (ERC-1155 & ERC-2981) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {t("mint.price")}
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="text"
                      inputMode="decimal"
                      placeholder="0.005"
                      value={priceEth}
                      onChange={handlePriceChange}
                      aria-invalid={!isPriceValid}
                      className={`w-full pl-3.5 pr-12 py-2.5 rounded-xl bg-slate-900 border text-white text-sm font-mono focus:outline-none transition ${
                        !isPriceValid
                          ? "border-rose-500/70 focus:border-rose-400"
                          : "border-slate-700 focus:border-indigo-500"
                      }`}
                    />
                    <span className="absolute right-3.5 text-xs font-mono font-semibold text-slate-400 pointer-events-none select-none">
                      ETH
                    </span>
                  </div>
                  {!isPriceValid ? (
                    <p className="mt-1.5 text-[11px] text-rose-400">
                      {t("mint.errors.invalidPrice")}
                    </p>
                  ) : priceUsdEstimate ? (
                    <p className="mt-1.5 text-[11px] font-mono text-slate-400">
                      {priceUsdEstimate}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {t("mint.supply")}
                  </label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={initialSupply}
                    onChange={(e) => setInitialSupply(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {t("mint.royalties")}
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="20"
                    required
                    value={royaltyPercent}
                    onChange={(e) => setRoyaltyPercent(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-white text-sm focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Resumen de Regla de Negocio 2.5% / 97.5% */}
              <div className="p-4 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-1.5 text-xs">
                <div className="font-semibold text-slate-200 mb-1">
                  {t("mint.feeSplitTitle")}
                </div>
                <div className="flex justify-between gap-2 text-emerald-400">
                  <span>{t("mint.creatorShareLabel")}</span>
                  <span className="font-mono font-semibold text-right">
                    {creatorNet} Testnet ETH
                    {creatorNetUsd ? (
                      <span className="text-emerald-300/80 font-normal">
                        {" "}· {creatorNetUsd}
                      </span>
                    ) : null}
                  </span>
                </div>
                <div className="flex justify-between text-indigo-400">
                  <span>{t("mint.marketplaceFeeLabel")}</span>
                  <span className="font-mono font-semibold">{blockMakerFee} Testnet ETH</span>
                </div>
                <p className="text-[10px] text-amber-300/80 pt-1">
                  {t("market.testnetEthNote")}
                </p>
              </div>
            </>
          )}
          </fieldset>

          {/* Mensajes de Error o Progreso */}
          {(errorMessage || contractError) && (
            <div className="space-y-2.5">
              <div className="p-4 rounded-2xl bg-rose-950/60 border border-rose-500/40 text-rose-200 text-xs flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>
                  {errorMessage ||
                    contractError?.shortMessage ||
                    contractError?.message}
                </span>
              </div>

              {/* Si ya hay archivos subidos a Pinata en memoria, avisar que no se pierden */}
              {(pinnedProgress.modelResult || pinnedProgress.uploadedPhotos?.length > 0) && (
                <div className="p-3.5 rounded-2xl bg-indigo-950/40 border border-indigo-500/30 text-indigo-300 text-xs flex items-center gap-2 animate-fadeIn">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>{t("mint.preservedIpfs")}</span>
                </div>
              )}
            </div>
          )}

          {statusMessage && !isConfirmed && (
            <div className="p-4 rounded-2xl bg-indigo-950/60 border border-indigo-500/40 text-indigo-200 text-xs flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 shrink-0 text-indigo-400 animate-pulse" />
              <span>{statusMessage}</span>
            </div>
          )}

          {/* Estado Confirmado (Post-Mint) */}
          {isConfirmed ? (
            <div className="rounded-2xl bg-gradient-to-br from-emerald-950/80 via-gray-900 to-gray-950 border-2 border-emerald-500/60 p-5 sm:p-6 shadow-2xl shadow-emerald-950/50 space-y-4 animate-fadeIn">
              {/* Encabezado con ícono verde de tilde */}
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-400 shrink-0 shadow-lg shadow-emerald-900/30">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                </div>
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[10px] font-mono font-bold tracking-wider text-emerald-300 uppercase">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>
                      {savedAsWeb2
                        ? t("web2Upload.web2SuccessBadge")
                        : t("mint.confirmedBadge")}
                    </span>
                  </div>
                  <h3 className="text-base sm:text-lg font-bold text-white tracking-tight">
                    {savedAsWeb2
                      ? t("web2Upload.web2SuccessTitle")
                      : t("mint.confirmedTitle")}
                  </h3>
                  <p className="text-xs text-gray-300 leading-relaxed">
                    {savedAsWeb2
                      ? t("web2Upload.web2SuccessSubtitle")
                      : t("mint.confirmedSubtitle")}
                  </p>
                </div>
              </div>

              {/* Enlaces de IPFS y Blockchain conservados */}
              <div className="p-3.5 rounded-xl bg-gray-950/80 border border-emerald-500/30 space-y-2 font-mono text-[11px]">
                {ipfsResult?.modelCid && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-300 truncate">
                      {t("mint.modelCidLabel")} {ipfsResult.modelCid}
                    </span>
                    <a
                      href={ipfsResult.modelGatewayUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 shrink-0 font-sans font-semibold text-xs transition"
                    >
                      <span>{t("mint.viewOnIpfs")}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {ipfsResult?.photoUris?.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-cyan-300 truncate">
                      {t("mint.photosPinned", { count: ipfsResult.photoUris.length })}
                    </span>
                    {ipfsResult.photoGatewayUrls?.[0] && (
                      <a
                        href={ipfsResult.photoGatewayUrls[0]}
                        target="_blank"
                        rel="noreferrer"
                        className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 shrink-0 font-sans font-semibold text-xs transition"
                      >
                        <span>{t("mint.viewOnIpfs")}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}

                {ipfsResult?.metadataUri && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-gray-300 truncate">
                      {t("mint.metadataUriLabel")} {ipfsResult.metadataUri}
                    </span>
                    <a
                      href={ipfsResult.metadataGatewayUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1 shrink-0 font-sans font-semibold text-xs transition"
                    >
                      <span>{t("mint.viewJson")}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}

                {fileSha256 && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-800/80">
                    <span className="text-cyan-300 truncate">
                      {t("web2Upload.sha256Label")} {fileSha256}
                    </span>
                  </div>
                )}

                {txHash && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-800/80">
                    <span className="text-emerald-300 truncate">
                      {t("mint.txHashLabel")} {txHash.slice(0, 10)}...{txHash.slice(-8)}
                    </span>
                    <a
                      href={`https://soneium-minato.blockscout.com/tx/${txHash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-cyan-400 hover:text-cyan-300 inline-flex items-center gap-1 shrink-0 font-sans font-semibold text-xs transition"
                    >
                      <span>{t("mint.viewOnBlockscout")}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                )}
              </div>

              {/* Botones de acción claros */}
              <div className="pt-2 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      navigate(mintedTokenId ? `/model/${mintedTokenId}` : "/")
                    }
                    className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-emerald-900/30 transition flex items-center justify-center gap-2"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{t("mint.viewInMarketplace")}</span>
                  </button>

                  {address && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/creator/${encodeURIComponent(address)}`)
                      }
                      className="w-full py-3 px-4 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 hover:text-white font-semibold text-xs sm:text-sm border border-gray-700/60 shadow-md transition flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4 text-indigo-400" />
                      <span>{t("mint.viewMyProfile")}</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleResetForm}
                  className="w-full py-2.5 px-4 rounded-xl bg-gray-900/90 hover:bg-gray-800 text-gray-400 hover:text-gray-200 font-medium text-xs border border-gray-800 transition flex items-center justify-center gap-2"
                >
                  <Wand2 className="w-3.5 h-3.5" />
                  <span>{t("mint.mintAnother")}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Resultado intermedio de IPFS Pinata antes de confirmar */}
              {ipfsResult && (
                <div className="p-4 rounded-2xl bg-emerald-950/40 border border-emerald-500/40 text-xs space-y-2">
                  <div className="flex items-center gap-2 text-emerald-300 font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{t("mint.ipfsSuccessTitle")}</span>
                  </div>
                  <div className="space-y-1 text-slate-300 font-mono text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {t("mint.modelCidLabel")} {ipfsResult.modelCid}
                      </span>
                      <a
                        href={ipfsResult.modelGatewayUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline inline-flex items-center gap-1 shrink-0"
                      >
                        <span>{t("mint.viewOnIpfs")}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                    {ipfsResult.photoUris?.length > 0 && (
                      <div className="text-cyan-300">
                        {t("mint.photosPinned", { count: ipfsResult.photoUris.length })}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate">
                        {t("mint.metadataUriLabel")} {ipfsResult.metadataUri}
                      </span>
                      <a
                        href={ipfsResult.metadataGatewayUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 hover:underline inline-flex items-center gap-1 shrink-0"
                      >
                        <span>{t("mint.viewJson")}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>
                </div>
              )}

              {isWrongNetwork ? (
                <div className="space-y-3 p-4 rounded-2xl bg-amber-950/40 border border-amber-500/40 shadow-xl">
                  <div className="flex items-center gap-2.5 text-amber-300 text-xs sm:text-sm font-semibold">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
                    <span>{t("wallet.wrongNetworkTitle")}</span>
                  </div>
                  <p className="text-xs text-amber-200/90 leading-relaxed">
                    {t("wallet.wrongNetworkBanner")}
                  </p>
                  <button
                    type="button"
                    disabled={isSwitchingChain}
                    onClick={async () => {
                      try {
                        await switchToSoneiumMinato({ switchChainAsync });
                        toast.success(t("wallet.networkSwitched"));
                      } catch (err) {
                        if (
                          err?.code !== 4001 &&
                          !err?.message?.includes("rejected")
                        ) {
                          toast.error(t("wallet.networkSwitchError"));
                        }
                      }
                    }}
                    className="w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-amber-600 to-rose-600 hover:from-amber-500 hover:to-rose-500 text-white font-semibold text-sm shadow-xl shadow-amber-600/25 transition flex items-center justify-center gap-2"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${
                        isSwitchingChain ? "animate-spin" : ""
                      }`}
                    />
                    <span>
                      {isSwitchingChain
                        ? t("wallet.switchingNetwork")
                        : t("wallet.switchNetworkToMint")}
                    </span>
                  </button>
                </div>
              ) : (
                <button
                  type="submit"
                  disabled={isMinting || !file || photoFiles.length === 0}
                  className={`w-full py-3.5 px-6 rounded-2xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-semibold text-sm shadow-xl shadow-indigo-600/25 transition flex items-center justify-center gap-2.5 ${
                    isMinting || !file || photoFiles.length === 0
                      ? "opacity-50 cursor-not-allowed"
                      : ""
                  }`}
                >
                  {isMinting ? (
                    <>
                      <svg
                        className="animate-spin h-4 w-4 text-white shrink-0"
                        xmlns="http://www.w3.org/2000/svg"
                        fill="none"
                        viewBox="0 0 24 24"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          stroke="currentColor"
                          strokeWidth="4"
                        />
                        <path
                          className="opacity-75"
                          fill="currentColor"
                          d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                        />
                      </svg>
                      <span>{t("mint.minting")}</span>
                    </>
                  ) : (
                    <>
                      <FileCode2 className="w-4 h-4" />
                      <span>
                        {isWeb2Mode ? t("web2Upload.submitWeb2") : t("mint.submit")}
                      </span>
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </form>
      </div>

      {/* Columna Derecha: Previsualización Híbrida (3D Interactivo + Fotos Reales) */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-3xl bg-gray-900 p-6 shadow-xl space-y-4 lg:sticky lg:top-24">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">
                {t("mint.previewTitle")}
              </h3>
              <p className="text-xs text-emerald-400 font-medium">
                {file
                  ? t("mint.previewFileLoaded", {
                      name: file.name,
                      size: (file.size / 1024).toFixed(1),
                    })
                  : t("mint.previewDemoHint")}
              </p>
            </div>

            {/* Selector entre Visor 3D y Fotos Reales */}
            <div className="flex items-center gap-1 p-1 rounded-xl bg-gray-950 text-xs">
              <button
                type="button"
                onClick={() => setPreviewTab("3d")}
                className={`px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1 ${
                  previewTab === "3d"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Box className="w-3.5 h-3.5" />
                <span>3D</span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab("photos")}
                className={`px-2.5 py-1 rounded-lg font-medium transition flex items-center gap-1 ${
                  previewTab === "photos"
                    ? "bg-cyan-600 text-white"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{t("mint.tabPhotos", { count: photoPreviews.length })}</span>
              </button>
            </div>
          </div>

          {previewTab === "3d" ? (
            <ModelViewer
              modelFile={file}
              modelUrl={ipfsResult?.modelGatewayUrl}
              presetFallback="soneiumLogo"
              initialColor="#6366F1"
              compact={false}
              heightClass="h-[460px] sm:h-[500px]"
            />
          ) : photoPreviews.length > 0 ? (
            <div className="space-y-3">
              <div className="relative h-[400px] sm:h-[440px] w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-800 flex items-center justify-center">
                <img
                  src={photoPreviews[activePhotoIndex] || photoPreviews[0]}
                  alt="Vista previa foto real"
                  className="max-h-full max-w-full object-contain"
                />
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/75 border border-slate-700 text-[11px] text-cyan-300">
                  {t("mint.realPhotoBadge", {
                    current: activePhotoIndex + 1,
                    total: photoPreviews.length,
                  })}
                </span>
              </div>
              {photoPreviews.length > 1 && (
                <div className="flex items-center gap-2 justify-center">
                  {photoPreviews.map((thumb, i) => (
                    <button
                      key={thumb}
                      type="button"
                      onClick={() => setActivePhotoIndex(i)}
                      className={`w-14 h-14 rounded-lg overflow-hidden border-2 transition ${
                        i === activePhotoIndex
                          ? "border-cyan-400 scale-105"
                          : "border-slate-700 opacity-60 hover:opacity-100"
                      }`}
                    >
                      <img
                        src={thumb}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="h-[460px] sm:h-[500px] rounded-2xl bg-slate-950/80 border border-slate-800 flex flex-col items-center justify-center p-6 text-center space-y-2">
              <Camera className="w-8 h-8 text-slate-500" />
              <p className="text-sm font-medium text-slate-300">
                {t("mint.noPhotosYetTitle")}
              </p>
              <p className="text-xs text-slate-500 max-w-xs">
                {t("mint.noPhotosYetHint")}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

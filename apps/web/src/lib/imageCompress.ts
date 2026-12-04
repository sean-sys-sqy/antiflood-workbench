/** Client-side canvas photo compression for weak-network field & citizen uploads. */

export interface CompressedImageResult {
  file: File;
  originalBytes: number;
  compressedBytes: number;
}

export async function compressImageForUpload(
  file: File,
  maxEdge = 1280,
  quality = 0.82
): Promise<CompressedImageResult> {
  const originalBytes = file.size;
  if (typeof window === "undefined" || !file.type.startsWith("image/")) {
    return { file, originalBytes, compressedBytes: originalBytes };
  }

  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(reader.error || new Error("File read failed"));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image decode failed"));
      image.src = dataUrl;
    });

    const scale = Math.min(1, maxEdge / Math.max(img.width, img.height, 1));
    const targetW = Math.max(1, Math.round(img.width * scale));
    const targetH = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return { file, originalBytes, compressedBytes: originalBytes };
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/jpeg", quality)
    );
    if (!blob || blob.size >= originalBytes) {
      return { file, originalBytes, compressedBytes: originalBytes };
    }

    const cleanBase = file.name.replace(/\.[^.]+$/, "") || "flood_photo";
    const compressedFile = new File([blob], `${cleanBase}.jpg`, {
      type: "image/jpeg",
      lastModified: Date.now(),
    });
    return {
      file: compressedFile,
      originalBytes,
      compressedBytes: compressedFile.size,
    };
  } catch {
    return { file, originalBytes, compressedBytes: originalBytes };
  }
}

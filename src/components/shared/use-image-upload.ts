'use client';

import { useState, useRef, useCallback, useEffect, ChangeEvent, DragEvent } from 'react';
import type { Area, Point } from 'react-easy-crop';
import { useTranslations } from 'next-intl';
import { logger } from '@/lib/logger';
import { compressImage } from '@/lib/image-compress';
import { getCroppedBlob } from './image-crop';
import { markImageUploadPending } from './pending-image-upload';

interface UseImageUploadParams {
  onChange: (value: string) => void;
  value: string;
  bucket: string;
  aspect: number;
  maxWidth: number;
}

export function useImageUpload({
  onChange,
  value,
  bucket,
  aspect,
  maxWidth,
}: UseImageUploadParams) {
  const tc = useTranslations('common');
  const [isLoading, setIsLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const replaceInputRef = useRef<HTMLInputElement>(null);

  // Crop state
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  // Track if we're re-cropping an existing image
  const [isRecrop, setIsRecrop] = useState(false);

  // Recadrage ouvert ou envoi en cours: la photo n'est pas encore dans le formulaire.
  const busy = cropSrc !== null || isLoading;
  useEffect(() => (busy ? markImageUploadPending() : undefined), [busy]);

  const onCropComplete = useCallback((_: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const resetCrop = () => {
    setCropSrc(null);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setCroppedAreaPixels(null);
    setIsRecrop(false);
  };

  /** Read a File as a data URL and open the cropper */
  const openCropper = (file: File) => {
    setError(null);

    const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Format non supporte. Utilisez JPG, PNG ou WebP.');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setError("L'image doit faire moins de 10Mo");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      setCropSrc(reader.result as string);
      setCrop({ x: 0, y: 0 });
      setZoom(1);
    };
    reader.readAsDataURL(file);
  };

  /** The cropper could not decode the file (e.g. a text file renamed .png). */
  const onCropImageError = () => {
    resetCrop();
    setError(tc('imageNotReadable'));
  };

  /** Open cropper with the current uploaded image for re-editing */
  const openRecrop = () => {
    if (!value) return;
    setError(null);
    setCropSrc(value);
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setIsRecrop(true);
  };

  /** Crop, compress, and upload */
  const handleCropAndUpload = async () => {
    if (!cropSrc || !croppedAreaPixels) return;
    setError(null);
    setIsLoading(true);
    let serverMessage = '';
    try {
      const croppedBlob = await getCroppedBlob(cropSrc, croppedAreaPixels);

      const compressed = await compressImage(croppedBlob, {
        maxWidth,
        maxHeight: Math.round(maxWidth / aspect),
        quality: 0.85,
        type: 'image/jpeg',
      });

      // Upload via /api/upload: la route derive le tenant de la SESSION et range
      // le fichier sous `<tenant_id>/...`. L'upload direct depuis le navigateur
      // ecrivait a plat, sans dossier tenant - c'est ce qui rendait les photos
      // modifiables et supprimables par n'importe quel autre restaurant.
      const formData = new FormData();
      formData.append('file', compressed, 'image.jpg');
      formData.append('bucket', bucket);
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: '' }));
        // Message deja en francais renvoye par la route: on l'affiche tel quel.
        serverMessage = typeof err.error === 'string' ? err.error : '';
        throw new Error(serverMessage || 'Upload failed');
      }
      const { url } = await res.json();

      onChange(url);
      resetCrop();
    } catch (err: unknown) {
      logger.error('Upload error', err);
      setError(serverMessage || "Erreur lors du telechargement de l'image");
    } finally {
      setIsLoading(false);
    }
  };

  const onFileSelect = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      openCropper(e.target.files[0]);
    }
    if (e.target) e.target.value = '';
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      openCropper(e.dataTransfer.files[0]);
    }
  };

  return {
    isLoading,
    isDragging,
    error,
    fileInputRef,
    replaceInputRef,
    cropSrc,
    crop,
    zoom,
    isRecrop,
    setCrop,
    setZoom,
    onCropComplete,
    resetCrop,
    onCropImageError,
    openRecrop,
    handleCropAndUpload,
    onFileSelect,
    onDragOver,
    onDragLeave,
    onDrop,
  };
}

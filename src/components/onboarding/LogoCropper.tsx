'use client';

import { useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import Cropper from 'react-easy-crop';
import type { Area, Point } from 'react-easy-crop';
import {
  Cancel01Icon,
  Loading03Icon,
  Tick02Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
} from '@hugeicons/core-free-icons';

import { Ico } from './onboarding-ui';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { compressImage } from '@/lib/image-compress';
import { withOnboardingSite } from '@/lib/onboarding/site-param';

interface LogoCropperProps {
  imageSrc: string;
  onComplete: (publicUrl: string) => void;
  onCancel: () => void;
  onError?: (message: string) => void;
}

/** Turn the pixel crop from react-easy-crop into a Blob */
async function getCroppedBlob(imageSrc: string, pixelCrop: Area): Promise<Blob> {
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.addEventListener('load', () => resolve(img));
    img.addEventListener('error', reject);
    img.src = imageSrc;
  });

  const canvas = document.createElement('canvas');
  canvas.width = pixelCrop.width;
  canvas.height = pixelCrop.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');

  ctx.drawImage(
    image,
    pixelCrop.x,
    pixelCrop.y,
    pixelCrop.width,
    pixelCrop.height,
    0,
    0,
    pixelCrop.width,
    pixelCrop.height,
  );

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas toBlob failed'));
      },
      'image/png',
      1,
    );
  });
}

export function LogoCropper({ imageSrc, onComplete, onCancel, onError }: LogoCropperProps) {
  const tc = useTranslations('common');
  const to = useTranslations('onboarding');
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [applying, setApplying] = useState(false);

  const onCropComplete = useCallback((_: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const handleApply = async () => {
    if (!croppedAreaPixels) return;
    setApplying(true);
    try {
      const croppedBlob = await getCroppedBlob(imageSrc, croppedAreaPixels);
      const compressed = await compressImage(croppedBlob, {
        maxWidth: 512,
        maxHeight: 512,
        quality: 0.8,
        type: 'image/jpeg',
      });
      // Upload via API route (uses admin client server-side to bypass RLS)
      const formData = new FormData();
      formData.append('file', compressed, 'logo.jpg');
      formData.append('bucket', 'logos');
      const res = await fetch(withOnboardingSite('/api/upload'), {
        method: 'POST',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error || 'Upload failed');
      }
      const { url } = await res.json();
      onComplete(url);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed';
      onError?.(message);
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-4">
      <div className="w-full max-w-md rounded-2xl bg-app-card overflow-hidden border border-app-border">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-app-border">
          <h3 className="font-bold text-app-text">{to('cropTitle')}</h3>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={tc('aria.close')}
            onClick={onCancel}
            disabled={applying}
            className="p-1.5 rounded-xl text-app-text-muted hover:text-app-text-secondary hover:bg-app-elevated transition-colors h-11 w-11"
          >
            <Ico icon={Cancel01Icon} size={20} />
          </Button>
        </div>

        {/* Cropper Area */}
        <div className="relative w-full h-72 bg-black">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            aspect={1}
            cropShape="rect"
            showGrid={false}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onCropComplete={onCropComplete}
          />
        </div>

        {/* Zoom Controls */}
        <div className="px-5 py-4 border-b border-app-border">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={tc('aria.zoomOut')}
              onClick={() => setZoom((z) => Math.max(1, z - 0.1))}
              className="p-2 rounded-xl border border-app-border text-app-text-secondary hover:bg-app-elevated transition-colors h-10 w-10"
            >
              <Ico icon={ZoomOutAreaIcon} />
            </Button>
            <Slider
              min={1}
              max={3}
              step={0.05}
              value={[zoom]}
              onValueChange={(v) => setZoom(v[0])}
              aria-label={to('cropZoom')}
              className="flex-1"
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={tc('aria.zoomIn')}
              onClick={() => setZoom((z) => Math.min(3, z + 0.1))}
              className="p-2 rounded-xl border border-app-border text-app-text-secondary hover:bg-app-elevated transition-colors h-10 w-10"
            >
              <Ico icon={ZoomInAreaIcon} />
            </Button>
          </div>
        </div>

        {/* Actions */}
        <div className="flex gap-3 px-5 py-4">
          <Button
            type="button"
            variant="outline"
            className="flex-1 h-11 rounded-xl border-app-border"
            onClick={onCancel}
            disabled={applying}
          >
            {tc('cancel')}
          </Button>
          <Button
            type="button"
            className="flex-1 h-11 rounded-xl bg-accent text-accent-text font-bold hover:bg-accent-hover"
            onClick={handleApply}
            disabled={applying}
          >
            {applying ? (
              <>
                <Ico icon={Loading03Icon} className="mr-2 animate-spin" />
                {to('cropUploading')}
              </>
            ) : (
              <>
                <Ico icon={Tick02Icon} className="mr-2" />
                {to('cropApply')}
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

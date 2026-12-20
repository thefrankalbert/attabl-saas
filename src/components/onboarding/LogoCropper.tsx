'use client';

import { useState, useCallback } from 'react';
import { useTranslations } from 'next-intl';
import Cropper from 'react-easy-crop';
import type { Area, Point } from 'react-easy-crop';
import {
  Loading03Icon,
  RotateLeft01Icon,
  RotateRight01Icon,
  RefreshIcon,
  Tick02Icon,
  ZoomInAreaIcon,
  ZoomOutAreaIcon,
} from '@hugeicons/core-free-icons';

import { Ico } from './onboarding-ui';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getCroppedBlob } from '@/components/shared/image-crop';
import { Slider } from '@/components/ui/slider';
import { compressImage } from '@/lib/image-compress';
import { withOnboardingSite } from '@/lib/onboarding/site-param';

interface LogoCropperProps {
  imageSrc: string;
  onComplete: (publicUrl: string) => void;
  onCancel: () => void;
  onError?: (message: string) => void;
}

export function LogoCropper({ imageSrc, onComplete, onCancel, onError }: LogoCropperProps) {
  const tc = useTranslations('common');
  const to = useTranslations('onboarding');
  const [crop, setCrop] = useState<Point>({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<Area | null>(null);
  const [applying, setApplying] = useState(false);

  const onCropComplete = useCallback((_: Area, croppedPixels: Area) => {
    setCroppedAreaPixels(croppedPixels);
  }, []);

  const handleApply = async () => {
    if (!croppedAreaPixels) return;
    setApplying(true);
    try {
      const croppedBlob = await getCroppedBlob(imageSrc, croppedAreaPixels, rotation);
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

  const rotate = (delta: number) => setRotation((r) => (r + delta + 360) % 360);
  const reset = () => {
    setCrop({ x: 0, y: 0 });
    setZoom(1);
    setRotation(0);
  };
  const tools = [
    { label: to('cropRotateLeft'), icon: RotateLeft01Icon, onClick: () => rotate(-90) },
    { label: to('cropRotateRight'), icon: RotateRight01Icon, onClick: () => rotate(90) },
    { label: tc('aria.reset'), icon: RefreshIcon, onClick: reset },
  ];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !applying) onCancel();
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-md gap-4 overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{to('cropTitle')}</DialogTitle>
          <DialogDescription>{to('cropDescription')}</DialogDescription>
        </DialogHeader>

        <div className="relative h-72 w-full overflow-hidden rounded-lg bg-black [@media(max-height:600px)]:h-48">
          <Cropper
            image={imageSrc}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={1}
            cropShape="rect"
            showGrid
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={setRotation}
            onCropComplete={onCropComplete}
          />
        </div>

        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label={tc('aria.zoomOut')}
            onClick={() => setZoom((z) => Math.max(1, z - 0.1))}
            className="size-11 shrink-0"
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
            className="size-11 shrink-0"
          >
            <Ico icon={ZoomInAreaIcon} />
          </Button>
        </div>

        <div className="flex justify-center gap-2">
          {tools.map((tool) => (
            <Button
              key={tool.label}
              type="button"
              variant="outline"
              size="icon"
              aria-label={tool.label}
              title={tool.label}
              onClick={tool.onClick}
              className="size-11"
            >
              <Ico icon={tool.icon} />
            </Button>
          ))}
        </div>

        <DialogFooter className="gap-2">
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={onCancel}
            disabled={applying}
          >
            {tc('cancel')}
          </Button>
          <Button type="button" className="min-h-11" onClick={handleApply} disabled={applying}>
            <Ico
              icon={applying ? Loading03Icon : Tick02Icon}
              className={applying ? 'animate-spin' : undefined}
            />
            {applying ? to('cropUploading') : to('cropApply')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

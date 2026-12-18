'use client';

import { useState, useRef, useEffect } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Crown02Icon,
  Delete02Icon,
  Loading03Icon,
  PauseIcon,
  PlayIcon,
  Upload01Icon,
  VolumeHighIcon,
} from '@hugeicons/core-free-icons';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FieldDescription } from '@/components/ui/field';
import { Item, ItemContent, ItemDescription, ItemMedia } from '@/components/ui/item';
import { SettingRow, SettingsGroup } from '@/components/admin/shared/SettingRow';
import { useToast } from '@/components/ui/use-toast';
import { useSubscription } from '@/contexts/SubscriptionContext';
import {
  SOUND_LIBRARY,
  DEFAULT_SOUND_ID,
  isCustomSound,
  type SoundDefinition,
} from '@/lib/sounds/sound-library';
import { createClient } from '@/lib/supabase/client';
import { useSound } from '@/contexts/SoundContext';
import { logger } from '@/lib/logger';

const ACCEPTED_AUDIO_TYPES = ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp3'];
const MAX_SOUND_SIZE = 2 * 1024 * 1024; // 2 MB

interface SoundSettingsProps {
  /** Currently selected sound ID */
  currentSoundId?: string;
  /** Callback when sound selection changes */
  onSoundChange: (soundId: string) => void;
  /** Tenant ID for custom sound uploads */
  tenantId?: string;
  /** Slug du restaurant, pour le lien vers la page abonnement */
  tenantSlug?: string;
}

export function SoundSettings({
  currentSoundId = DEFAULT_SOUND_ID,
  onSoundChange,
  tenantId,
  tenantSlug,
}: SoundSettingsProps) {
  const t = useTranslations('settings');
  const tc = useTranslations('common');
  const { effectivePlan } = useSubscription();
  const { toast } = useToast();
  const { setSoundId: setGlobalSoundId, preview: globalPreview } = useSound();
  const [selectedId, setSelectedId] = useState(currentSoundId);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [uploadingSound, setUploadingSound] = useState(false);
  const [customSoundUrl, setCustomSoundUrl] = useState<string | null>(
    isCustomSound(currentSoundId) ? currentSoundId : null,
  );
  const localPreviewRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isPremium =
    effectivePlan === 'pro' || effectivePlan === 'business' || effectivePlan === 'enterprise';
  const canUpload = isPremium;

  // Sync local state when parent prop changes (e.g. after save + revalidation)
  useEffect(() => {
    setSelectedId(currentSoundId);
    setCustomSoundUrl(isCustomSound(currentSoundId) ? currentSoundId : null);
  }, [currentSoundId]);

  // Build display list: library sounds + custom sound (if any)
  const customSoundEntry: SoundDefinition | null = customSoundUrl
    ? {
        id: customSoundUrl,
        name: t('customSound'),
        description: t('customSoundDesc'),
        file: customSoundUrl,
        isPremium: false,
        duration: 0,
      }
    : null;

  const displaySounds = customSoundEntry ? [...SOUND_LIBRARY, customSoundEntry] : SOUND_LIBRARY;

  // Cleanup preview audio on unmount to prevent memory leaks
  useEffect(() => {
    return () => {
      if (localPreviewRef.current) {
        localPreviewRef.current.pause();
        localPreviewRef.current = null;
      }
    };
  }, []);

  const handlePreview = (sound: SoundDefinition) => {
    // Stop current playback
    if (localPreviewRef.current) {
      localPreviewRef.current.pause();
      localPreviewRef.current.currentTime = 0;
      localPreviewRef.current = null;
    }

    // If clicking the same sound that's playing, stop it
    if (playingId === sound.id) {
      setPlayingId(null);
      return;
    }

    // Play the new sound via global preview (handles autoplay policy)
    try {
      const audio = new Audio(sound.file);
      localPreviewRef.current = audio;
      setPlayingId(sound.id);

      audio.onerror = () => {
        toast({ title: t('soundError'), description: t('soundPlayError'), variant: 'destructive' });
        setPlayingId(null);
        localPreviewRef.current = null;
      };

      audio.play().catch(() => {
        // Fallback to global preview which handles autoplay
        globalPreview(sound.id);
        setPlayingId(null);
        localPreviewRef.current = null;
      });

      audio.onended = () => {
        setPlayingId(null);
      };
    } catch {
      toast({ title: t('soundError'), description: t('soundPlayError'), variant: 'destructive' });
      setPlayingId(null);
    }
  };

  const handleSelect = (sound: SoundDefinition) => {
    // Check premium restriction
    if (sound.isPremium && !isPremium) {
      toast({
        title: t('premiumSound'),
        description: t('premiumSoundDesc'),
      });
      return;
    }

    setSelectedId(sound.id);
    onSoundChange(sound.id);
    // Update the global sound context so new sound takes effect immediately
    setGlobalSoundId(sound.id);
  };

  const handleSoundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !tenantId) return;

    // Reset file input so the same file can be re-selected
    e.target.value = '';

    // Validate file type
    if (!ACCEPTED_AUDIO_TYPES.includes(file.type)) {
      toast({
        title: t('soundError'),
        description: t('invalidSoundFormat'),
        variant: 'destructive',
      });
      return;
    }

    // Validate file size
    if (file.size > MAX_SOUND_SIZE) {
      toast({
        title: t('soundError'),
        description: t('soundTooLarge'),
        variant: 'destructive',
      });
      return;
    }

    setUploadingSound(true);
    try {
      const supabase = createClient();
      const fileExt = file.name.split('.').pop() || 'mp3';
      const filePath = `${tenantId}/custom-notification.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('tenant-sounds')
        .upload(filePath, file, { upsert: true });

      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from('tenant-sounds').getPublicUrl(filePath);

      // Set custom sound and auto-select it
      setCustomSoundUrl(publicUrl);
      setSelectedId(publicUrl);
      onSoundChange(publicUrl);
      setGlobalSoundId(publicUrl);

      toast({
        title: t('soundUploaded'),
        description: t('soundUploadedDesc'),
      });
    } catch (err) {
      logger.error('Failed to upload custom sound', err);
      toast({
        title: t('soundError'),
        description: t('soundUploadError'),
        variant: 'destructive',
      });
    } finally {
      setUploadingSound(false);
    }
  };

  const handleDeleteCustomSound = async () => {
    if (!tenantId || !customSoundUrl) return;

    try {
      const supabase = createClient();
      // Extract file path from URL
      const url = new URL(customSoundUrl);
      const pathMatch = url.pathname.match(/tenant-sounds\/(.+)$/);
      if (pathMatch) {
        await supabase.storage.from('tenant-sounds').remove([pathMatch[1]]);
      }
    } catch (err) {
      logger.error('Failed to delete custom sound from storage', err);
    }

    // Reset to default sound
    setCustomSoundUrl(null);
    setSelectedId(DEFAULT_SOUND_ID);
    onSoundChange(DEFAULT_SOUND_ID);
    setGlobalSoundId(DEFAULT_SOUND_ID);
  };

  return (
    <SettingsGroup
      icon={VolumeHighIcon}
      title={t('notificationSoundsTitle')}
      action={
        !isPremium ? (
          <span className="text-xs text-app-text-muted">{t('soundsAvailableCount')}</span>
        ) : undefined
      }
    >
      <RadioGroup
        value={selectedId}
        onValueChange={(id) => {
          const sound = displaySounds.find((s) => s.id === id);
          if (sound) handleSelect(sound);
        }}
        className="gap-0 divide-y divide-app-border"
      >
        {displaySounds.map((sound) => {
          const isPlaying = playingId === sound.id;
          const isLocked = sound.isPremium && !isPremium;
          const isCustom = isCustomSound(sound.id);

          return (
            <SettingRow
              key={sound.id}
              htmlFor={`sound-${sound.id}`}
              label={
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <span className={isLocked ? 'text-app-text-muted' : undefined}>{sound.name}</span>
                  {isCustom ? (
                    <Badge variant="outline">{t('customBadge')}</Badge>
                  ) : (
                    <span className="text-xs font-normal text-app-text-muted">
                      {sound.duration}s
                    </span>
                  )}
                </span>
              }
              description={sound.description}
            >
              {isLocked && (
                <Button asChild variant="outline" size="sm">
                  <Link
                    href={tenantSlug ? `/sites/${tenantSlug}/admin/subscription` : 'subscription'}
                  >
                    <HugeiconsIcon icon={Crown02Icon} strokeWidth={1.5} size={14} />
                    {t('proOffer')}
                  </Link>
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-9"
                disabled={isLocked}
                aria-label={
                  isPlaying
                    ? t('stopSound', { name: sound.name })
                    : t('listenSound', { name: sound.name })
                }
                onClick={() => handlePreview(sound)}
              >
                <HugeiconsIcon
                  icon={isPlaying ? PauseIcon : PlayIcon}
                  strokeWidth={1.5}
                  size={16}
                />
              </Button>
              {isCustom && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label={tc('delete')}
                  title={tc('delete')}
                  onClick={handleDeleteCustomSound}
                >
                  <HugeiconsIcon icon={Delete02Icon} strokeWidth={1.5} size={16} />
                </Button>
              )}
              {/* Un son de l'offre Pro est grise: l'offre a cote renvoie vers l'abonnement. */}
              <RadioGroupItem id={`sound-${sound.id}`} value={sound.id} disabled={isLocked} />
            </SettingRow>
          );
        })}
      </RadioGroup>

      {/* Custom upload */}
      {canUpload ? (
        <div className="space-y-1.5 pt-3">
          {/* Hidden file input */}
          {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/mpeg,audio/wav,audio/ogg,audio/mp3,.mp3,.wav,.ogg"
            onChange={handleSoundUpload}
            className="hidden"
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploadingSound}
            onClick={() => fileInputRef.current?.click()}
          >
            {uploadingSound ? (
              <>
                <HugeiconsIcon
                  icon={Loading03Icon}
                  strokeWidth={1.5}
                  size={16}
                  className="animate-spin motion-reduce:animate-none"
                />
                {t('uploadingSound')}
              </>
            ) : (
              <>
                <HugeiconsIcon icon={Upload01Icon} strokeWidth={1.5} size={16} />
                {t('importCustomSound')}
              </>
            )}
          </Button>
          <FieldDescription>
            MP3, WAV, OGG - {t('maxFileSize', { size: t('soundMaxSize') })}
          </FieldDescription>
        </div>
      ) : (
        <Item variant="outline" size="sm" className="mt-3">
          <ItemMedia>
            <HugeiconsIcon icon={Crown02Icon} strokeWidth={1.5} size={16} />
          </ItemMedia>
          <ItemContent>
            <ItemDescription className="line-clamp-none text-status-warning">
              {t('customSoundPremiumOnly')}
            </ItemDescription>
          </ItemContent>
        </Item>
      )}
    </SettingsGroup>
  );
}

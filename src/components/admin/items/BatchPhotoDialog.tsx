'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { HugeiconsIcon } from '@hugeicons/react';
import { Image01Icon, Loading03Icon } from '@hugeicons/core-free-icons';
import AdminModal from '@/components/admin/AdminModal';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { actionUpdateMenuItem } from '@/app/actions/menu-items';
import { useMenuItems } from '@/hooks/queries/useMenuItems';
import { useCategories } from '@/hooks/queries/useCategories';
import { useMenus } from '@/hooks/queries/useMenus';
import { compressImage } from '@/lib/image-compress';
import { associerPhotos, libellesArticles } from '@/lib/utils/associer-photos';
import { logger } from '@/lib/logger';

/** Sans article choisi : la photo est ignoree. */
const AUCUN = 'none';
const MAX_FICHIERS = 60;
const MAX_TAILLE = 15 * 1024 * 1024;

interface Ligne {
  file: File;
  apercu: string;
  itemId: string;
}

interface BatchPhotoDialogProps {
  isOpen: boolean;
  onClose: () => void;
  tenantId: string;
  onDone: () => void;
}

/**
 * Photos en lot (defaut 18 du 18/12) : plusieurs photos choisies d'un coup,
 * rapprochees des articles par leur nom de fichier, revues, puis envoyees une
 * a une par le meme chemin qu'une photo seule (compression, /api/upload qui
 * range sous le dossier du restaurant, puis actionUpdateMenuItem qui verifie
 * les droits et libere l'ancienne photo).
 */
export function BatchPhotoDialog({ isOpen, onClose, tenantId, onDone }: BatchPhotoDialogProps) {
  const t = useTranslations('items.batchPhotos');
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [envoi, setEnvoi] = useState<{ fait: number; total: number } | null>(null);

  // Les apercus sont des URL locales : liberees a chaque nouveau choix, a la
  // fermeture et au demontage (jamais quand on change seulement un article).
  const apercus = useRef<string[]>([]);
  const libererApercus = () => {
    apercus.current.forEach((u) => URL.revokeObjectURL(u));
    apercus.current = [];
  };
  useEffect(() => libererApercus, []);

  // Tous les articles, quels que soient les filtres ou la page de la liste.
  const { data: tousLesArticles } = useMenuItems(tenantId, {
    withVariants: false,
    withCategory: true,
    enabled: isOpen,
  });
  // Deux articles du meme nom (deux cartes) : la categorie les distingue dans la liste.
  // Carte de chaque article (via sa categorie), pour distinguer les homonymes.
  const { data: categories } = useCategories(tenantId, { enabled: isOpen });
  const { data: menus } = useMenus(tenantId);
  const items = useMemo(() => {
    const nomCarte = new Map<string, string>();
    (menus ?? []).forEach((m) => {
      nomCarte.set(m.id, m.name);
      (m.children ?? []).forEach((c) => nomCarte.set(c.id, c.name));
    });
    const carteDeCategorie = new Map(
      (categories ?? []).map((c) => [c.id, c.menu_id ? nomCarte.get(c.menu_id) : undefined]),
    );
    return libellesArticles(
      (tousLesArticles ?? []).map((i) => ({
        ...i,
        menu: carteDeCategorie.get(i.category_id ?? '') ?? null,
      })),
    );
  }, [tousLesArticles, categories, menus]);
  const nomParId = useMemo(() => new Map(items.map((i) => [i.id, i.label])), [items]);
  const aEnvoyer = lignes.filter((l) => l.itemId !== AUCUN);

  const choisir = (files: FileList | null) => {
    if (!files) return;
    const images = Array.from(files).filter(
      (f) => f.type.startsWith('image/') && f.size <= MAX_TAILLE,
    );
    if (images.length < files.length) toast({ title: t('ignored'), variant: 'destructive' });
    const retenues = images.slice(0, MAX_FICHIERS);
    if (images.length > MAX_FICHIERS) {
      toast({ title: t('tooMany', { max: MAX_FICHIERS }), variant: 'destructive' });
    }
    const associations = associerPhotos(
      retenues.map((f) => f.name),
      items,
    );
    libererApercus();
    const nouvelles = retenues.map((file, i) => ({
      file,
      apercu: URL.createObjectURL(file),
      itemId: associations[i].itemId ?? AUCUN,
    }));
    apercus.current = nouvelles.map((l) => l.apercu);
    setLignes(nouvelles);
  };

  const fermer = () => {
    if (envoi) return;
    libererApercus();
    setLignes([]);
    onClose();
  };

  const envoyer = async () => {
    const lot = aEnvoyer;
    if (lot.length === 0) return;
    let reussies = 0;
    const envoyees = new Set<Ligne>();
    setEnvoi({ fait: 0, total: lot.length });
    for (const [i, ligne] of lot.entries()) {
      try {
        const compressed = await compressImage(ligne.file, {
          maxWidth: 1200,
          maxHeight: 900,
          quality: 0.85,
          type: 'image/jpeg',
        });
        const formData = new FormData();
        formData.append('file', compressed, 'image.jpg');
        formData.append('bucket', 'menu-items');
        const res = await fetch('/api/upload', { method: 'POST', body: formData });
        if (!res.ok) throw new Error(`upload ${res.status}`);
        const { url } = (await res.json()) as { url?: unknown };
        if (typeof url !== 'string') throw new Error('upload sans url');
        const result = await actionUpdateMenuItem(tenantId, ligne.itemId, { image_url: url });
        if ('error' in result && result.error) throw new Error(result.error);
        reussies += 1;
        envoyees.add(ligne);
      } catch (err) {
        logger.error('Photos en lot: envoi en echec', err, { tenantId, itemId: ligne.itemId });
      }
      setEnvoi({ fait: i + 1, total: lot.length });
    }
    setEnvoi(null);
    onDone();
    const echecs = lot.length - reussies;
    if (echecs === 0) {
      toast({ title: t('done', { count: reussies }) });
      libererApercus();
      setLignes([]);
      onClose();
      return;
    }
    // Seules les photos en echec restent : un nouveau clic ne renvoie pas les autres.
    envoyees.forEach((l) => URL.revokeObjectURL(l.apercu));
    apercus.current = apercus.current.filter((u) => ![...envoyees].some((l) => l.apercu === u));
    setLignes((prev) => prev.filter((l) => !envoyees.has(l)));
    toast({ title: t('partial', { ok: reussies, ko: echecs }), variant: 'destructive' });
  };

  return (
    <AdminModal
      isOpen={isOpen}
      onClose={fermer}
      title={t('title')}
      description={t('description')}
      size="lg"
    >
      <div className="space-y-4">
        {/* eslint-disable-next-line react/forbid-elements -- <input type="file"> is the CLAUDE.md-documented exception (no shadcn equivalent) */}
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            choisir(e.target.files);
            e.target.value = '';
          }}
        />
        {lignes.length === 0 ? (
          <Button
            type="button"
            variant="outline"
            className="h-24 w-full flex-col gap-2"
            // Sans la liste des articles, aucune photo ne serait rapprochee.
            disabled={!tousLesArticles}
            onClick={() => inputRef.current?.click()}
          >
            <HugeiconsIcon size={20} icon={Image01Icon} strokeWidth={1.5} />
            {t('choose')}
          </Button>
        ) : (
          <>
            <p className="text-sm text-app-text-secondary">
              {t('matched', { count: aEnvoyer.length, total: lignes.length })}
            </p>
            {/* table-fixed : un long nom de fichier se coupe au lieu de pousser la colonne Article hors de l'ecran (375 px). */}
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20 sm:w-1/2">{t('photo')}</TableHead>
                  <TableHead>{t('item')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lignes.map((ligne, index) => (
                  <TableRow key={`${ligne.file.name}-${index}`}>
                    <TableCell className="min-w-0">
                      <div className="flex min-w-0 items-center gap-3">
                        {/* eslint-disable-next-line @next/next/no-img-element -- apercu local (blob:) avant envoi, next/image ne le charge pas (2026-12-22) */}
                        <img
                          src={ligne.apercu}
                          alt=""
                          className="size-12 shrink-0 rounded-md object-cover"
                        />
                        <span className="hidden min-w-0 truncate text-xs text-app-text-secondary sm:block">
                          {ligne.file.name}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Select
                        value={ligne.itemId}
                        disabled={!!envoi}
                        onValueChange={(value) =>
                          setLignes((prev) =>
                            prev.map((l, i) => (i === index ? { ...l, itemId: value } : l)),
                          )
                        }
                      >
                        <SelectTrigger
                          aria-label={t('itemFor', { file: ligne.file.name })}
                          className="h-9 w-full text-xs"
                        >
                          <SelectValue>
                            {ligne.itemId === AUCUN ? t('skip') : nomParId.get(ligne.itemId)}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={AUCUN}>{t('skip')}</SelectItem>
                          {items.map((item) => (
                            <SelectItem key={item.id} value={item.id}>
                              {item.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}

        {envoi && (
          <div className="space-y-1.5">
            <Progress value={(envoi.fait / envoi.total) * 100} />
            <p className="text-xs text-app-text-secondary">
              {t('progress', { done: envoi.fait, total: envoi.total })}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-3 border-t border-app-border pt-4">
          <Button type="button" variant="ghost" onClick={fermer} disabled={!!envoi}>
            {t('cancel')}
          </Button>
          <Button
            type="button"
            variant="default"
            disabled={!!envoi || aEnvoyer.length === 0}
            onClick={envoyer}
          >
            {envoi && (
              <HugeiconsIcon
                size={16}
                icon={Loading03Icon}
                strokeWidth={1.5}
                className="animate-spin"
              />
            )}
            {t('send', { count: aEnvoyer.length })}
          </Button>
        </div>
      </div>
    </AdminModal>
  );
}

import { toast as sonner } from 'sonner';

interface ToastInput {
  title: string;
  description?: string;
  variant?: 'default' | 'destructive';
}

// Une seule fonction pour toute l'application : recreee a chaque affichage, elle
// relancait les effets qui en dependent (le chevalet s'enregistrait en boucle).
const toast = ({ title, description, variant }: ToastInput): void => {
  if (variant === 'destructive') {
    sonner.error(title, { description });
  } else {
    sonner.success(title, { description });
  }
};

const value = { toast };

export const useToast = (): typeof value => value;

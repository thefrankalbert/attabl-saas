import { OFFICIAL_SUPPORT_PHONE, toSupportContact } from '@/lib/support-contact';

// Numero officiel du SAV pour les pages statiques de la vitrine.
// ponytail: en dur, les pages sont statiques. La page Support des restaurants
// peut etre surchargee en base (platform_settings) : le lire ici aussi si le
// numero doit un jour changer sans redeployer.
const OFFICIAL = toSupportContact(OFFICIAL_SUPPORT_PHONE);
export const BURKINA_PHONE_DIGITS = OFFICIAL.digits;
export const BURKINA_PHONE_DISPLAY = OFFICIAL.display;
export const WHATSAPP_LINK = `https://wa.me/${BURKINA_PHONE_DIGITS}`;

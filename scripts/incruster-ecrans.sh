#!/usr/bin/env bash
# Incruste les captures reelles (scripts/captures-accueil.mjs) dans les ecrans des
# photos de la page d'accueil (ImageMagick + cwebp). La main reste devant l'ecran :
# on la reconnait a sa teinte (rouge nettement au-dessus du bleu).
# Usage : bash scripts/incruster-ecrans.sh <dossier des ecran-*.png>
set -euo pipefail
shots="$1"
home="$(cd "$(dirname "$0")/.." && pwd)/public/marketing/home"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

# nom, puis les 4 coins de l'ecran dans la photo 1400x1400 : HG HD BD BG
incruster() {
  local nom="$1" x1="$2" y1="$3" x2="$4" y2="$5" x3="$6" y3="$7" x4="$8" y4="$9"
  local w h
  read -r w h < <(magick identify -format '%w %h\n' "$shots/ecran-$nom.png")
  magick "$home/$nom.webp" "$tmp/photo.png"
  # capture deformee sur les 4 coins, legerement assombrie comme un ecran en salle
  magick "$shots/ecran-$nom.png" -modulate 96 -alpha set -virtual-pixel transparent \
    -set option:distort:viewport 1400x1400+0+0 -distort Perspective \
    "0,0 $x1,$y1 $w,0 $x2,$y2 $w,$h $x3,$y3 0,$h $x4,$y4" +repage "$tmp/ecran.png"
  # masque : tout ce qui n'est pas la main (ou un doigt)
  # (les zones d'ombre des doigts, moins saturees, comptent aussi)
  magick "$tmp/photo.png" -fx '((r-b)>0.14 || ((r-b)>0.05 && g<0.55)) ? 0 : 1' \
    -morphology Open Disk:3 -morphology Close Disk:2 -blur 0x1.5 -level 35%,65% "$tmp/hors-main.png"
  magick "$tmp/ecran.png" -alpha extract "$tmp/hors-main.png" -compose Multiply -composite \
    -blur 0x0.6 "$tmp/masque.png"
  magick "$tmp/ecran.png" -alpha off "$tmp/masque.png" -compose CopyOpacity -composite "$tmp/calque.png"
  magick "$tmp/photo.png" "$tmp/calque.png" -compose Over -composite "$tmp/final.png"
  cwebp -quiet -q 82 "$tmp/final.png" -o "$home/$nom.webp"
  cwebp -quiet -q 80 -resize 360 360 "$tmp/final.png" -o "$home/mosaique/$nom.webp"
}

incruster comptoir 305 475 916 405 1024 835 421 976
incruster bureau 848 476 1355 458 1321 894 819 855

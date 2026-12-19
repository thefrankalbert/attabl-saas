-- L1-B1 (audit securite du 2026-12-13) : le schema `archive` contenait 40 copies
-- de tables client datees du 29 et du 30 juin 2026, sans RLS et hors de la
-- purge RGPD. Aucune table, vue, fonction ni contrainte hors de ce schema n'y
-- fait reference (verifie en prod le 2026-12-18). Accord ecrit du proprietaire
-- pour l'exporter hors base puis le supprimer. Export verifie le 2026-12-18
-- (40 blocs COPY complets), conserve hors depot.
-- IF EXISTS : les bancs locaux et la CI n'ont jamais eu ce schema.
DROP SCHEMA IF EXISTS archive CASCADE;

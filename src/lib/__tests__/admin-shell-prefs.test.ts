// @vitest-environment happy-dom
import { describe, it, expect, afterEach } from 'vitest';
import {
  parseDarkTheme,
  parseSidebarCollapsed,
  themeFollowsSystem,
  writeShellPref,
} from '../admin-shell-prefs';

describe('admin-shell-prefs', () => {
  it('lit la barre repliee seulement sur une valeur connue', () => {
    expect(parseSidebarCollapsed('true')).toBe(true);
    expect(parseSidebarCollapsed('false')).toBe(false);
    expect(parseSidebarCollapsed(undefined)).toBeUndefined();
    expect(parseSidebarCollapsed('oui')).toBeUndefined();
  });

  it('lit le theme seulement sur une valeur connue', () => {
    expect(parseDarkTheme('dark')).toBe(true);
    expect(parseDarkTheme('light')).toBe(false);
    expect(parseDarkTheme(undefined)).toBeUndefined();
    expect(parseDarkTheme('system')).toBeUndefined();
  });

  it('dessine la preference systeme relevee a la visite precedente', () => {
    expect(parseDarkTheme('system-dark')).toBe(true);
    expect(parseDarkTheme('system-light')).toBe(false);
  });

  it('ne suit le systeme que sans choix explicite', () => {
    expect(themeFollowsSystem('dark')).toBe(false);
    expect(themeFollowsSystem('light')).toBe(false);
    expect(themeFollowsSystem('system-dark')).toBe(true);
    expect(themeFollowsSystem(undefined)).toBe(true);
  });

  describe('writeShellPref', () => {
    afterEach(() => {
      document.cookie = 'attabl-test=; path=/; max-age=0';
    });

    it('ecrit un cookie lisible par le serveur, valable sur tout le site', () => {
      writeShellPref('attabl-test', 'true');
      expect(document.cookie).toContain('attabl-test=true');
    });
  });
});

import { describe, it, expect } from 'vitest';
import { cta } from '../email.render';
import { buildClientActivationEmail, buildPasswordResetEmail } from '../email.templates';

function hrefOf(html: string): string | undefined {
  return /href="([^"]*)"/.exec(html)?.[1];
}

describe('liens des boutons d e-mail (B43)', () => {
  it('un %XX deja present dans le lien n est pas encode une seconde fois', () => {
    const href = hrefOf(cta('https://checkout.stripe.com/pay/ab%2Fc?x=1&y=2', 'Payer'));
    expect(href).toBe('https://checkout.stripe.com/pay/ab%2Fc?x=1&amp;y=2');
    expect(href).not.toContain('%25');
  });

  it('un modele transmet le lien intact au bouton', () => {
    const { html } = buildPasswordResetEmail({
      resetUrl: 'https://attabl.com/auth/callback?token_hash=a%2Bb&type=recovery',
    });
    expect(hrefOf(html)).toBe(
      'https://attabl.com/auth/callback?token_hash=a%2Bb&amp;type=recovery',
    );
  });

  it('temoin: un lien hors http(s) donne un bouton vide, des guillemets sont encodes', () => {
    expect(hrefOf(cta('javascript:alert(1)', 'X'))).toBe('');
    expect(hrefOf(cta('https://attabl.com/a"b', 'X'))).toBe('https://attabl.com/a%22b');
  });
});

describe('courriel "mot de passe refuse" a l inscription (contre-audit 2)', () => {
  it('dit quoi changer, renvoie vers l inscription, et ne promet aucun compte', async () => {
    const { buildSignupPasswordRejectedEmail } = await import('../email.templates');
    const { subject, html, text } = buildSignupPasswordRejectedEmail({
      signupUrl: 'https://attabl.com/signup',
    });
    expect(subject).toBe('Choisissez un mot de passe plus solide');
    expect(hrefOf(html)).toBe('https://attabl.com/signup');
    for (const body of [html, text]) {
      expect(body).toContain('12 caractères');
      expect(body).toContain("Aucun compte n'a été créé");
    }
  });
});

describe('courriel "inscription non aboutie" (contre-audit 5)', () => {
  it('dit que le compte n a pas pu etre finalise, avec le lien vers l inscription', async () => {
    const { buildSignupFailedEmail } = await import('../email.templates');
    const { subject, html, text } = buildSignupFailedEmail({
      signupUrl: 'https://attabl.com/signup',
    });
    expect(subject).toBe("Votre inscription n'a pas abouti");
    expect(hrefOf(html)).toBe('https://attabl.com/signup');
    for (const body of [html, text]) {
      expect(body).toContain("Votre compte n\'a pas pu être finalisé.");
      expect(body).not.toContain('Aucun compte');
    }
  });
});

describe('buildClientActivationEmail (creation par la console)', () => {
  const url = 'https://attabl.com/auth/activation#t=abc.def';

  it('bouton vers le lien #t=, duree et usage unique annonces, nom echappe', () => {
    const mail = buildClientActivationEmail({
      restaurantName: '<b>Jardin</b>',
      activationUrl: url,
    });
    expect(mail.subject).toBe('Votre restaurant <b>Jardin</b> vous attend sur ATTABL');
    expect(mail.html).toContain(`href="${url}"`);
    expect(mail.html).toContain('&lt;b&gt;Jardin&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>Jardin</b>');
    expect(mail.text).toContain(url);
    expect(mail.text).toContain('7 jours');
    expect(mail.text).toContain('usage unique');
    // Le seul lien du texte est celui d'activation (aucun identifiant transmis).
    expect(mail.text.match(/https?:\/\/\S+/g)).toEqual([url]);
  });
});

# Patterns de Securite - ATTABL

## 1. Authentification

### Verifier l'utilisateur connecte

```typescript
import { createClient } from '@/lib/supabase/server';

const supabase = await createClient();
const {
  data: { user },
  error,
} = await supabase.auth.getUser();

if (!user) {
  // Rediriger ou retourner 401
}
```

**IMPORTANT** : Toujours utiliser `auth.getUser()` et non `auth.getSession()`.
`getSession()` lit le JWT sans le verifier cote serveur. `getUser()` fait un appel au serveur Supabase pour confirmer la validite du token.

### Recuperer le tenant de l'utilisateur

```typescript
const { data: adminUser } = await supabase
  .from('admin_users')
  .select('tenant_id, role')
  .eq('user_id', user.id)
  .eq('is_active', true)
  .single();
```

## 2. Isolation Multi-Tenant

### Regles d'or

1. **JAMAIS** faire confiance a un `tenant_id` venant du client sans verification serveur
2. Deriver le `tenant_id` de la session utilisateur, ou le verifier par getAuthenticatedUserForTenant (CLAUDE.md, Securite ; controle Semgrep bloquant)
3. Le RLS est un filet de securite, pas la seule protection
4. Verifier AUSSI cote application (defense en profondeur)

### Pattern : Deriver le tenant du contexte

```typescript
// BON : deriver de la session
const tenantId = adminUser.tenant_id;

// MAUVAIS : accepter du client
const tenantId = request.body.tenantId; // DANGEREUX
```

### Pattern : Double verification (belt & suspenders)

```typescript
// Le RLS filtre deja par tenant_id
// Mais on verifie aussi dans le code applicatif
const { data } = await supabase
  .from('orders')
  .select('*')
  .eq('tenant_id', tenantId) // Verification explicite
  .eq('id', orderId);
```

## 3. Validation des Entrees

### Toujours valider avec Zod AVANT d'interagir avec la DB

```typescript
import { z } from 'zod';

const CreateOrderSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().uuid(),
        quantity: z.number().int().positive(),
      }),
    )
    .min(1),
  tableNumber: z.string().optional(),
  notes: z.string().max(500).optional(),
});

// Dans l'API route
const parsed = CreateOrderSchema.safeParse(body);
if (!parsed.success) {
  return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
}
```

### Pattern : Safe Action (Server Actions)

```typescript
// src/lib/safe-action.ts
// Wrapper qui combine : Zod + Auth + Error handling
export function createSafeAction<TInput, TOutput>(config: {
  schema: z.ZodSchema<TInput>;
  requireAuth: boolean;
  handler: (input: TInput, ctx: { user: User; tenantId: string }) => Promise<TOutput>;
}) { ... }
```

## 4. Protection des API Routes

### Checklist pour chaque API route

- [ ] Input valide avec Zod
- [ ] Authentification verifiee (si necessaire)
- [ ] Tenant_id derive de la session, ou recu puis verifie par getAuthenticatedUserForTenant
- [ ] Rate limiting applique
- [ ] Erreurs catchees et loguees
- [ ] Pas de donnees sensibles dans la reponse d'erreur

### Pattern : API Route securisee

```typescript
export async function POST(request: Request) {
  try {
    // 1. Rate limiting
    const ip = request.headers.get('x-forwarded-for') || 'unknown';
    const { success } = await rateLimit.limit(ip);
    if (!success) return NextResponse.json({ error: 'Trop de requetes' }, { status: 429 });

    // 2. Validation
    const body = await request.json();
    const parsed = MySchema.safeParse(body);
    if (!parsed.success)
      return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

    // 3. Auth (si necessaire)
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: 'Non autorise' }, { status: 401 });

    // 4. Logique metier via service
    const result = await MyService.doSomething(supabase, parsed.data);

    // 5. Reponse
    return NextResponse.json(result);
  } catch (error) {
    logger.error('Erreur dans /api/...', error);
    return NextResponse.json({ error: 'Erreur serveur' }, { status: 500 });
  }
}
```

## 5. Clients Supabase : Quand utiliser lequel

| Situation                         | Client     | Fichier                      |
| --------------------------------- | ---------- | ---------------------------- |
| Composant Client (navigateur)     | Browser    | `lib/supabase/client.ts`     |
| Server Component (lecture)        | Server     | `lib/supabase/server.ts`     |
| Server Action (mutation)          | Server     | `lib/supabase/server.ts`     |
| API Route (operation utilisateur) | Server     | `lib/supabase/server.ts`     |
| Signup (creation user + tenant)   | Admin      | `lib/supabase/admin.ts`      |
| Webhook Stripe                    | Admin      | `lib/supabase/admin.ts`      |
| Super Admin                       | Admin      | `lib/supabase/admin.ts`      |
| Middleware (session)              | Middleware | `lib/supabase/middleware.ts` |

### Regle : Le client Admin (service_role) ne doit JAMAIS etre utilise pour des operations standard.

Il bypass le RLS et a acces total a la base. Usage limite a :

- Creation de comptes (signup)
- Webhooks externes (Stripe)
- Operations super admin

## 6. Cookie de session Supabase (decision connue, audit S8 du 2026-12-04)

Le cookie de session est pose sur `.attabl.com` (partage entre le domaine
principal et les sous-domaines des restaurants), en `SameSite=Lax`, `Secure` en
production, **sans `HttpOnly`** (`src/lib/supabase/client.ts`,
`src/lib/supabase/server.ts`).

- **Pourquoi pas `HttpOnly`** : le client Supabase du navigateur doit lire le
  jeton (temps reel, requetes PostgREST du tableau de bord). Decision connue
  depuis l'audit K3.9.
- **Pourquoi pas `SameSite=Strict`** : le retour OAuth (Google, Microsoft) arrive
  par une navigation venue d'un autre site ; en `Strict`, le cookie ne
  partirait pas et la connexion echouerait.
- **Ce que cela implique** : une injection de script sur n'importe quel
  sous-domaine donnerait le jeton de session. La **CSP a jeton** posee par
  `src/proxy.ts` est donc la protection principale. Elle doit couvrir TOUTES
  les pages : le filtre du proxy n'exclut que les vrais fichiers statiques
  (dossiers de `public/` avec leur extension, ressources du build), jamais une
  adresse au seul motif qu'elle finit par `.png` ou `.csv` (constat S1). Ces
  dossiers statiques recoivent une CSP fixe sans script (`next.config.mjs`).
  Test : `src/__tests__/proxy-matcher.test.ts`.
- La regle "cookies `HttpOnly` et `SameSite=Strict`" de `CLAUDE.md` vaut pour
  les cookies que NOUS posons (appareil connu, etc.), pas pour celui de
  Supabase.

## 7. En-tete `x-tenant-slug`

Seul le proxy le pose ; il efface toujours celui envoye par le client. Cette
garantie ne tient QUE si le proxy s'execute : toute adresse qui peut atteindre
du code de route doit passer par lui (voir section 6 et S1). Un slug venu du
`Referer` n'est qu'un indice (`x-tenant-slug-hint`, `readTenantSlug().trusted`
vaut `false`).

## 8. Secrets et signatures (audit S9 du 2026-12-04)

- Secret des crons : comparer avec `isCronAuthorized` (`src/lib/auth/cron-secret.ts`,
  temps constant), jamais avec `===` / `!==`.
- Jetons signes (`src/lib/auth/signed-payload.ts`) : cle DERIVEE de
  `SUPABASE_SERVICE_ROLE_KEY` par HKDF avec une etiquette propre a l'usage, puis
  une etiquette par type de jeton. Les jetons signes avec l'ancienne cle brute
  restent acceptes jusqu'au 31/01/2028 (duree de vie du cookie d'appareil
  connu), plus jamais ensuite.

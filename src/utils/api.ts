export async function readApiJson<T>(res: Response): Promise<T & {error?: string}> {
  const rawText = await res.text();
  if (!rawText) {
    if (!res.ok) {
      throw new Error(`Erreur serveur (HTTP ${res.status}).`);
    }
    return {} as T & {error?: string};
  }

  try {
    return JSON.parse(rawText) as T & {error?: string};
  } catch {
    if (res.status === 413) {
      throw new Error(
        'Le fichier dépasse la taille maximale autorisée pour une requête directe.',
      );
    }
    const trimmed = rawText.trim().toLowerCase();
    if (trimmed.startsWith('<!doctype') || trimmed.startsWith('<html')) {
      throw new Error(
        `Réponse inattendue du serveur (HTTP ${res.status}). Vérifiez la taille du fichier ou réessayez.`,
      );
    }
    throw new Error(`Réponse JSON invalide (HTTP ${res.status}).`);
  }
}

// Spotify Web API is intentionally disabled. Explicit Spotify actions are
// handled by the visible desktop GUI automation in desktop_gui.py.

export type SpotifyTur = 'track' | 'album' | 'playlist' | 'artist';
export interface SpotifyOge { spotify_id: string; tur: SpotifyTur; baslik: string; sanatci: string; yil?: string }

/** Compatibility for older callers: never contacts Spotify or reads a token. */
export const spotifyKurulu = () => false;
export async function spotifyAra(_sorgu: string, _tur: SpotifyTur = 'track'): Promise<SpotifyOge[] | null> {
  return null;
}

/** Spotify kimliği: 22 karakter base62 */
export const spotifyIdGecerli = (id: string) => /^[0-9A-Za-z]{22}$/.test(id);

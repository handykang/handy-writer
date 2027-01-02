import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from "react";
import { registerSoundSettings, type SoundSettingsEntry } from "@/shared/lib/audio-context";

export interface SoundSettings {
  /** False mutes every beUI sound under the provider. */
  enabled: boolean;
  /** 0 to 1, scales every beUI sound. */
  volume: number;
}

const SoundContext = createContext<SoundSettings & { depth: number }>({
  enabled: true,
  volume: 1,
  depth: 0,
});

/**
 * App-wide sound settings. `enabled={false}` mutes every beUI sound, from
 * component `sound` props and `useSound` to the games, Wheel Picker and
 * Bookshelf, and `volume` scales them all. Without a provider, sounds play at
 * full volume. A nested provider overrides the one around it.
 */
export function SoundProvider({
  enabled = true,
  volume = 1,
  children,
}: Partial<SoundSettings> & { children: ReactNode }) {
  const depth = useContext(SoundContext).depth + 1;
  const value = useMemo(() => ({ enabled, volume, depth }), [enabled, volume, depth]);

  // Module-level as well (lib/audio-context.ts), so players outside React
  // and `sound.play()` obey it too.
  const entry = useRef<SoundSettingsEntry>({ depth, enabled, volume });
  const registration = useRef<ReturnType<typeof registerSoundSettings> | null>(null);
  useEffect(() => {
    registration.current = registerSoundSettings(entry.current);
    return () => {
      registration.current?.release();
      registration.current = null;
    };
  }, []);
  useEffect(() => {
    Object.assign(entry.current, { depth, enabled, volume });
    registration.current?.update();
  }, [depth, enabled, volume]);

  return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

import { useCallback, useEffect, useState } from 'react';
import type { Profile, ProfileInput } from '../../shared/types.ts';
import { ApiClientError } from './api.ts';
import { useServices } from './context.tsx';
import { KEYS, useStoredState } from './storage.ts';

/**
 * Device-local profiles: the browser remembers which profile ids it created
 * (localStorage) and loads them from the server. No login (see PRD_step3.md).
 */
export function useProfiles() {
  const { api } = useServices();
  const [ids, setIds] = useStoredState<string[]>(localStorage, KEYS.profileIds, []);
  const [activeId, setActiveId] = useStoredState<string | null>(localStorage, KEYS.activeProfile, null);
  const [skipped, setSkipped] = useStoredState<boolean>(localStorage, KEYS.profileSkipped, false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [ready, setReady] = useState(false);
  const [lostNotice, setLostNotice] = useState(false);

  // Load once on start. Ids the server no longer knows (e.g. DB reset) are dropped.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded: Profile[] = [];
      let lost = false;
      for (const id of ids) {
        try {
          loaded.push(await api.getProfile(id));
        } catch (err) {
          if (err instanceof ApiClientError && err.code === 'NOT_FOUND') lost = true;
        }
      }
      if (cancelled) return;
      setProfiles(loaded);
      if (lost) {
        setIds(loaded.map((p) => p.id));
        if (!loaded.some((p) => p.id === activeId)) {
          setActiveId(loaded[0]?.id ?? null);
          setLostNotice(true);
        }
      }
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const active = profiles.find((p) => p.id === activeId) ?? null;

  const create = useCallback(
    async (input: ProfileInput) => {
      const profile = await api.createProfile(input);
      setProfiles((list) => [...list, profile]);
      setIds((list) => [...list, profile.id]);
      setActiveId(profile.id);
      setLostNotice(false);
      return profile;
    },
    [api, setIds, setActiveId],
  );

  const update = useCallback(
    async (id: string, patch: Partial<ProfileInput>) => {
      const profile = await api.updateProfile(id, patch);
      setProfiles((list) => list.map((p) => (p.id === id ? profile : p)));
      return profile;
    },
    [api],
  );

  const remove = useCallback(
    async (id: string) => {
      await api.deleteProfile(id);
      const rest = profiles.filter((p) => p.id !== id);
      setProfiles(rest);
      setIds(rest.map((p) => p.id));
      if (activeId === id) setActiveId(rest[0]?.id ?? null);
    },
    [api, profiles, activeId, setIds, setActiveId],
  );

  return {
    profiles,
    active,
    ready,
    skipped,
    lostNotice,
    select: setActiveId,
    skip: () => setSkipped(true),
    dismissLostNotice: () => setLostNotice(false),
    create,
    update,
    remove,
  };
}

export type ProfilesState = ReturnType<typeof useProfiles>;

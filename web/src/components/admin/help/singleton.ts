'use client';
/** Lets a component be mounted in several places while only one instance renders. */
import { useEffect, useState } from 'react';

const registry = new Map<string, { ids: symbol[]; listeners: Set<() => void> }>();

export function useSingleton(key: string): boolean {
  const [me] = useState(() => Symbol(key));
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let entry = registry.get(key);
    if (!entry) { entry = { ids: [], listeners: new Set() }; registry.set(key, entry); }
    const e = entry;
    const sync = () => setOwner(e.ids[0] === me);
    e.ids.push(me);
    e.listeners.add(sync);
    e.listeners.forEach((l) => l());
    return () => {
      const i = e.ids.indexOf(me);
      if (i >= 0) e.ids.splice(i, 1);
      e.listeners.delete(sync);
      e.listeners.forEach((l) => l());
    };
  }, [key, me]);
  return owner;
}

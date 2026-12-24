export type StorageStub = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'
>;

export function installLocalStorage(stub: StorageStub): void {
  (globalThis as unknown as { window: { localStorage: StorageStub } }).window =
    {
      localStorage: stub
    };
}

export function memoryStorage(): StorageStub & { store: Map<string, string> } {
  const store = new Map<string, string>();

  return {
    store,
    get length() {
      return store.size;
    },
    key: (index) => [...store.keys()][index] ?? null,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    }
  };
}

export function throwingStorage(): StorageStub {
  const denied = () => {
    throw new Error('denied');
  };

  return {
    get length(): number {
      return denied();
    },
    key: denied,
    getItem: denied,
    setItem: denied,
    removeItem: denied
  };
}

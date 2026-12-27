// Handed to the page as source, so it reaches nothing outside itself. The
// app's loader leaves Google's script alone when it finds an importLibrary.
export function installBlankMaps() {
  const answer = (members: object, name: string | symbol): unknown => {
    if (name in members) {
      return Reflect.get(members, name);
    }

    // Awaiting an object calls its `then`.
    return typeof name === 'symbol' || name === 'then'
      ? undefined
      : blankMember();
  };
  const blank = (members: object = {}) => new Proxy(members, { get: answer });
  const blankMember = () =>
    new Proxy(class {}, {
      get: answer,
      apply: () => blank(),
      construct: () => blank()
    });
  const names = new Proxy({}, { get: (_members, name) => name });

  // The app hangs buttons such as the one that starts a journey on the map.
  function createMap(element: HTMLElement) {
    const surface = document.createElement('div');
    const controls = blank({
      push: (control: HTMLElement) => surface.append(control)
    });

    surface.className = 'gm-style';
    element.append(surface);

    return blank({ controls: new Proxy({}, { get: () => controls }) });
  }

  const library = blank({
    Map: createMap,
    ControlPosition: names,
    ColorScheme: names
  });

  Object.assign(window, {
    google: { maps: { importLibrary: async () => library } }
  });
}

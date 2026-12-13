type TitledPin = { name: string; map: { name: string } };

export function pinTitle(pin: TitledPin): string {
  return `${pin.name} - ${pin.map.name} | Qoodish`;
}

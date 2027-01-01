// Kroner med to desimaler, regnet i øre. vard/1 gir desimaler som tekst.
export const toOre = (value: string): bigint => {
  const [whole = "0", frac = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0").slice(0, 2));
};
export const fromOre = (ore: bigint): string =>
  `${ore / 100n}.${(ore % 100n).toString().padStart(2, "0")}`;

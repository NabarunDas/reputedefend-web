export type ProviderMarkStyle = {
  initials: string
  background: string
  color: string
  accent?: string
}

/** Original Telloya directory marks. Brand colours identify the operator; artwork is not their official logo file. */
export const providerMarks: Record<string, ProviderMarkStyle> = {
  ee: { initials: "EE", background: "#111111", color: "#FFF200" },
  o2: { initials: "O2", background: "#0019A5", color: "#FFFFFF" },
  vodafone: { initials: "VF", background: "#E60000", color: "#FFFFFF" },
  three: { initials: "3", background: "#111111", color: "#FFFFFF", accent: "#EE1C25" },
  giffgaff: { initials: "gg", background: "#111111", color: "#D6F000" },
  smarty: { initials: "SM", background: "#5B2D8E", color: "#FFFFFF" },
  "tesco-mobile": { initials: "Tesco", background: "#00539F", color: "#FFFFFF" },
  "sky-mobile": { initials: "SKY", background: "#0072C9", color: "#FFFFFF" },
  "id-mobile": { initials: "iD", background: "#E30613", color: "#FFFFFF" },
  voxi: { initials: "VOXI", background: "#E6007E", color: "#FFFFFF" },
  talkmobile: { initials: "Talk", background: "#E60000", color: "#FFFFFF" },
  "asda-mobile": { initials: "ASDA", background: "#68A51C", color: "#FFFFFF" },
  lebara: { initials: "Lebara", background: "#00A3E0", color: "#FFFFFF" },
  "lyca-mobile": { initials: "Lyca", background: "#C8102E", color: "#FFFFFF" },
  "utility-warehouse": { initials: "UW", background: "#F36C21", color: "#FFFFFF" },
  "bt-digital-voice": { initials: "BT", background: "#5514B4", color: "#FFFFFF" },
  "bt-business": { initials: "BT", background: "#4B0E9A", color: "#F4C542" },
  "virgin-media": { initials: "VM", background: "#E10A0A", color: "#FFFFFF" },
  "eight-x-eight": { initials: "8x8", background: "#FF5A00", color: "#FFFFFF" },
  gamma: { initials: "Gamma", background: "#007A78", color: "#FFFFFF" },
  "3cx": { initials: "3CX", background: "#1A73E8", color: "#FFFFFF" },
  iphone: { initials: "iOS", background: "#111111", color: "#F5F5F7" },
  android: { initials: "And", background: "#3DDC84", color: "#073042" },
  orange: { initials: "Orange", background: "#FF7900", color: "#111111" },
  "t-mobile": { initials: "T", background: "#E20074", color: "#FFFFFF" },
  "virgin-mobile": { initials: "Virgin", background: "#CC0000", color: "#FFFFFF" },
}

export function getProviderMark(slug: string): ProviderMarkStyle {
  return providerMarks[slug] ?? { initials: "?", background: "#0A3D2C", color: "#D8FFAF" }
}
